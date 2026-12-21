"use strict";

const DictionaryStorage = (() => {
  let opening;
  function open() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open("kogui-dictionaries", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("entries", { keyPath: ["dictionaryId", "id"] }).createIndex("dictionary", "dictionaryId");
        db.createObjectStore("metadata", { keyPath: "dictionaryId" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { opening = null; reject(request.error); };
      request.onblocked = () => { opening = null; reject(Error("Almacenamiento bloqueado.")); };
    });
    return opening;
  }
  function result(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function done(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error || Error("Transacción cancelada."));
    });
  }
  async function load(id) {
    const db = await open();
    const tx = db.transaction(["metadata", "entries"], "readonly");
    const [meta, entries] = await Promise.all([
      result(tx.objectStore("metadata").get(id)),
      result(tx.objectStore("entries").index("dictionary").getAll(id)),
    ]);
    if (!meta) return null;
    return { dictionaryId: id, revision: meta.revision, entries: entries.map(({ dictionaryId, ...entry }) => entry) };
  }
  async function initialize(snapshot) {
    const db = await open();
    const tx = db.transaction(["metadata", "entries"], "readwrite");
    const completion = done(tx);
    const meta = tx.objectStore("metadata");
    const get = meta.get(snapshot.dictionaryId);
    get.onsuccess = () => {
      if (get.result) return;
      for (const entry of snapshot.entries) tx.objectStore("entries").put({ ...entry, dictionaryId: snapshot.dictionaryId });
      meta.put({ dictionaryId: snapshot.dictionaryId, revision: snapshot.revision });
    };
    await completion;
  }
  async function commitPage(id, page) {
    const db = await open();
    const tx = db.transaction(["metadata", "entries"], "readwrite");
    const completion = done(tx);
    const meta = tx.objectStore("metadata");
    const get = meta.get(id);
    let committed = false;
    get.onsuccess = () => {
      if (!get.result || get.result.revision !== page.from) return;
      for (const change of page.changes) tx.objectStore("entries").put({ ...change.entry, dictionaryId: id });
      meta.put({ dictionaryId: id, revision: page.revision });
      committed = true;
    };
    await completion;
    return committed;
  }
  return { load, initialize, commitPage };
})();
