"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createDictionary } = require("../src/features/dictionary/synchronization.ts");

const dictionaryId = "kogui-es";
const seedEntry = { id: "fixture", word: "inicio", version: 1, translations: [] };
const seed = { dictionaryId, revision: 0, entries: [seedEntry] };
function page(from, revision, head, entry) {
  const changes = entry ? [{ revision, entry }] : [];
  return { dictionaryId, from, revision, head, changes };
}

test("deduplicates concurrent synchronization and requests all pages up to the fixed head", async t => {
  const first = { ...seedEntry, version: 2, word: "primera" };
  const second = { ...seedEntry, version: 3, word: "segunda" };
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(url);
    if (url === "/dictionary.json") return Response.json(seed);
    if (url.endsWith("?since=0")) return Response.json(page(0, 1, 2, first));
    if (url.endsWith("?since=1&until=2")) return Response.json(page(1, 2, 2, second));
    throw Error("Unexpected URL " + url);
  });
  const observed = [];
  const refresh = createDictionary(state => observed.push(state), new AbortController().signal);
  const pending = refresh();
  assert.equal(refresh(), pending);
  await pending;
  assert.deepEqual(calls, [
    "/api/dictionaries/kogui-es/changes?since=0",
    "/dictionary.json",
    "/api/dictionaries/kogui-es/changes?since=1&until=2",
  ]);
  assert.equal(observed.find(state => state.snapshot).snapshot.revision, 0);
  assert.deepEqual(observed.at(-1).snapshot, { dictionaryId, revision: 2, entries: [second] });
  assert.match(observed.at(-1).status, /almacenamiento local no disponible/);
});

test("keeps a valid in-memory dictionary when a page is invalid and can synchronize later", async t => {
  const edited = { ...seedEntry, version: 2, word: "nueva" };
  let reply = page(0, 2, 2, edited);
  t.mock.method(globalThis, "fetch", async url => {
    if (url === "/dictionary.json") return Response.json(seed);
    assert.match(url, /\/changes\?since=0$/);
    return Response.json(reply);
  });
  const observed = [];
  const lifetime = new AbortController();
  const refresh = createDictionary(state => observed.push(state), lifetime.signal);
  await refresh();
  assert.deepEqual(observed.at(-1).snapshot, seed);
  assert.match(observed.at(-1).status, /sin sincronizar/);
  reply = page(0, 1, 1, edited);
  await refresh();
  assert.deepEqual(observed.at(-1).snapshot, { dictionaryId, revision: 1, entries: [edited] });
  lifetime.abort();
  const before = observed.length;
  await refresh();
  assert.equal(observed.length, before);
});

test("a failed change feed never marks a partially initialized pack available", async t => {
  const id = "pair-test";
  const calls = [];
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(url);
    if (url.endsWith("?since=0")) return Response.json({ dictionaryId:id, from:0, revision:1, head:2,
      changes:[{revision:1,entry:seedEntry}] });
    return Response.json({error:"Cuota diaria agotada."},{status:503});
  });
  const observed = [];
  await createDictionary(state => observed.push(state), new AbortController().signal, id)();
  assert.deepEqual(calls, ["/api/dictionaries/pair-test/changes?since=0","/api/dictionaries/pair-test/changes?since=1&until=2"]);
  assert.ok(observed.every(state=>state.snapshot===null));
  assert.deepEqual(observed.at(-1).progress,{revision:1,head:2});
  assert.match(observed.at(-1).status,/temporalmente no disponible/);
});

test("an outage preserves the downloaded search data in memory", async t => {
  let limited = false;
  t.mock.method(globalThis, "fetch", async url => {
    if (url === "/dictionary.json") return Response.json(seed);
    return limited ? Response.json({error:"El servicio está temporalmente ocupado."},{status:503})
      : Response.json(page(0,0,0));
  });
  const states = [];
  const refresh = createDictionary(state=>states.push(state),new AbortController().signal);
  await refresh();
  limited = true;
  await refresh();
  assert.deepEqual(states.at(-1).snapshot,seed);
  assert.match(states.at(-1).status,/búsqueda local disponible/);
  assert.ok(states.at(-1).retry >= 2000);
});
