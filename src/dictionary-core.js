"use strict";

const DictionaryCore = (() => {
  function parseCsv(text) {
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"' && !field) quoted = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }
  function normalizeSearch(text) {
    return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  function normalizeTranslation(text) {
    return String(text).normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  }
  function parseDictionary(text) {
    const rows = parseCsv(text.replace(/^\uFEFF/, ""));
    const headers = (rows.shift() || []).map(h => normalizeSearch(h.trim()));
    const word = headers.findIndex(h => h === "word" || h === "kogui");
    const translation = headers.findIndex(h => h === "espanol" || h === "spanish");
    if (word < 0 || translation < 0) throw Error("El CSV debe incluir word y Español.");
    return rows.map(row => ({ word: (row[word] || "").trim(), translation: (row[translation] || "").trim() }))
      .filter(row => row.word);
  }
  function applyChanges(snapshot, response) {
    if (response.dictionaryId !== snapshot.dictionaryId || response.from !== snapshot.revision ||
        !Number.isSafeInteger(response.revision) || response.revision < response.from ||
        !Array.isArray(response.changes)) throw Error("La actualización no coincide con la copia local.");
    const entries = new Map(snapshot.entries.map(e => [e.id, e]));
    let revision = response.from;
    for (const change of response.changes) {
      if (change.revision !== ++revision || !change.entry?.id || !Array.isArray(change.entry.translations)) {
        throw Error("El historial de cambios está incompleto.");
      }
      entries.set(change.entry.id, change.entry);
    }
    if (revision !== response.revision) throw Error("La revisión recibida está incompleta.");
    return { dictionaryId: snapshot.dictionaryId, revision, entries: [...entries.values()] };
  }
  return { parseCsv, parseDictionary, normalizeSearch, normalizeTranslation, applyChanges };
})();
if (typeof module !== "undefined" && module.exports) module.exports = DictionaryCore;
