const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");

const port = process.env.KAUGIAN_BENCHMARK_PORT || "8793";
const origin = "http://127.0.0.1:" + port;
const base = "/api/dictionaries/kogui-es";
const start = performance.now();
const server = spawn(process.execPath, ["scripts/start-e2e.cjs"], {
  env: { ...process.env, KAUGIAN_E2E_PORT: port },
  stdio: ["ignore", "pipe", "pipe"],
});

async function call(path, { cookie, body, form, method = body || form ? "POST" : "GET" } = {}) {
  const headers = { Origin: origin };
  if (cookie) headers.Cookie = cookie;
  if (body) headers["Content-Type"] = "application/json";
  return fetch(origin + path, {
    headers, method, redirect: "manual", signal: AbortSignal.timeout(3000),
    body: body ? JSON.stringify(body) : form,
  });
}

async function startTimer() {
  let output = "";
  for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { output += chunk; });
  const deadline = start + 45000;
  while (server.exitCode === null && server.signalCode === null && performance.now() < deadline) {
    if (output.includes("Ready on " + origin)) {
      const ready = await call(base);
      assert.equal(ready.status, 200);
      await ready.arrayBuffer();
      return performance.now() - start;
    }
    await wait(25);
  }
  throw new Error("Disposable local Worker failed to start.\n" + output);
}

async function login(account) {
  const response = await call("/qa/session", { form: new URLSearchParams({ account }) });
  assert.equal(response.status, 303);
  return response.headers.get("set-cookie").split(";")[0];
}

async function sample(run) {
  const durations = [];
  let bytes;
  for (let i = 0; i < 100; i++) {
    const began = performance.now();
    const response = await run();
    assert.equal(response.status, 200);
    bytes = (await response.arrayBuffer()).byteLength;
    if (i >= 20) durations.push(performance.now() - began);
  }
  durations.sort((a, b) => a - b);
  return { p50Ms: durations[39], p95Ms: durations[75], bytes };
}

async function run() {
  const startupMs = await startTimer();
  const reader = await login("qa-reader");
  const editor = await login("qa-editor-a");
  const create = { operation: "create_entry", word: "prueba", translations: ["ejemplo"] };
  for (let index = 0; index < 3; index++) {
    const response = await call(base + "/edits", { cookie: editor, body: create });
    assert.equal(response.status, 201);
    await response.arrayBuffer();
  }
  const pending = await call(base + "/proposals", { cookie: reader, body: create });
  assert.equal(pending.status, 201);
  const { id } = await pending.json();
  const checks = {
    metadata: () => call(base),
    changes: () => call(base + "/changes?since=0&until=3"),
    anonymousAccount: () => call(base + "/me"),
    authenticatedAccount: () => call(base + "/me", { cookie: editor }),
    openProposals: () => call(base + "/proposals", { cookie: editor }),
    review: () => call(base + "/proposals/" + id + "/review", {
      cookie: editor, body: { version: 1, decision: "deny" },
    }),
  };
  const results = { startupMs };
  for (const [name, check] of Object.entries(checks)) results[name] = await sample(check);
  console.log(JSON.stringify(results, null, 2));
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "close");
    server.kill("SIGTERM");
    await stopped;
  }
});
