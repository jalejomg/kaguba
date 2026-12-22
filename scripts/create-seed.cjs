// Run once when establishing a new database. Never regenerate IDs after deployment.
const fs = require("node:fs");
const core = require("../src/features/dictionary/core.mts");
const rows = core.parseDictionary(fs.readFileSync("dictionary/diccionario_kogui.csv", "utf8"));
const entries = rows.map((row, i) => {
  const n = String(i + 1).padStart(6, "0");
  return {
    id: "kogui-es-e" + n, word: row.word, version: 1,
    translations: row.translation ? [{ id: "kogui-es-t" + n, text: row.translation }] : [],
  };
});
if (fs.existsSync("data/kogui-seed.json")) throw Error("La copia inicial ya existe. No se reemplazará.");
fs.writeFileSync("data/kogui-seed.json", JSON.stringify({ dictionaryId: "kogui-es", revision: 0, entries }));
console.log("Copia inicial creada con", entries.length, "entradas.");
