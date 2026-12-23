const assert = require("node:assert/strict");
const { test } = require("node:test");

const dictionaryPath = "/api/dictionaries/kogui-es";
const account = { user: null, role: "anonymous", joined: false, loginConfigured: true };

test("same-origin API requests preserve methods, payloads, pagination and browser credentials", async t => {
  const { api } = await import("../src/infrastructure/api.ts");
  const request = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.endsWith("/me")) return Response.json(account);
    if (url.includes("?offset=")) return Response.json({ items: [], nextOffset: 100 });
    assert.equal(new Headers(options.headers).get("Content-Type"), "application/json");
    assert.deepEqual(JSON.parse(options.body), {
      operation: "update_translation", entryId: "entry", translationId: "old", text: "abuela", baseVersion: 2, version: 5,
    });
    return Response.json({ id: "proposal", version: 6, status: "open" });
  });

  assert.deepEqual(await api.getAccount(), account);
  assert.deepEqual(await api.listProposals("mine", 50), { items: [], nextOffset: 100 });
  const changed = await api.updateProposal("proposal", 5, {
    operation: "update_translation", entryId: "entry", translationId: "old", text: "abuela", baseVersion: 2,
  });
  assert.equal(changed.version, 6);
  assert.deepEqual(request.mock.calls.map(({ arguments: [url, options] }) => [url, options.method]), [
    [`${dictionaryPath}/me`, "GET"], [`${dictionaryPath}/proposals?offset=50&mine=1`, "GET"],
    [`${dictionaryPath}/proposals/proposal`, "PATCH"],
  ]);
  for (const { arguments: [, options] } of request.mock.calls) {
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.cache, "no-store");
  }
});

test("API errors preserve the server status and Spanish message without retrying writes", async t => {
  const { api, ApiError } = await import("../src/infrastructure/api.ts");
  const statuses = [401, 403, 409, 429];
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Inténtalo otra vez." }, { status: statuses.shift() }));
  for (const status of [401, 403, 409, 429]) {
    await assert.rejects(api.createProposal({ operation: "create_entry", word: "qa", translations: [] }),
      error => error instanceof ApiError && error.status === status && error.message === "Inténtalo otra vez.");
  }
  assert.equal(request.mock.callCount(), 4);
});

test("account and pagination responses reject malformed or mismatched data", async t => {
  const { api } = await import("../src/infrastructure/api.ts");
  t.mock.method(globalThis, "fetch", async url => Response.json(url.endsWith("/me")
    ? { ...account, role: "admin" }
    : { items: [{ id: "reader" }], nextOffset: "100" }));
  await assert.rejects(api.getAccount(), /No se pudo conectar al servicio/);
  await assert.rejects(api.listMembers(0), /No se pudo conectar al servicio/);
});

test("request cancellation propagates from the caller and from the deadline", async t => {
  const { requestJson } = await import("../src/infrastructure/api.ts");
  t.mock.method(globalThis, "fetch", async (_url, { signal }) => {
    return new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException("Aborted", "AbortError"));
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  });
  const caller = new AbortController();
  const request = requestJson(`${dictionaryPath}/me`, { signal: caller.signal });
  caller.abort();
  await assert.rejects(request, { name: "AbortError" });
  await assert.rejects(requestJson(`${dictionaryPath}/me`, { timeoutMs: 10 }), { name: "AbortError" });
});
