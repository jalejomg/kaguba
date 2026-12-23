const assert = require("node:assert/strict");
const { test } = require("node:test");

const endpoint = "/api/dictionaries/kogui-es";
const entry = { id: "entry", word: "Ána", version: 1, translations: [] };
const proposal = {
  id: "proposal", author_id: "reader", author_name: "Lector", version: 1, status: "open",
  created_at: "2025-01-01", resolved_at: null, closure_reason: null, operation: "create_entry",
  entry_id: null, base_version: null, base: null, payload: { word: "Ána", translations: [] },
  approvals: 0, reviews: [],
};
const change = { operation: "create_entry", word: "Ána", translations: [] };

test("RPC facade preserves the existing HTTP request for every operation", async t => {
  const { api, LOGIN_URL } = await import("../src/infrastructure/api.ts");
  assert.equal(LOGIN_URL, "/api/auth/login?dictionary=kogui-es");
  const ack = { ok: true };
  const mutation = { id: "proposal", version: 1, status: "open" };
  const emptyPage = { items: [], nextOffset: null };
  const page = { dictionaryId: "kogui-es", from: 1, revision: 1, head: 2, changes: [] };
  let response;
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(response));

  const calls = [
    [() => api.getAccount(), "GET", endpoint + "/me", undefined,
      { user: null, role: "anonymous", joined: false, loginConfigured: true }],
    [() => api.join(), "POST", endpoint + "/join", {}, ack],
    [() => api.logout(), "POST", "/api/auth/logout", {}, ack],
    [() => api.getEntry("uno/dos?"), "GET", endpoint + "/entries/uno%2Fdos%3F", undefined, entry],
    [() => api.getChanges(1, undefined), "GET", endpoint + "/changes?since=1", undefined, page],
    [() => api.getChanges(1, 2), "GET", endpoint + "/changes?since=1&until=2", undefined, page],
    [() => api.listProposals("mine", 50), "GET", endpoint + "/proposals?offset=50&mine=1", undefined, emptyPage],
    [() => api.listProposals("review", 0), "GET", endpoint + "/proposals?offset=0", undefined, emptyPage],
    [() => api.getProposal("uno/dos?"), "GET", endpoint + "/proposals/uno%2Fdos%3F", undefined, proposal],
    [() => api.createProposal(change), "POST", endpoint + "/proposals", change, mutation],
    [() => api.updateProposal("proposal", 1, change), "PATCH", endpoint + "/proposals/proposal", { ...change, version: 1 }, mutation],
    [() => api.publish(change), "POST", endpoint + "/edits", change, ack],
    [() => api.review("proposal", { version: 1, decision: "deny" }), "POST", endpoint + "/proposals/proposal/review",
      { version: 1, decision: "deny" }, { status: "open" }],
    [() => api.close("proposal", { version: 1, reason: "Duplicada" }), "POST", endpoint + "/proposals/proposal/close",
      { version: 1, reason: "Duplicada" }, { status: "closed" }],
    [() => api.getPendingCount(), "GET", endpoint + "/proposals/count", undefined, { count: 4 }, 4],
    [() => api.listMembers(100), "GET", endpoint + "/members?offset=100", undefined, emptyPage],
    [() => api.setRole("uno/dos?", "editor"), "PATCH", endpoint + "/members/uno%2Fdos%3F", { role: "editor" }, ack],
  ];

  for (const [send, method, url, body, payload, value = payload] of calls) {
    response = payload;
    const before = fetch.mock.callCount();
    assert.deepEqual(await send(), value, url);
    assert.equal(fetch.mock.callCount(), before + 1, url);
    const { arguments: [target, options] } = fetch.mock.calls.at(-1);
    assert.equal(target, url);
    assert.equal(options.method, method);
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.body, body === undefined ? undefined : JSON.stringify(body));
    assert.deepEqual(Object.fromEntries(new Headers(options.headers)), body === undefined ? {} : { "content-type": "application/json" });
  }
});

test("RPC requests preserve caller cancellation and both request deadlines", async t => {
  const { api } = await import("../src/infrastructure/api.ts");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const signals = [];
  t.mock.method(globalThis, "fetch", async (_path, { signal }) => {
    signals.push(signal);
    return new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException("Aborted", "AbortError"));
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
  });

  const caller = new AbortController();
  const cancelled = assert.rejects(api.getEntry("entry", caller.signal), { name: "AbortError" });
  caller.abort();
  await cancelled;

  const synchronization = assert.rejects(api.getChanges(0, undefined), { name: "AbortError" });
  t.mock.timers.tick(9_999);
  assert.equal(signals.at(-1).aborted, false);
  t.mock.timers.tick(1);
  await synchronization;

  const ordinary = assert.rejects(api.getAccount(), { name: "AbortError" });
  t.mock.timers.tick(11_999);
  assert.equal(signals.at(-1).aborted, false);
  t.mock.timers.tick(1);
  await ordinary;
  assert.equal(signals.length, 3);
});

test("RPC response types do not bypass client validation or error handling", async t => {
  const { api, ApiError } = await import("../src/infrastructure/api.ts");
  const replies = [
    Response.json({ ...proposal, entry_id: "unexpected" }),
    Response.json({ ...entry, translations: [null] }),
    Response.json({ id: "proposal", status: "open", version: "two" }),
    Response.json({ status: "rejected" }),
    Response.json({ count: -1 }),
    Response.json({ ok: false }),
    new Response("Unavailable", { status: 503 }),
    new Response("Not JSON"),
  ];
  const fetch = t.mock.method(globalThis, "fetch", async () => replies.shift());
  for (const send of [
    () => api.getProposal("proposal"), () => api.getEntry("entry"), () => api.createProposal(change),
    () => api.review("proposal", { version: 1, decision: "approve" }), () => api.getPendingCount(), () => api.join(),
  ]) {
    await assert.rejects(send(), /No se pudo conectar al servicio/);
  }
  await assert.rejects(api.getAccount(), error => error instanceof ApiError &&
    error.status === 503 && error.message === "No se pudo completar la solicitud.");
  await assert.rejects(api.getAccount(), /No se pudo conectar al servicio/);
  assert.equal(fetch.mock.callCount(), 8);
});
