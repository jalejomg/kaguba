import { DICTIONARY_ID, isCatalog, type CatalogDictionary } from "../../infrastructure/api.ts";
import { isRevision, parseEntry, type ChangePage, type Snapshot } from "./core.mts";

export interface PackMetadata {
  dictionaryId: string;
  revision: number;
  generation: string | null;
  complete: boolean;
  target?: number;
  summary?: CatalogDictionary;
  unavailable?: boolean;
  checkedAt?: number;
}
type Removed = { dictionaryId: string; generation: string; removed: true };
type RecordState = PackMetadata | Removed;
export interface LocalPack { metadata: PackMetadata; snapshot: Snapshot }

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  const connection = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("kogui-dictionaries", 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore("entries", { keyPath: ["dictionaryId", "id"] })
        .createIndex("dictionary", "dictionaryId");
      database.createObjectStore("metadata", { keyPath: "dictionaryId" });
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) { database.close(); return; }
      database.onclose = clearConnection;
      database.onversionchange = () => { database.close(); clearConnection(); };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => { blocked = true; reject(Error("Almacenamiento bloqueado.")); };
  });
  function clearConnection() { if (opening === connection) opening = null; }
  opening = connection;
  void connection.catch(clearConnection);
  return connection;
}
function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || Error("Transacción cancelada."));
  });
}

function decode(value: unknown, expected?: string): RecordState | null {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || !("dictionaryId" in value) || typeof value.dictionaryId !== "string" ||
      (expected !== undefined && value.dictionaryId !== expected)) throw Error("No se pudo leer la copia local.");
  const row = value as Partial<PackMetadata & Removed>;
  const dictionaryId = value.dictionaryId;
  if (row.removed && typeof row.generation === "string") return { dictionaryId, generation: row.generation, removed: true };
  if (!isRevision(row.revision)) throw Error("No se pudo leer la revisión local.");
  if (row.target !== undefined && (!isRevision(row.target) || row.target < row.revision))
    throw Error("No se pudo leer el progreso de la descarga.");
  return {
    dictionaryId, revision: row.revision, generation: typeof row.generation === "string" ? row.generation : null,
    // The old Kogui snapshot always started with the full seed. Other old preview packs
    // could contain an unfinished first download, so they need to catch up online.
    complete: row.complete ?? dictionaryId === DICTIONARY_ID,
    target: row.target,
    unavailable: row.unavailable === true,
    checkedAt: isRevision(row.checkedAt) ? row.checkedAt : undefined,
    summary: isCatalog(row.summary) && row.summary.id === dictionaryId ? row.summary : undefined,
  };
}

export const packEvents = "kaugian:offline-packs";
function changed(id: string, removed = false) {
  if (typeof window === "undefined") return;
  const update = { id, removed };
  window.dispatchEvent(new CustomEvent(packEvents, { detail: update }));
  try { localStorage.setItem(packEvents, JSON.stringify({ ...update, sequence: crypto.randomUUID() })); }
  catch { /* The active tab can still update itself. */ }
}
export function subscribeToPacks(listener: (update: { id: string; removed: boolean }) => void) {
  const local = (event: Event) => listener((event as CustomEvent<{ id: string; removed: boolean }>).detail);
  const external = (event: StorageEvent) => {
    if (event.key !== packEvents || !event.newValue) return;
    try {
      const update = JSON.parse(event.newValue);
      if (typeof update?.id === "string" && typeof update?.removed === "boolean") listener(update);
    } catch { /* Ignore unrelated storage. */ }
  };
  window.addEventListener(packEvents, local);
  window.addEventListener("storage", external);
  return () => {
    window.removeEventListener(packEvents, local);
    window.removeEventListener("storage", external);
  };
}

export async function listPacks(): Promise<PackMetadata[]> {
  const database = await open();
  const records = await result(database.transaction("metadata").objectStore("metadata").getAll());
  return records.flatMap(record => {
    try {
      const decoded = decode(record);
      return decoded && !("removed" in decoded) ? [decoded] : [];
    } catch { return []; }
  });
}
export async function readPack(id: string): Promise<{local: LocalPack | null; state: RecordState | null}> {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readonly");
  const [raw, records] = await Promise.all([
    result<unknown>(tx.objectStore("metadata").get(id)),
    result<unknown[]>(tx.objectStore("entries").index("dictionary").getAll(id)),
  ]);
  const state = decode(raw, id);
  if (!state || "removed" in state) return { local: null, state };
  const entries = records.map(record => {
    const entry = parseEntry(record);
    if (!entry) throw Error("No se pudo leer la copia local.");
    const { id, word, version, translations } = entry;
    return { id, word, version, translations };
  });
  return { local: { metadata: state, snapshot: { dictionaryId: id, revision: state.revision, entries } }, state };
}
export async function startPack(snapshot: Snapshot, metadata: PackMetadata, expected: string | null, signal: AbortSignal) {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readwrite");
  const completion = done(tx);
  const store = tx.objectStore("metadata");
  const get = store.get(snapshot.dictionaryId);
  let saved = false;
  get.onsuccess = () => {
    const current = get.result as RecordState | undefined;
    if (signal.aborted || (current && !("removed" in current)) || (current?.generation ?? null) !== expected) return;
    const entries = tx.objectStore("entries");
    for (const entry of snapshot.entries) entries.put({ ...entry, dictionaryId: snapshot.dictionaryId });
    store.put(metadata);
    saved = true;
  };
  await completion;
  if (saved) changed(snapshot.dictionaryId);
  return saved;
}

export async function commitPage(metadata: PackMetadata, page: ChangePage, signal: AbortSignal) {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readwrite");
  const completion = done(tx);
  const store = tx.objectStore("metadata");
  const get = store.get(metadata.dictionaryId);
  let committed: PackMetadata | null = null;
  get.onsuccess = () => {
    const row = get.result as RecordState | undefined;
    if (signal.aborted || !row || "removed" in row || (row.generation ?? null) !== metadata.generation || row.revision !== page.from)
      return;
    const entries = tx.objectStore("entries");
    for (const change of page.changes) entries.put({ ...change.entry, dictionaryId: metadata.dictionaryId });
    committed = {
      ...metadata, ...row, revision: page.revision,
      complete: metadata.complete || page.revision === page.head,
      target: metadata.complete || page.revision === page.head ? undefined : page.head,
    };
    store.put(committed);
  };
  await completion;
  if (committed) changed(metadata.dictionaryId);
  return committed;
}

export async function updatePackInfo(id: string, observed: number, unavailable: boolean, summary?: CatalogDictionary) {
  const database = await open();
  const tx = database.transaction("metadata", "readwrite");
  const completion = done(tx);
  const store = tx.objectStore("metadata");
  const get = store.get(id);
  let updated = false;
  get.onsuccess = () => {
    const row = get.result as PackMetadata | Removed | undefined;
    if (!row || "removed" in row || (row.checkedAt ?? 0) > observed) return;
    const details = summary ?? row.summary;
    const same = row.unavailable === unavailable && JSON.stringify(row.summary) === JSON.stringify(details);
    store.put({ ...row, summary: details, unavailable, checkedAt: observed });
    updated = !same;
  };
  await completion;
  if (updated) changed(id);
}

export async function removePack(id: string) {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readwrite");
  const completion = done(tx);
  tx.objectStore("entries").delete(IDBKeyRange.bound([id], [id, []], false, true));
  tx.objectStore("metadata").put({ dictionaryId: id, removed: true, generation: crypto.randomUUID() });
  await completion;
  if (id === DICTIONARY_ID) {
    try { await caches.delete("kaugian-legacy-seed"); } catch { /* The tombstone already prevents offline reimport. */ }
  }
  changed(id, true);
}
