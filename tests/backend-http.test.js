"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { TestD1 } = require("./d1-fixture.js");

const origin = "http://localhost:8787";
const dictionary = "/api/dictionaries/kogui-es";
const routeMissing = "Ruta no encontrada.";
const signInRequired = "Inicia sesión para continuar.";
const tokens = { admin: "A".repeat(43), reader: "R".repeat(43), visitor: "V".repeat(43) };

async function fixture(t) {
  const { default: worker } = await import("../backend/.build/worker.js");
  const db = new TestD1();
  t.after(() => db.close());
  const assetRequests = [];
  const env = {
    DB: db,
    APP_ORIGIN: origin,
    GOOGLE_CLIENT_ID: "",
    ASSETS: {
      async fetch(request) {
        assetRequests.push(request);
        return new Response("asset", { headers: { "Cache-Control": "public, max-age=3600" } });
      },
    },
  };

  function request(path, { method = "GET", user, body, headers: suppliedHeaders } = {}) {
    const headers = new Headers(suppliedHeaders);
    if (user) headers.set("Cookie", `kogui_session=${tokens[user]}`);
    return new Request(origin + path, { method, body, headers, duplex: "half" });
  }

  return { db, env, assetRequests, request, call: (path, options) => worker.fetch(request(path, options), env), worker };
}

async function seedUsers(db) {
  const records = [];
  for (const [user, token] of Object.entries(tokens)) {
    records.push(db.prepare("INSERT INTO users(id,google_subject,display_name) VALUES (?,?,?)")
      .bind(user, `local-${user}`, user));
    records.push(db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)")
      .bind(createHash("sha256").update(token).digest("base64url"), user, Math.floor(Date.now() / 1000) + 3600));
  }
  records.push(db.prepare("INSERT INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es','admin'),('kogui-es','reader')"));
  records.push(db.prepare("UPDATE dictionaries SET admin_user_id='admin' WHERE id='kogui-es'"));
  await db.batch(records);
}

async function expectJson(result, status) {
  const response = await result;
  assert.equal(response.status, status);
  assert.equal(response.headers.get("Content-Type"), "application/json");
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  return response.json();
}

async function expectError(result, status, error) {
  assert.deepEqual(await expectJson(result, status), { error });
}

test("static asset requests keep their original request and cache headers", async t => {
  const { worker, env, request, assetRequests, call } = await fixture(t);
  for (const path of ["/", "/manifest.webmanifest", "/sw.js", "/dictionary.json", "/assets/app.js", "/api", "//api/unknown"]) {
    const incoming = request(path);
    const response = await worker.fetch(incoming, env);
    assert.equal(assetRequests.at(-1), incoming);
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=3600");
    assert.equal(await response.text(), "asset");
  }
  await expectError(call("/api/"), 404, routeMissing);
  await expectError(call("/api/unknown"), 404, routeMissing);
  assert.equal(assetRequests.length, 7);
});

test("dictionary metadata, entries and incremental changes preserve response formats", async t => {
  const { call, db } = await fixture(t);
  await db.batch([
    db.prepare("INSERT INTO entries(id,dictionary_id,word) VALUES ('test-entry','kogui-es','Ána')"),
    db.prepare("INSERT INTO translations(id,dictionary_id,entry_id,text,normalized) VALUES ('test-translation','kogui-es','test-entry','Madre','madre')"),
  ]);
  const metadata = { id: "kogui-es", name: "Diccionario Kogui/Español", sourceLanguage: "kogui", targetLanguage: "es", revision: 0 };
  for (const path of [dictionary, `${dictionary}/`, "/api//dictionaries//kogui-es///"]) {
    assert.deepEqual(await expectJson(call(path), 200), metadata);
  }
  assert.deepEqual(await expectJson(call(`${dictionary}/entries/test-entry`), 200), {
    id: "test-entry", word: "Ána", version: 1, translations: [{ id: "test-translation", text: "Madre" }],
  });
  await expectError(call(`${dictionary}/entries/missing`), 404, "Entrada no encontrada.");
  assert.deepEqual(await expectJson(call(`${dictionary}/changes?since=0&since=bad&until=0`), 200), {
    dictionaryId: "kogui-es", from: 0, revision: 0, head: 0, changes: [],
  });
  for (const query of ["since=bad&since=0", "since=-1", "since=9007199254740992", "until="]) {
    await expectError(call(`${dictionary}/changes?${query}`), 400, "Parámetro no válido.");
  }
  await expectError(call(`${dictionary}/changes?since=1`), 409, "Revisión no válida.");
  await expectError(call(`${dictionary}/changes?until=1`), 409, "Revisión no válida.");
});

test("API routing preserves raw path validation, Origin ordering and method handling", async t => {
  const { call, db } = await fixture(t);
  await seedUsers(db);
  for (const path of ["/api/dictionaries/%6bogui-es", `${dictionary}/entries/%74est-entry`, `${dictionary}/entries/@`,
    `${dictionary}/entries/${"a".repeat(101)}`, `${dictionary}/proposals/test/review/extra`,
    "/api/auth/login/", "/api/auth/%6cogin", "/api//auth/login"]) {
    await expectError(call(path), 404, routeMissing);
  }
  await expectError(call("/api/dictionaries/missing/proposals"), 404, "Diccionario no encontrado.");
  await expectError(call(`${dictionary}/unknown`), 401, signInRequired);
  await expectError(call(`${dictionary}/unknown`, { user: "reader" }), 404, routeMissing);
  await expectError(call(`${dictionary}/proposals/test/unknown`, { user: "visitor" }), 403, "Únete a este diccionario primero.");
  await expectError(call(`${dictionary}/entries/test-entry`, { method: "OPTIONS" }), 403, "Origen no permitido.");
  await expectError(call(`${dictionary}/entries/test-entry`, { method: "OPTIONS", headers: { Origin: origin } }), 401, signInRequired);
  await expectError(call("/api/auth/login", { method: "OPTIONS", headers: { Origin: origin } }), 404, routeMissing);
});

test("HEAD does not invoke OAuth or dictionary GET handlers", async t => {
  const { call, db, env } = await fixture(t);
  env.GOOGLE_CLIENT_ID = "local-client";
  env.GOOGLE_CLIENT_SECRET = "local-secret";
  for (const [path, status] of [["/api/auth/login", 404], ["/api/auth/callback", 404], [dictionary, 401]]) {
    const response = await call(path, { method: "HEAD" });
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.equal(response.headers.get("Location"), null);
    assert.equal(await response.text(), "");
  }
  const sideEffects = await db.prepare("SELECT (SELECT count(*) FROM oauth_flows) AS flows, (SELECT count(*) FROM rate_limits) AS limits").first();
  assert.deepEqual(sideEffects, { flows: 0, limits: 0 });
});

test("account, join, proposal counts and member listing preserve their JSON contracts", async t => {
  const { call, db } = await fixture(t);
  await seedUsers(db);
  const visitor = { id: "visitor", display_name: "visitor", email: null };
  const me = `${dictionary}/me`;
  const join = `${dictionary}/join`;
  const post = { method: "POST", headers: { Origin: origin } };
  assert.deepEqual(await expectJson(call(me), 200), { user: null, role: "anonymous", joined: false, loginConfigured: false });
  assert.deepEqual(await expectJson(call(me, { user: "visitor" }), 200), { user: visitor, role: "reader", joined: false, loginConfigured: false });
  await expectError(call(join, post), 401, signInRequired);
  assert.deepEqual(await expectJson(call(join, { ...post, user: "visitor" }), 200), { ok: true });
  assert.deepEqual(await expectJson(call(me, { user: "visitor" }), 200), { user: visitor, role: "reader", joined: true, loginConfigured: false });
  await expectError(call(`${dictionary}/proposals/count`, { user: "visitor" }), 403, "Se requiere permiso de edición.");
  assert.deepEqual(await expectJson(call(`${dictionary}/proposals/count`, { user: "admin" }), 200), { count: 0 });
  assert.deepEqual(await expectJson(call(`${dictionary}/proposals?mine=1`, { user: "reader" }), 200), { items: [], nextOffset: null });
  await expectError(call(`${dictionary}/members`, { user: "reader" }), 403, "Se requiere permiso de administración.");
  assert.deepEqual(await expectJson(call(`${dictionary}/members?offset=1`, { user: "admin" }), 200), {
    items: [{ id: "reader", display_name: "reader", email: null, role: "reader" }, { ...visitor, role: "reader" }], nextOffset: null,
  });
  await expectError(call(`${dictionary}/members?offset=1000001`, { user: "admin" }), 400, "Parámetro no válido.");
});

test("JSON writes reject invalid inputs and enforce the byte limit while streaming", async t => {
  const { call, db } = await fixture(t);
  await seedUsers(db);
  const post = (body, headers = {}) => call(`${dictionary}/proposals`, {
    method: "POST", user: "reader", body,
    headers: { Origin: origin, "Content-Type": "application/json", ...headers },
  });
  await expectError(post("{}", { "Content-Type": "text/plain" }), 415, "Se requiere JSON.");
  await expectError(post(undefined), 400, "Falta el contenido.");
  for (const body of ["{", "[]", "null", "1", '"texto"']) {
    await expectError(post(body), 400, "JSON no válido.");
  }
  await expectError(post("{}", { "Content-Length": "65537" }), 413, "Solicitud demasiado grande.");
  await expectError(post('{"operation":"unknown"}'), 400, "Tipo de cambio no válido.");
  await expectError(post(JSON.stringify({ operation: "create_entry", word: "a".repeat(201) })), 400, "Palabra no es válido.");
  await expectError(post(JSON.stringify({ operation: "create_entry", word: "Ána", translations: [" madre ", "ＭＡＤＲＥ"] })), 400,
    "Hay traducciones repetidas.");

  function stream(bytes) {
    const contents = Buffer.alloc(bytes, " ");
    const payload = '{"operation":"create_entry","word":"Ána"}';
    contents.write(payload);
    const split = Buffer.byteLength(payload.slice(0, payload.indexOf("Á"))) + 1;
    return new ReadableStream({
      start(controller) {
        controller.enqueue(contents.subarray(0, split));
        controller.enqueue(contents.subarray(split));
        controller.close();
      },
    });
  }

  await expectError(post(stream(65537), { "Content-Length": "65536" }), 413, "Solicitud demasiado grande.");
  await expectError(post(stream(65537)), 413, "Solicitud demasiado grande.");
  const created = await expectJson(post(stream(65536), { "Content-Type": "Application/JSON; charset=utf-8" }), 201);
  assert.match(created.id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(created, { id: created.id, status: "open", version: 1 });
  const path = `${dictionary}/proposals/${created.id}`;
  const proposal = await expectJson(call(path, { user: "reader" }), 200);
  assert.deepEqual(proposal.payload, { word: "Ána", translations: [] });
  await expectError(call(path, {
    method: "PATCH", user: "reader", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ operation: "create_entry", version: "1", word: "Ána" }),
  }), 400, "Versión no es válido.");
});

test("proposal and review rate limits count requests at their existing validation boundaries", async t => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { call, db } = await fixture(t);
  await seedUsers(db);
  const bucket = Math.floor(now / 3_600_000);
  const proposalKey = "proposal:reader:" + bucket;
  const reviewKey = "review:admin:" + bucket;
  await db.batch([
    db.prepare("INSERT INTO rate_limits(key,count,expires_at) VALUES (?,18,?)").bind(proposalKey, (bucket + 1) * 3600),
    db.prepare("INSERT INTO rate_limits(key,count,expires_at) VALUES (?,119,?)").bind(reviewKey, (bucket + 1) * 3600),
  ]);
  const post = (path, user, body) => call(path, {
    user, method: "POST", body, headers: { Origin: origin, "Content-Type": "application/json" },
  });
  const path = dictionary + "/proposals";
  const limited = "Demasiadas solicitudes. Inténtalo más tarde.";
  const proposal = await expectJson(post(path, "reader", '{"operation":"create_entry","word":"Ána"}'), 201);
  await expectError(post(path, "reader", "{"), 400, "JSON no válido.");
  await expectError(post(path, "reader", '{"operation":"create_entry","word":"Ána"}'), 429, limited);
  assert.equal((await db.prepare("SELECT count FROM rate_limits WHERE key=?").bind(proposalKey).first()).count, 20);

  const review = path + "/" + proposal.id + "/review";
  await expectError(post(review, "admin", '{"version":1,"decision":"invalid"}'), 400, "Decisión no válida.");
  assert.equal((await db.prepare("SELECT count FROM rate_limits WHERE key=?").bind(reviewKey).first()).count, 119);
  assert.deepEqual(await expectJson(post(review, "admin", '{"version":1,"decision":"deny"}'), 200), { status: "open" });
  await expectError(post(review, "admin", '{"version":1,"decision":"deny"}'), 429, limited);
  assert.equal((await db.prepare("SELECT count FROM rate_limits WHERE key=?").bind(reviewKey).first()).count, 120);
});
