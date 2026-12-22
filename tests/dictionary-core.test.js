"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const core = require("../src/features/dictionary/core.mts");
const { highlightMatch, prepareSearch, searchDictionary } = require("../src/features/dictionary/search.ts");

test("imports quoted CSV without merging duplicate words or losing empty translations", () => {
  const rows = core.parseDictionary('word,Español\r\n"á, b","madre ""querida"""\r\náb,,\náb,hijo\n');
  assert.deepEqual(rows, [
    { word: "á, b", translation: 'madre "querida"' },
    { word: "áb", translation: "" }, { word: "áb", translation: "hijo" },
  ]);
  assert.equal(core.normalizeSearch("ÁRBOL"), "arbol");
  assert.equal(core.normalizeTranslation("  ÁRBOL   alto "), "árbol alto");
});
test("applies ordered change pages and refuses gaps or another dictionary", () => {
  const entry = { id: "one", word: "a", version: 1, translations: [] };
  const snapshot = { dictionaryId: "kogui-es", revision: 0, entries: [] };
  const page = { dictionaryId: "kogui-es", from: 0, revision: 1, changes: [{ revision: 1, entry }] };
  assert.deepEqual(core.applyChanges(snapshot, page).entries, [entry]);
  assert.throws(() => core.applyChanges(snapshot, { ...page, dictionaryId: "other" }));
  assert.throws(() => core.applyChanges(snapshot, { ...page, changes: [] }));
  assert.throws(() => core.applyChanges(snapshot, { ...page, from: 2 }));
});
test("bundled seed retains the complete imported CSV with stable unique IDs", () => {
  const seed = JSON.parse(fs.readFileSync("data/kogui-seed.json", "utf8"));
  const rows = core.parseDictionary(fs.readFileSync("dictionary/diccionario_kogui.csv", "utf8"));
  assert.equal(seed.entries.length, rows.length);
  assert.equal(new Set(seed.entries.map(e => e.id)).size, rows.length);
  for (let i = 0; i < rows.length; i++) {
    assert.equal(seed.entries[i].word, rows[i].word);
    assert.equal(seed.entries[i].translations[0]?.text || "", rows[i].translation);
  }
});

test("ranks normalized exact, prefix, substring and translation matches in Spanish order", () => {
  const entries = [
    { id: "translation-z", word: "zorro", version: 1, translations: [{ id: "t0", text: "cardo" }, { id: "t1", text: "ÁRBOL alto" }] },
    { id: "substring", word: "el árbol", version: 1, translations: [] },
    { id: "translation-ñ", word: "ño", version: 1, translations: [{ id: "t3", text: "árbol" }] },
    { id: "prefix", word: "Árboles", version: 1, translations: [] },
    { id: "exact", word: "ÁRBOL", version: 1, translations: [] },
    { id: "other", word: "zorzal", version: 1, translations: [] },
  ];
  const index = prepareSearch(entries);
  const results = searchDictionary(index, core.normalizeSearch("ÁRBOL"));
  assert.equal(results.count, 5);
  assert.deepEqual(results.entries.map(entry => entry.id), ["exact", "prefix", "substring", "translation-ñ", "translation-z"]);
  assert.deepEqual(searchDictionary(index, ""), { count: 0, entries: [] });
});

test("counts the actual seed matches while returning at most 100 results", () => {
  const seed = JSON.parse(fs.readFileSync("data/kogui-seed.json", "utf8"));
  const { entries } = core.parseSnapshot(seed, "kogui-es");
  const index = prepareSearch(entries);
  const broad = searchDictionary(index, "a");
  assert.equal(broad.count, 24504);
  assert.equal(broad.entries.length, 100);
  assert.equal(searchDictionary(index, "madre").count, 7);
  assert.equal(searchDictionary(index, "arbol").count, 29);
  assert.equal(searchDictionary(index, "zzyxyz").count, 0);
});

test("highlights the first normalized match while retaining original Unicode text", () => {
  assert.deepEqual(highlightMatch("tiʉ Árbol árbol", "arbol"), { before: "tiʉ ", match: "Árbol", after: " árbol" });
  assert.deepEqual(highlightMatch("😃Á", "a"), { before: "😃", match: "Á", after: "" });
  assert.deepEqual(highlightMatch("árbol", "a"), { before: "", match: "á", after: "rbol" });
  assert.deepEqual(highlightMatch("ΟΔΟΣ", core.normalizeSearch("ΔΟΣ")), { before: "Ο", match: "ΔΟΣ", after: "" });
  assert.equal(highlightMatch("kogui", "es"), null);
  assert.equal(highlightMatch("kogui", ""), null);
});

test("validates stored entries and fixed-head pages before accepting a revision", () => {
  const entry = { id: "one", word: "a", version: 1, translations: [] };
  const snapshot = { dictionaryId: "kogui-es", revision: 7, entries: [] };
  const page = { dictionaryId: "kogui-es", from: 7, revision: 8, head: 9, changes: [{ revision: 8, entry }] };
  assert.deepEqual(core.parseChangePage(snapshot, page, 9), page);
  assert.throws(() => core.parseChangePage(snapshot, page, 10));
  assert.throws(() => core.parseChangePage(snapshot, { ...page, head: 7 }));
  assert.throws(() => core.parseChangePage(snapshot, { ...page, revision: 7, changes: [] }));
  assert.throws(() => core.parseChangePage(snapshot, { ...page, changes: [{ revision: 9, entry }] }));
  assert.throws(() => core.parseChangePage(snapshot, { ...page, changes: [{ revision: 8, entry: { ...entry, word: 15 } }] }));
  assert.throws(() => core.parseSnapshot({ ...snapshot, entries: [{ ...entry, translations: [{ id: "invalid" }] }] }, "kogui-es"));
});
