import { api, createDictionaryApi, DICTIONARY_ID, ApiError } from "../../infrastructure/api.ts";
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

export function createDictionary(publish: (state: DictionaryState) => void, signal: AbortSignal,id = DICTIONARY_ID,client = id === DICTIONARY_ID ? api : createDictionaryApi(id)) {
  let { snapshot, status } = initialDictionaryState;
  let persistent = true;
  let syncing: Promise<void> | null = null;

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
      let seed: Snapshot;
      if (id === DICTIONARY_ID) {
        const response = await fetch("./dictionary.json",{signal});
        if (!response.ok) throw Error("No se pudo cargar el diccionario.");
        seed = parseSnapshot(await response.json(),id);
      } else {
        // A published pair starts empty. All its entries arrive through its own change history.
        const initial = {dictionaryId:id,revision:0,entries:[]};
        parseChangePage(initial,await client.getChanges(0,0,signal),0);
        seed = initial;
      }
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
      } catch (error) {
        status = error instanceof ApiError && error.status===410 ? error.message
          : "No se pudo cargar el diccionario. Conéctate e inténtalo de nuevo.";
        notify();
        return;
      }
    }

    let head: number | undefined;
    try {
      while (snapshot && !signal.aborted) {
        const payload = await client.getChanges(snapshot.revision,head,signal);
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
    } catch (error) {
      if (error instanceof ApiError && error.status===410) {
        snapshot = null;
        status = error.message;
        notify();
        return;
      }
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
