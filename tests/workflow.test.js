"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto, createHash } = require("node:crypto");
const { TestD1 } = require("./d1-fixture.js");
globalThis.crypto ||= webcrypto;
const origin = "http://localhost:8787";
const tokens = { admin: "A".repeat(43), reader: "B".repeat(43), ed1: "C".repeat(43), ed2: "D".repeat(43), ed3: "E".repeat(43), other: "F".repeat(43) };
const hash = s => createHash("sha256").update(s).digest("base64url");
async function fixture(t) {
  const { default: worker } = await import("../backend/.build/worker.js");
  const db = new TestD1();
  t.after(() => db.close());
  const statements = [];
  for (const [id, token] of Object.entries(tokens)) {
    statements.push(db.prepare("INSERT INTO users(id,google_subject,display_name,email) VALUES (?,?,?,?)").bind(id, "google-" + id, id, id + "@example.test"));
    statements.push(db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)").bind(hash(token), id, Math.floor(Date.now()/1000)+3600));
    statements.push(db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es',?)").bind(id));
  }
  statements.push(db.prepare("UPDATE dictionaries SET admin_user_id='admin' WHERE id='kogui-es'"));
  statements.push(db.prepare("INSERT INTO dictionary_editors(dictionary_id,user_id) VALUES ('kogui-es','ed1'),('kogui-es','ed2'),('kogui-es','ed3')"));
  statements.push(db.prepare("INSERT INTO dictionaries(id,name,source_language,target_language) VALUES ('yukpa-es','Yukpa','yukpa','es')"));
  statements.push(db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('yukpa-es','other')"));
  statements.push(db.prepare("UPDATE dictionaries SET admin_user_id='other' WHERE id='yukpa-es'"));
  await db.batch(statements);
  const env = { DB: db, APP_ORIGIN: origin, GOOGLE_CLIENT_ID: "", ASSETS: { fetch: () => new Response("asset") } };
  async function call(user, path, method = "GET", body, extra = {}) {
    const headers = { ...extra };
    if (user) headers.Cookie = "kogui_session=" + tokens[user];
    if (method !== "GET") { headers.Origin ||= origin; headers["Content-Type"] = "application/json"; }
    const res = await worker.fetch(new Request(origin + "/api/dictionaries/" + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
    return { status: res.status, body: await res.json() };
  }
  return { db, env, worker, call };
}
const create = { operation: "create_entry", word: "Ána", translations: ["madre", "mamá"] };
test("reader proposals, reversible denials, two distinct editor approvals and public sync", async t => {
  const { call } = await fixture(t);
  const p = await call("reader", "kogui-es/proposals", "POST", create);
  assert.equal(p.status, 201);
  const id = p.body.id, review = (user, decision) => call(user, "kogui-es/proposals/" + id + "/review", "POST",
    { version: 1, decision, reason: "Revisar", suggestion: "Otra opción" });
  assert.equal((await review("ed1", "deny")).body.status, "open");
  assert.equal((await review("ed2", "approve")).body.status, "open");
  assert.equal((await review("ed2", "approve")).body.status, "open");
  assert.equal((await review("ed1", "approve")).body.status, "applied");
  assert.equal((await review("ed3", "approve")).status, 409);
  const changes = await call(null, "kogui-es/changes?since=0");
  assert.equal(changes.body.head, 1);
  assert.equal(changes.body.changes[0].entry.word, "Ána");
  assert.deepEqual(changes.body.changes[0].entry.translations.map(x => x.text).sort(), ["madre", "mamá"].sort());
  assert.equal((await call(null, "kogui-es/changes?since=1")).body.changes.length, 0);
});
test("admin approval and separate closure; editors cannot close or review their own proposals", async t => {
  const { call } = await fixture(t);
  const p = (await call("ed1", "kogui-es/proposals", "POST", create)).body.id;
  const review = (user, decision) => call(user, "kogui-es/proposals/" + p + "/review", "POST", { version: 1, decision });
  assert.equal((await review("ed1", "approve")).status, 409);
  assert.equal((await review("admin", "deny")).body.status, "open");
  assert.equal((await call("ed2", "kogui-es/proposals/" + p + "/close", "POST", { version: 1 })).status, 403);
  assert.equal((await review("admin", "approve")).body.status, "applied");
  const p2 = (await call("reader", "kogui-es/proposals", "POST", create)).body.id;
  assert.equal((await call("admin", "kogui-es/proposals/" + p2 + "/close", "POST", { version: 1, reason: "Duplicada" })).body.status, "closed");
  assert.equal((await call("ed1", "kogui-es/proposals/" + p2 + "/review", "POST", { version: 1, decision: "approve" })).status, 409);
});
test("author revisions invalidate old votes and only the author can revise", async t => {
  const { call } = await fixture(t);
  const id = (await call("reader", "kogui-es/proposals", "POST", create)).body.id;
  await call("ed1", "kogui-es/proposals/" + id + "/review", "POST", { version: 1, decision: "approve" });
  assert.equal((await call("ed2", "kogui-es/proposals/" + id, "PATCH", { ...create, version: 1 })).status, 409);
  assert.equal((await call("reader", "kogui-es/proposals/" + id, "PATCH", { ...create, word: "Bena", version: 1 })).body.version, 2);
  assert.equal((await call("ed2", "kogui-es/proposals/" + id + "/review", "POST", { version: 1, decision: "approve" })).status, 409);
  assert.equal((await call("ed2", "kogui-es/proposals/" + id + "/review", "POST", { version: 2, decision: "approve" })).body.status, "open");
  const detail = (await call("reader", "kogui-es/proposals/" + id)).body;
  assert.equal(detail.approvals, 1); assert.equal(detail.reviews.length, 1);
});
test("direct edits, translation versions, conflicts and duplicate translations", async t => {
  const { call } = await fixture(t);
  assert.equal((await call("reader", "kogui-es/edits", "POST", create)).status, 403);
  assert.equal((await call("ed1", "kogui-es/edits", "POST", create)).status, 201);
  let entry = (await call(null, "kogui-es/changes?since=0")).body.changes[0].entry;
  const update = { operation: "update_translation", entryId: entry.id, baseVersion: 1, translationId: entry.translations[0].id, text: "abuela" };
  assert.equal((await call("ed2", "kogui-es/edits", "POST", update)).status, 201);
  assert.equal((await call("ed1", "kogui-es/edits", "POST", update)).status, 409);
  entry = (await call(null, "kogui-es/entries/" + entry.id)).body;
  assert.equal(entry.version, 2);
  assert.equal((await call("ed1", "kogui-es/edits", "POST",
    { operation: "add_translation", entryId: entry.id, baseVersion: 2, text: " ABUELA " })).status, 409);
  assert.equal((await call(null, "kogui-es/changes?since=0&until=1")).body.changes.length, 1);
});
test("dictionary boundaries, admin role changes, and revoked votes", async t => {
  const { call } = await fixture(t);
  assert.equal((await call("ed1", "yukpa-es/edits", "POST", create)).status, 403);
  assert.equal((await call("admin", "yukpa-es/members")).status, 403);
  assert.equal((await call("admin", "kogui-es/members")).body.items.some(x => x.id === "other" && x.role === "reader"), true);
  assert.equal((await call("reader", "kogui-es/members/reader", "PATCH", { role: "editor" })).status, 403);
  assert.equal((await call("admin", "kogui-es/members/admin", "PATCH", { role: "editor" })).status, 400);
  const id = (await call("reader", "kogui-es/proposals", "POST", create)).body.id;
  await call("ed1", "kogui-es/proposals/" + id + "/review", "POST", { version: 1, decision: "approve" });
  await call("admin", "kogui-es/members/ed1", "PATCH", { role: "reader" });
  assert.equal((await call("ed1", "kogui-es/proposals/" + id + "/review", "POST", { version: 1, decision: "approve" })).status, 403);
  assert.equal((await call("ed2", "kogui-es/proposals/" + id + "/review", "POST", { version: 1, decision: "approve" })).body.status, "open");
  await call("admin", "kogui-es/members/reader", "PATCH", { role: "editor" });
  assert.equal((await call("reader", "kogui-es/edits", "POST", create)).status, 201);
  assert.equal((await call("other", "kogui-es/proposals/" + id)).status, 404);
});
test("anonymous writes, CSRF, invalid payloads and stale proposals are rejected", async t => {
  const { call } = await fixture(t);
  assert.equal((await call(null, "kogui-es/proposals", "POST", create)).status, 401);
  assert.equal((await call("reader", "kogui-es/proposals", "POST", create, { Origin: "https://evil.test" })).status, 403);
  assert.equal((await call("reader", "kogui-es/proposals", "POST", { ...create, word: " " })).status, 400);
  assert.equal((await call("reader", "kogui-es/proposals")).status, 403);
  await call("ed1", "kogui-es/edits", "POST", create);
  const e = (await call(null, "kogui-es/changes?since=0")).body.changes[0].entry;
  const change = { operation: "update_word", entryId: e.id, baseVersion: e.version, word: "B" };
  const id = (await call("reader", "kogui-es/proposals", "POST", change)).body.id;
  await call("ed1", "kogui-es/edits", "POST", { ...change, word: "C" });
  assert.equal((await call("admin", "kogui-es/proposals/" + id + "/review", "POST", { version: 1, decision: "approve" })).status, 409);
  assert.equal((await call("reader", "kogui-es/proposals/" + id)).body.status, "open");
});
