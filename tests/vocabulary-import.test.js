"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { test } = require("node:test");
const { TestD1 } = require("./d1-fixture.js");

const origin = "https://kaugian.test";
const target = "/api/dictionaries/target";
const vocabulary = target + "/vocabulary";
const tokens = { admin: "A".repeat(43), editor: "E".repeat(43), platform: "P".repeat(43) };

async function fixture(t) {
  const db = new TestD1();
  t.after(() => db.close());
  const { app } = await import("../backend/.build/app.js");
  const env = { DB: db, APP_ORIGIN: origin };
  await db.batch([
    db.prepare("INSERT INTO users(id,google_subject,display_name) VALUES ('admin','a','Admin'),('editor','e','Editor'),('platform','p','Platform')"),
    ...Object.entries(tokens).map(([id, token]) => db.prepare("INSERT INTO sessions VALUES (?,?,?)")
      .bind(createHash("sha256").update(token).digest("base64url"), id, Math.floor(Date.now() / 1000) + 3600)),
    db.prepare("INSERT INTO platform_admins(singleton,user_id) VALUES (1,'platform')"),
    db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es','admin')"),
    db.prepare("UPDATE dictionaries SET admin_user_id='admin' WHERE id='kogui-es'"),
    db.prepare("INSERT INTO languages(id,display_name) VALUES ('qa','Test')"),
    db.prepare(`INSERT INTO dictionaries(id,name,source_language,target_language,admin_user_id,slug,primary_language_id,target_language_id)
      VALUES ('target','Target','kogui','qa','admin','kogui-qa','kogui','qa'),('foreign','Foreign','es','qa','admin','es-qa','es','qa')`),
    db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('target','editor')"),
    db.prepare("INSERT INTO dictionary_editors(dictionary_id,user_id) VALUES ('target','editor')"),
    db.prepare(`INSERT INTO entries(id,dictionary_id,word) VALUES
      ('source-accent','kogui-es','Ána'),('source-homonym','kogui-es','Ána'),('source-plain','kogui-es','Ana'),
      ('source-old','kogui-es','Original'),('target-a','target','Ána'),('target-b','target','Ána'),
      ('foreign-word','foreign','Secreto')`),
    db.prepare("INSERT INTO translations(id,dictionary_id,entry_id,text,normalized) VALUES ('source-translation','kogui-es','source-plain','Madre','madre')"),
  ]);

  async function request(path, { who = "admin", body, status = 200, from = origin } = {}) {
    const headers = new Headers();
    if (who) headers.set("Cookie", "__Host-kogui_session=" + tokens[who]);
    if (body) {
      headers.set("Origin", from);
      headers.set("Content-Type", "application/json");
    }
    const response = await app.request(origin + path, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) }, env);
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return data;
  }
  return { db, request };
}

test("imports exact forms at a fixed source revision and leaves destination homonyms, translations and edits independent", async t => {
  const { db, request } = await fixture(t);
  const sources = await request(vocabulary + "/sources");
  assert.deepEqual(sources.items.map(item => item.id), ["kogui-es"]);
  const words = await request(vocabulary + "/words?source=kogui-es&q=" + encodeURIComponent("Á"), { who: "platform" });
  assert.deepEqual(words.items.map(item => item.word), ["Ána"]);

  const path = vocabulary + "/imports";
  const selection = { id: "all", sourceId: "kogui-es", mode: "all" };
  const first = await request(path, { body: selection });
  assert.deepEqual(await request(path, { body: selection }), first);
  const one = await request(path, { body: { ...selection, id: "one", mode: "selected", words: [words.items[0].id] } });
  assert.equal(one.imported, 0);
  const oneDone = await request(path + "/one", { body: { cursor: 0 } });
  assert.deepEqual([oneDone.imported, oneDone.skipped], [0, 1]);

  await request("/api/dictionaries/kogui-es/edits", { status: 201,
    body: { operation: "update_word", word: "Corregida", entryId: "source-old", baseVersion: 1 } });
  await request("/api/dictionaries/kogui-es/edits", { status: 201,
    body: { operation: "create_entry", word: "Posterior" } });
  assert.equal((await request(vocabulary + "/words?source=kogui-es&q=Original")).items.length, 0);

  const body = { cursor: 0 };
  const [left, right] = await Promise.all([
    request(path + "/all", { body }), request(path + "/all", { body, who: "platform" }),
  ]);
  assert.deepEqual(left, right);
  assert.deepEqual([left.complete, left.imported, left.skipped], [true, 2, 1]);
  const delta = await request(target + "/changes?since=0", { who: null });
  assert.equal(delta.revision, 2);
  assert.deepEqual(delta.changes.map(item => item.entry.word), ["Ana", "Original"]);
  for (const { entry } of delta.changes) {
    assert.equal(entry.version, 1);
    assert.deepEqual(entry.translations, []);
    assert.ok(!entry.id.startsWith("source-"));
  }
  const sourceForm = await db.prepare("SELECT word_id FROM entries WHERE id='source-plain'").first();
  const destinationForm = await db.prepare("SELECT word_id FROM entries WHERE id=?").bind(delta.changes[0].entry.id).first();
  assert.deepEqual(sourceForm, destinationForm);
  await request(target + "/edits", { status: 201,
    body: { operation: "update_word", word: "Otra", entryId: delta.changes[0].entry.id, baseVersion: 1 } });
  assert.equal((await request("/api/dictionaries/kogui-es/entries/source-plain")).word, "Ana");
  assert.equal((await request("/api/dictionaries/kogui-es/entries/source-plain")).translations[0].text, "Madre");
  for (const id of ["target-a", "target-b"]) {
    const entry = await request(target + "/entries/" + id);
    assert.equal(entry.version, 1);
    assert.equal(entry.word, "Ána");
  }
});

test("authorization, suspension and quota failures preserve the saved checkpoint", async t => {
  const { db, request } = await fixture(t);
  const path = vocabulary + "/imports";
  const first = { id: "job", sourceId: "kogui-es", mode: "all" };
  const body = { cursor: 0 };
  await request(vocabulary + "/sources", { who: null, status: 401 });
  await request(vocabulary + "/sources", { who: "editor", status: 403 });
  await request(vocabulary + "/words?source=foreign", { status: 404 });
  await request(path, { body: first, who: "editor", status: 403 });
  await request(path, { body: first, from: "https://elsewhere.test", status: 403 });
  await request(path, { body: { ...first, sourceId: "target" }, status: 404 });
  const foreign = await db.prepare("SELECT word_id FROM entries WHERE id='foreign-word'").first();
  await request(path, { body: { ...first, mode: "selected", words: [foreign.word_id] }, status: 409 });
  const original = await request(path, { body: first, who: "platform" });
  await request("/api/dictionaries/foreign/vocabulary/imports/job", { body, status: 404 });

  await db.prepare("UPDATE dictionaries SET status='suspended' WHERE id='kogui-es'").run();
  await request(path + "/job", { body, status: 410 });
  await db.prepare("UPDATE dictionaries SET status='active' WHERE id='kogui-es'").run();
  await db.prepare("UPDATE dictionaries SET status='suspended' WHERE id='target'").run();
  await request(path + "/job", { body, status: 410 });
  await db.prepare("UPDATE dictionaries SET status='active',admin_user_id='editor' WHERE id='target'").run();
  await request(path + "/job", { body, status: 403 });
  await db.prepare("INSERT INTO vocabulary_import_budget VALUES (1,date('now'),3999)").run();
  await request(path + "/job", { body, who: "editor", status: 429 });
  assert.deepEqual((await request(path, { who: "editor" })).items, [original]);
  assert.equal((await request(target + "/changes?since=0")).revision, 0);
  await db.prepare("UPDATE vocabulary_import_budget SET utc_day=date('now','-1 day')").run();
  const done = await request(path + "/job", { body, who: "editor" });
  assert.deepEqual([done.complete, done.imported, done.skipped], [true, 2, 1]);
  assert.deepEqual((await request(path, { who: "editor" })).items, []);
  assert.deepEqual((await request(path, { who: "editor" })).recent, [done]);
});

test("different concurrent jobs skip forms that a manual edit or another job has already published", async t => {
  const { request } = await fixture(t);
  const path = vocabulary + "/imports";
  const { items } = await request(vocabulary + "/words?source=kogui-es");
  const selected = { sourceId: "kogui-es", mode: "selected",
    words: items.filter(item => item.word !== "Ána").map(item => item.id) };
  await request(path, { body: { ...selected, id: "first" } });
  await request(path, { body: { ...selected, id: "second" } });
  const [, first, second] = await Promise.all([
    request(target + "/edits", { status: 201, who: "editor", body: { operation: "create_entry", word: "Ana" } }),
    request(path + "/first", { body: { cursor: 0 } }),
    request(path + "/second", { body: { cursor: 0 }, who: "platform" }),
  ]);
  assert.equal(first.imported + second.imported, 1);
  assert.equal(first.skipped + second.skipped, 3);
  const delta = await request(target + "/changes?since=0");
  assert.deepEqual(delta.changes.map(change => change.entry.word), ["Ana", "Original"]);
});
