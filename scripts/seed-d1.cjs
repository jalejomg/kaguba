const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const args = process.argv.slice(2);
if (args.length !== 1 || !["--local", "--remote"].includes(args[0])) {
  console.error("Uso: node scripts/seed-d1.cjs --local|--remote");
  process.exit(1);
}
const generate = spawnSync(process.execPath, ["scripts/generate-seed-sql.cjs"], { stdio: "inherit" });
if (generate.status !== 0) process.exit(generate.status || 1);
const dir = "backend/seed/generated";
for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) {
  console.log("Importando " + file);
  const run = spawnSync("npx", ["--yes", "wrangler@4", "d1", "execute", "kogui-dictionary", args[0], "--file", dir + "/" + file],
    { stdio: "inherit" });
  if (run.status !== 0) {
    console.error("Importación detenida. Puedes reintentar el comando; los IDs existentes se conservan.");
    process.exit(run.status || 1);
  }
}
