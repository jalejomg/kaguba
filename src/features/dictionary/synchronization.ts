import { api, ApiError, createDictionaryApi, DICTIONARY_ID, type CatalogDictionary } from "../../infrastructure/api.ts";
import { mergeChanges, parseChangePage, parseSnapshot, type Snapshot } from "./core.mts";
import { commitPage, readPack, startPack, updatePackInfo, type LocalPack, type PackMetadata } from "./storage.ts";

export interface DictionaryState {
  snapshot: Snapshot | null;
  status: string;
  progress?: { revision: number; head: number };
  retry?: number;
}

export const initialDictionaryState: DictionaryState = {
  snapshot: null,
  status: "Cargando diccionario…",
};

const online = () => typeof window === "undefined" || navigator.onLine;
type Options = { summary?: CatalogDictionary; requireStorage?: boolean };
const unavailableMessage = "Este diccionario no está disponible temporalmente.";

function temporary(error: unknown) {
  return !(error instanceof ApiError) || [429, 500, 502, 503, 504].includes(error.status);
}
function animationPause(signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve(); };
    const timer = setTimeout(finish, 140);
    signal.addEventListener("abort", finish, { once: true });
  });
}
export async function recoverLegacySeed(): Promise<Response | undefined> {
  try { return await caches.match("/dictionary.json", { cacheName: "kaugian-legacy-seed" }); }
  catch { return undefined; }
}

export function createDictionary(
  publish: (state: DictionaryState) => void,
  signal: AbortSignal,
  id = DICTIONARY_ID,
  client = id === DICTIONARY_ID ? api : createDictionaryApi(id),
  options: Options = {},
) {
  let instance: LocalPack | null = null;
  let persistent = true;
  let syncing: Promise<void> | null = null;
  let failures = 0;

  function notify(status: string, progress?: DictionaryState["progress"], retry?: number) {
    const snapshot = instance?.metadata.complete && !instance.metadata.unavailable ? instance.snapshot : null;
    if (!signal.aborted) publish({ snapshot, status, progress, retry });
  }

  async function synchronize() {
    let progress: DictionaryState["progress"];
    const observed = Date.now();
    try {
      // Reread on each refresh so removals or writes from other tabs apply before fetching.
      const previouslyLoaded = instance !== null;
      let disk: Awaited<ReturnType<typeof readPack>> | undefined;
      if (persistent) {
        try { disk = await readPack(id); }
        catch (error) {
          if (options.requireStorage) throw error;
          persistent = false;
        }
      }
      if (signal.aborted) return;
      const removed = !!disk?.state && "removed" in disk.state;
      if (disk) instance = disk.local;
      if (removed && previouslyLoaded) {
        notify("Se quitó la copia de este dispositivo. Vuelve a abrir el diccionario para descargarla.");
        return;
      }
      if (instance?.metadata.complete && !instance.metadata.unavailable) {
        notify("Copia local · revisión " + instance.snapshot.revision);
      }

      if (!online()) {
        if (!instance && !removed && id === DICTIONARY_ID) {
          const legacy = await recoverLegacySeed();
          if (legacy) {
            const snapshot = parseSnapshot(await legacy.json(), id);
            const metadata = { dictionaryId: id, revision: snapshot.revision, complete: true, generation: crypto.randomUUID(), summary: options.summary };
            if (persistent && !await startPack(snapshot, metadata, null, signal)) {
              instance = (await readPack(id)).local;
            } else if (!signal.aborted) instance = { snapshot, metadata };
          }
        }
        notify(instance?.metadata.unavailable ? unavailableMessage
          : instance?.metadata.complete ? "Copia local disponible · revisión " + instance.snapshot.revision + " · sin conexión."
          : "Conéctate a internet para completar la descarga de este diccionario.");
        return;
      }

      const initial = instance?.snapshot ?? { dictionaryId: id, revision: 0, entries: [] };
      const payload = await client.getChanges(initial.revision, undefined, signal);
      if (signal.aborted) return;
      // A successful response is the active-status check before fetching the legacy
      // seed. The complete revision-zero seed remains usable if the delta is bad.
      let firstPage = instance || id !== DICTIONARY_ID ? parseChangePage(initial, payload) : null;
      const firstHead = firstPage?.head ?? 0;

      if (!instance) {
        notify("Descargando diccionario…", { revision: 0, head: firstHead });
        // The legacy seed is a complete revision-zero copy. The change history
        // bootstraps other dictionaries from an empty revision-zero state.
        const snapshot = id === DICTIONARY_ID
          ? parseSnapshot(await loadSeed(signal), id)
          : initial;
        const metadata: PackMetadata = {
          dictionaryId: id, generation: crypto.randomUUID(), revision: snapshot.revision,
          complete: id === DICTIONARY_ID || firstHead === 0, target: id === DICTIONARY_ID || firstHead === 0 ? undefined : firstHead,
          summary: options.summary,
        };
        if (signal.aborted) return;
        if (persistent) {
          try {
            if (!await startPack(snapshot, metadata, disk?.state?.generation ?? null, signal)) {
              const latest = await readPack(id);
              if (!latest.local) {
                notify("La descarga se canceló en otra pestaña.");
                return;
              }
              instance = latest.local;
              firstPage = parseChangePage(instance.snapshot, await client.getChanges(instance.snapshot.revision, undefined, signal));
            }
          } catch (error) {
            if (options.requireStorage) throw error;
            persistent = false;
          }
        }
        instance ??= { snapshot, metadata };
        if (instance.metadata.complete) notify("Copia local · revisión " + instance.snapshot.revision);
      }

      let page = firstPage ?? parseChangePage(instance.snapshot, payload);
      let pages = 0;
      while (!signal.aborted) {
        const current: LocalPack = instance;
        const { snapshot, metadata } = current;
        let saved: PackMetadata | null = metadata;
        if (persistent && (page.revision !== page.from || !metadata.complete)) {
          saved = await commitPage(metadata, page, signal);
        }
        if (signal.aborted) return;
        if (!saved) {
          const latest = (await readPack(id)).local;
          if (!latest || latest.metadata.generation !== metadata.generation) {
            instance = latest;
            notify("La copia local cambió en otra pestaña. Actualiza para continuar.");
            return;
          }
          if (latest.snapshot.revision <= snapshot.revision) throw Error("No se pudo avanzar la copia local.");
          instance = latest;
          page = parseChangePage(latest.snapshot, await client.getChanges(latest.snapshot.revision, undefined, signal));
          continue;
        }
        instance = {
          snapshot: mergeChanges(snapshot, page),
          metadata: {
            ...saved,
            revision: page.revision, complete: saved.complete || page.revision === page.head,
            unavailable: false, summary: options.summary ?? saved.summary,
          },
        };
        if (page.revision === page.head) {
          if (persistent && (options.summary || metadata.unavailable)) {
            await updatePackInfo(id, observed, false, options.summary).catch(() => {});
          }
          failures = 0;
          notify("Diccionario actualizado · revisión " + page.revision +
            (persistent ? " · disponible sin conexión." : " · almacenamiento local no disponible."));
          return;
        }
        progress = { revision: page.revision, head: page.head };
        notify(instance.metadata.complete ? "Actualizando diccionario…" : "Descargando diccionario…", progress);
        if (++pages % 4 === 0) await animationPause(signal);
        page = parseChangePage(instance.snapshot, await client.getChanges(page.revision, page.head, signal), page.head);
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && (error.status === 410 || error.status === 404)) {
        if (instance) instance.metadata.unavailable = true;
        if (persistent) await updatePackInfo(id, observed, true, options.summary).catch(() => {});
        notify(error.message);
        return;
      }
      const retry = temporary(error) && failures++ < 3 ? Math.round(2 ** failures * 1200 * (1 + Math.random() * .25)) : undefined;
      if (error instanceof ApiError && (error.status === 429 || error.status >= 500)) {
        const message = instance?.metadata.complete ? " · búsqueda local disponible." : " · la descarga puede reanudarse.";
        notify("Servicio temporalmente no disponible" + message, progress, retry);
      } else if (instance?.metadata.complete && !options.requireStorage) {
        notify("Copia local disponible · revisión " + instance.snapshot.revision + " · sin sincronizar.", progress, retry);
      } else {
        const detail = error instanceof DOMException && error.name === "QuotaExceededError"
          ? "El dispositivo no tiene espacio para guardar esta copia."
          : !persistent || options.requireStorage && error instanceof DOMException
            ? "El almacenamiento local no está disponible."
            : "No se pudo completar la descarga. Puedes reintentar.";
        notify(detail, progress, retry);
      }
    }
  }

  return function refresh(): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    syncing ??= synchronize().finally(() => { syncing = null; });
    return syncing;
  };
}

async function loadSeed(signal: AbortSignal): Promise<unknown> {
  const response = await fetch("/dictionary.json", { signal });
  if (!response.ok) throw Error("No se pudo cargar el diccionario inicial.");
  return response.json();
}
