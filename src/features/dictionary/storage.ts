import { isRevision, parseEntry, type ChangePage, type Snapshot } from "./core.mts";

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
      if (blocked) {
        database.close();
        return;
      }
      database.onclose = clearConnection;
      database.onversionchange = () => {
        database.close();
        clearConnection();
      };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(Error("Almacenamiento bloqueado."));
    };
  });
  function clearConnection() {
    if (opening === connection) opening = null;
  }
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

function readRevision(value: unknown, id: string): number | null {
  if (value !== null && typeof value === "object" && "dictionaryId" in value && value.dictionaryId === id &&
      "revision" in value && isRevision(value.revision)) {
    return value.revision;
  }
  return null;
}

export async function loadSnapshot(id: string): Promise<Snapshot | null> {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readonly");
  const [metadata, records] = await Promise.all([
    result<unknown>(tx.objectStore("metadata").get(id)),
    result<unknown[]>(tx.objectStore("entries").index("dictionary").getAll(id)),
  ]);
  if (metadata === undefined) return null;
  const revision = readRevision(metadata, id);
  if (revision === null) throw Error("No se pudo leer la copia local.");
  const entries = records.map(record => {
    const entry = parseEntry(record);
    if (!entry) throw Error("No se pudo leer la copia local.");
    const { id, word, version, translations } = entry;
    return { id, word, version, translations };
  });
  return { dictionaryId: id, revision, entries };
}

export async function initializeSnapshot(snapshot: Snapshot): Promise<void> {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readwrite");
  const completion = done(tx);
  const metadata = tx.objectStore("metadata");
  const entries = tx.objectStore("entries");
  const get = metadata.get(snapshot.dictionaryId);
  get.onsuccess = () => {
    if (get.result !== undefined) return;
    for (const entry of snapshot.entries) entries.put({ ...entry, dictionaryId: snapshot.dictionaryId });
    metadata.put({ dictionaryId: snapshot.dictionaryId, revision: snapshot.revision });
  };
  await completion;
}

export async function commitPage(id: string, page: ChangePage): Promise<boolean> {
  const database = await open();
  const tx = database.transaction(["metadata", "entries"], "readwrite");
  const completion = done(tx);
  const metadata = tx.objectStore("metadata");
  const entries = tx.objectStore("entries");
  const get = metadata.get(id);
  let committed = false;
  get.onsuccess = () => {
    if (readRevision(get.result, id) !== page.from) return;
    for (const change of page.changes) entries.put({ ...change.entry, dictionaryId: id });
    metadata.put({ dictionaryId: id, revision: page.revision });
    committed = true;
  };
  await completion;
  return committed;
}
