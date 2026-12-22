const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
// Keep local QA configuration and logs inside the ignored Wrangler directory.
process.env.XDG_CONFIG_HOME ||= path.resolve(".wrangler/qa-config");
process.env.WRANGLER_LOG_PATH ||= path.resolve(".wrangler/qa-logs");
process.env.WRANGLER_SEND_METRICS ||= "false";
process.env.WRANGLER_SEND_ERROR_REPORTS ||= "false";
const cli = "node_modules/wrangler/bin/wrangler.js";
if (!fs.existsSync(cli)) { console.error("Instala las dependencias con npm ci."); process.exit(1); }
function run(args) {
  const result = spawnSync(process.execPath, [cli, ...args, "--config", "wrangler.qa.jsonc"], { stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}
run(["d1", "migrations", "apply", "kogui-dictionary-qa", "--local"]);
const check = spawnSync(process.execPath, [cli, "d1", "execute", "kogui-dictionary-qa", "--local",
  "--config", "wrangler.qa.jsonc", "--command",
  "SELECT (SELECT count(*) FROM entries WHERE dictionary_id='kogui-es') AS entries, (SELECT count(*) FROM translations WHERE dictionary_id='kogui-es') AS translations", "--json"], { encoding: "utf8" });
if (check.status !== 0) { console.error(check.stderr || check.stdout); process.exit(check.status || 1); }
let counts;
try { counts = JSON.parse(check.stdout.slice(check.stdout.indexOf("[\n")))[0].results[0]; }
catch { console.error("No se pudo comprobar la base local.", check.stdout); process.exit(1); }
const seed = JSON.parse(fs.readFileSync("data/kogui-seed.json", "utf8"));
const translationCount = seed.entries.reduce((n, entry) => n + entry.translations.length, 0);
if (counts.entries < seed.entries.length || counts.translations < translationCount) {
  const generated = spawnSync(process.execPath, ["scripts/generate-seed-sql.cjs"], { stdio: "inherit" });
  if (generated.status !== 0) process.exit(generated.status || 1);
  const dir = "backend/seed/generated";
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".sql")).sort())
    run(["d1", "execute", "kogui-dictionary-qa", "--local", "--file", dir + "/" + file]);
}
console.log("\nAbre http://localhost:8787/qa para elegir una cuenta de prueba.\n");
const server = spawn(process.execPath, [cli, "dev", "--config", "wrangler.qa.jsonc", "--local",
  "--ip", "127.0.0.1", "--port", "8787"], { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", code => process.exit(code || 0));
