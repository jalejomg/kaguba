"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { TestD1 } = require("./d1-fixture.js");

const origin = "http://localhost:8787";
const dictionaryPath = "/api/dictionaries/kogui-es";
const sessionTokens = {
  admin: "A".repeat(43),
  reader: "B".repeat(43),
  editorA: "C".repeat(43),
  editorB: "D".repeat(43),
};

async function fixture(t) {
  const { default: worker } = await import("../backend/.build/worker.js");
  const db = new TestD1();
  t.after(() => db.close());
  const statements = [];
  for (const [id, token] of Object.entries(sessionTokens)) {
    const tokenHash = createHash("sha256").update(token).digest("base64url");
    statements.push(
      db.prepare("INSERT INTO users(id,google_subject,display_name) VALUES (?,?,?)").bind(id, `google-${id}`, id),
      db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)")
        .bind(tokenHash, id, Math.floor(Date.now() / 1000) + 3600),
      db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es',?)").bind(id),
    );
  }
  await db.batch([
    ...statements,
    db.prepare("UPDATE dictionaries SET admin_user_id='admin' WHERE id='kogui-es'"),
    db.prepare("INSERT INTO dictionary_editors(dictionary_id,user_id) VALUES ('kogui-es','editorA'),('kogui-es','editorB')"),
  ]);

  const env = { DB: db, APP_ORIGIN: origin, GOOGLE_CLIENT_ID: "", ASSETS: { fetch: () => new Response("asset") } };
  async function call(actor, path, method = "GET", body) {
    const headers = new Headers();
    if (actor) headers.set("Cookie", `kogui_session=${sessionTokens[actor]}`);
    if (method !== "GET") headers.set("Origin", origin);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await worker.fetch(new Request(origin + dictionaryPath + path, {
      method, headers, body: JSON.stringify(body),
    }), env);
    return { status: response.status, body: await response.json() };
  }

  return { db, call };
}

const createEntry = { operation: "create_entry", word: "Ána", translations: ["madre"] };

test("failed proposal writes roll back both creation and version changes", async t => {
  const { db, call } = await fixture(t);
  await db.prepare(`CREATE TRIGGER test_reject_initial_version BEFORE INSERT ON proposal_versions
    BEGIN SELECT RAISE(ABORT,'test initial version failure'); END`).run();
  assert.equal((await call("reader", "/proposals", "POST", createEntry)).status, 500);
  assert.deepEqual(await db.prepare("SELECT id FROM proposals").first(), null);
  await db.prepare("DROP TRIGGER test_reject_initial_version").run();

  const created = await call("reader", "/proposals", "POST", createEntry);
  assert.equal(created.status, 201);
  const id = created.body.id;
  await db.prepare(`CREATE TRIGGER test_reject_version_increment BEFORE UPDATE OF version ON proposals
    BEGIN SELECT RAISE(ABORT,'test version increment failure'); END`).run();
  const revision = { ...createEntry, word: "Bena", version: 1 };
  assert.equal((await call("reader", `/proposals/${id}`, "PATCH", revision)).status, 500);
  assert.deepEqual((await db.prepare("SELECT version FROM proposal_versions WHERE proposal_id=?").bind(id).all()).results,
    [{ version: 1 }]);
  await db.prepare("DROP TRIGGER test_reject_version_increment").run();

  assert.deepEqual(await call("reader", `/proposals/${id}`, "PATCH", revision), {
    status: 200, body: { id, version: 2, status: "open" },
  });
  assert.equal((await call("reader", `/proposals/${id}`, "PATCH", revision)).status, 409);
  assert.deepEqual((await db.prepare("SELECT version FROM proposal_versions WHERE proposal_id=? ORDER BY version").bind(id).all()).results,
    [{ version: 1 }, { version: 2 }]);
});

test("failed publication rolls back its review and revoked approvals cannot publish", async t => {
  const { call } = await fixture(t);
  assert.equal((await call("editorA", "/edits", "POST", createEntry)).status, 201);
  const initial = await call(null, "/changes?since=0");
  const entry = initial.body.changes[0].entry;
  const update = { operation: "update_word", entryId: entry.id, baseVersion: entry.version, word: "Bena" };
  const proposal = await call("reader", "/proposals", "POST", update);
  const path = `/proposals/${proposal.body.id}`;
  const vote = { decision: "approve", version: proposal.body.version };

  assert.deepEqual(await call("editorA", path + "/review", "POST", vote), { status: 200, body: { status: "open" } });
  assert.equal((await call("editorA", "/edits", "POST", { ...update, word: "Cambio posterior" })).status, 201);
  assert.equal((await call("editorB", path + "/review", "POST", vote)).status, 409);
  const afterConflict = (await call("reader", path)).body;
  assert.equal(afterConflict.status, "open");
  assert.equal(afterConflict.approvals, 1);
  assert.deepEqual(afterConflict.reviews.map(review => review.reviewerId), ["editorA"]);

  assert.equal((await call("admin", "/members/editorA", "PATCH", { role: "reader" })).status, 200);
  assert.equal((await call("editorA", path + "/review", "POST", vote)).status, 403);
  assert.deepEqual(await call("editorB", path + "/review", "POST", vote), { status: 200, body: { status: "open" } });
  assert.deepEqual(await call("editorB", path + "/review", "POST", vote), { status: 200, body: { status: "open" } });
  const afterRevocation = (await call("reader", path)).body;
  assert.equal(afterRevocation.approvals, 1);
  assert.deepEqual(afterRevocation.reviews.map(review => review.reviewerId).sort(), ["editorA", "editorB"]);
  const history = (await call(null, "/changes?since=0")).body;
  assert.equal(history.head, 2);
  assert.deepEqual(history.changes.map(change => change.revision), [1, 2]);
  assert.equal(history.changes[1].entry.word, "Cambio posterior");
});

test("failed editor grants roll back the audit and unchanged roles do not add records", async t => {
  const { db, call } = await fixture(t);
  const rolePath = "/members/reader";
  await db.prepare(`CREATE TRIGGER test_reject_grant BEFORE INSERT ON dictionary_editors
    BEGIN SELECT RAISE(ABORT,'test grant failure'); END`).run();
  assert.equal((await call("admin", rolePath, "PATCH", { role: "editor" })).status, 500);
  assert.equal((await call("reader", "/me")).body.role, "reader");
  assert.equal(await db.prepare("SELECT action FROM membership_audit").first(), null);
  await db.prepare("DROP TRIGGER test_reject_grant").run();

  for (const role of ["editor", "editor", "reader", "reader"]) {
    assert.deepEqual(await call("admin", rolePath, "PATCH", { role }), { status: 200, body: { ok: true } });
  }
  assert.equal((await call("reader", "/me")).body.role, "reader");
  assert.deepEqual((await db.prepare("SELECT dictionary_id,actor_id,user_id,action FROM membership_audit ORDER BY rowid").all()).results,
    ["grant", "revoke"].map(action => ({ dictionary_id: "kogui-es", actor_id: "admin", user_id: "reader", action })));
});
