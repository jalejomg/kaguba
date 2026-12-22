import { api, DICTIONARY_ID } from "../../infrastructure/api.ts";
import { mergeChanges, parseChangePage, parseSnapshot, type Snapshot } from "./core.mts";
import { commitPage, initializeSnapshot, loadSnapshot } from "./storage.ts";

export interface DictionaryState {
  snapshot: Snapshot | null;
  status: string;
}

export const initialDictionaryState: DictionaryState = {
  snapshot: null,
  status: "Cargando diccionario…",
};

export function createDictionary(publish: (state: DictionaryState) => void, signal: AbortSignal) {
  let { snapshot, status } = initialDictionaryState;
  let persistent = true;
  let syncing: Promise<void> | null = null;
  const id = DICTIONARY_ID;

  function notify() {
    if (!signal.aborted) publish({ snapshot, status });
  }

  async function load() {
    persistent = true;
    try {
      snapshot = await loadSnapshot(id);
    } catch {
      persistent = false;
    }
    if (!snapshot && !signal.aborted) {
      // The service worker caches the separate seed for a first offline launch.
      const response = await fetch("./dictionary.json", { signal });
      if (!response.ok) throw Error("No se pudo cargar el diccionario.");
      const seed = parseSnapshot(await response.json(), id);
      if (!persistent || signal.aborted) {
        snapshot = seed;
      } else {
        try {
          await initializeSnapshot(seed);
          snapshot = await loadSnapshot(id);
          if (!snapshot) throw Error("No se pudo leer la copia local.");
        } catch {
          persistent = false;
          snapshot = seed;
        }
      }
    }
    if (snapshot) {
      status = "Copia local · revisión " + snapshot.revision;
      notify();
    }
  }

  async function synchronize() {
    if (!snapshot) {
      try {
        await load();
      } catch {
        status = "No se pudo cargar el diccionario. Conéctate e inténtalo de nuevo.";
        notify();
        return;
      }
    }

    let head: number | undefined;
    try {
      while (snapshot && !signal.aborted) {
        const payload = await api.getChanges(snapshot.revision, head, signal);
        if (signal.aborted) return;
        const page = parseChangePage(snapshot, payload, head);
        head = page.head;
        if (page.revision !== page.from) {
          if (persistent && !await commitPage(id, page)) {
            const latest = await loadSnapshot(id);
            if (!latest || latest.revision <= snapshot.revision) throw Error("No se pudo leer la copia local.");
            snapshot = latest;
            head = undefined;
            notify();
            continue;
          }
          snapshot = mergeChanges(snapshot, page);
          notify();
        }
        if (snapshot.revision === head) {
          status = "Diccionario actualizado · revisión " + snapshot.revision +
            (persistent ? " · disponible sin conexión." : " · almacenamiento local no disponible.");
          notify();
          return;
        }
      }
    } catch {
      if (snapshot) {
        status = "Copia local disponible · revisión " + snapshot.revision + " · sin sincronizar.";
        notify();
      }
    }
  }

  return function refresh(): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    syncing ??= synchronize().finally(() => { syncing = null; });
    return syncing;
  };
}
