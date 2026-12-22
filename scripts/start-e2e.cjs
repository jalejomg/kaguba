const { spawn, spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join } = require("node:path");

const host = "127.0.0.1";
const port = process.env.KAUGIAN_E2E_PORT || "8791";
const origin = `http://${host}:${port}`;
const directory = mkdtempSync(join(tmpdir(), "kaugian-e2e-"));
const persist = join(directory, "d1");
const manifest = require.resolve("wrangler/package.json");
const packageBin = join(dirname(manifest), require(manifest).bin.wrangler);
const env = {
  ...process.env,
  XDG_CONFIG_HOME: join(directory, "config"),
  WRANGLER_LOG_PATH: join(directory, "logs"),
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_SEND_ERROR_REPORTS: "false",
};
const options = ["--config", "wrangler.qa.jsonc", "--local", "--persist-to", persist];

process.on("exit", () => rmSync(directory, { recursive: true, force: true }));

const migration = spawnSync(process.execPath, [
  packageBin, "d1", "migrations", "apply", "DB", ...options,
], { env, stdio: "inherit" });
if (migration.status !== 0) process.exit(migration.status || 1);

const server = spawn(process.execPath, [
  packageBin, "dev", ...options, "--ip", host, "--port", port,
  "--var", `APP_ORIGIN:${origin}`,
], { env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.kill(signal));
server.on("exit", code => { process.exitCode = code || 0; });
