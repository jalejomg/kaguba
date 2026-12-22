const fs = require("node:fs");
const core = require("../src/features/dictionary/core.mts");
const snapshot = JSON.parse(fs.readFileSync("data/kogui-seed.json", "utf8"));
const quote = s => "'" + String(s).replace(/'/g, "''") + "'";
const directory = "backend/seed/generated";
fs.rmSync(directory, { recursive: true, force: true });
fs.mkdirSync(directory, { recursive: true });
function chunks(table, columns, rows, prefix) {
  for (let start = 0, part = 1; start < rows.length; start += 5000, part++) {
    const chunk = rows.slice(start, start + 5000), statements = [];
    for (let i = 0; i < chunk.length; i += 75) {
      const values = chunk.slice(i, i + 75).map(row => "(" + row.map(quote).join(",") + ")").join(",\n");
      statements.push("INSERT INTO " + table + " (" + columns + ") VALUES\n" + values + "\nON CONFLICT(id) DO NOTHING;");
    }
    const name = prefix + "-" + String(part).padStart(3, "0") + ".sql";
    fs.writeFileSync(directory + "/" + name, statements.join("\n") + "\n");
  }
}
chunks("entries", "id,dictionary_id,word", snapshot.entries.map(e => [e.id, snapshot.dictionaryId, e.word]), "01-entries");
chunks("translations", "id,dictionary_id,entry_id,text,normalized", snapshot.entries.flatMap(e =>
  e.translations.map(t => [t.id, snapshot.dictionaryId, e.id, t.text, core.normalizeTranslation(t.text)])), "02-translations");
console.log("Archivos SQL iniciales generados en " + directory);
