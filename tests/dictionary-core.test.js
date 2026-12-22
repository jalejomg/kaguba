"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const core = require("../src/dictionary-core.js");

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
