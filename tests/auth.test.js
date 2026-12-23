"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { TestD1 } = require("./d1-fixture.js");
globalThis.crypto ||= webcrypto;
let callbackKeys;
async function googleCallbackKeys() {
  if (!callbackKeys) {
    const { generateKeyPair, exportJWK } = await import("jose");
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...await exportJWK(publicKey), kid: "callback-test", alg: "RS256", use: "sig" };
    callbackKeys = { privateKey, jwk };
  }
  return callbackKeys;
}

async function authFixture(t, origin = "https://dictionary.example.test") {
  const { default: worker } = await import("../backend/.build/worker.js");
  const db = new TestD1();
  t.after(() => db.close());
  const env = {
    DB: db, APP_ORIGIN: origin, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "test-secret",
    ASSETS: { fetch: () => new Response("asset") },
  };
  const send = (path, options) => worker.fetch(new Request(new URL(path, origin), options), env);
  return { db, env, send };
}

test("Google ID tokens require the expected signature, issuer, audience and nonce", async () => {
  const { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } = await import("jose");
  const { verifyGoogleToken } = await import("../backend/.build/auth.js");
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...await exportJWK(publicKey), kid: "test", alg: "RS256", use: "sig" };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const token = await new SignJWT({ nonce: "nonce", name: "Ana", email: "ana@example.test", email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: "test" }).setIssuer("https://accounts.google.com")
    .setAudience("client").setSubject("subject").setIssuedAt().setExpirationTime("5m").sign(privateKey);
  assert.deepEqual(await verifyGoogleToken(token, "nonce", "client", keys),
    { subject: "subject", name: "Ana", email: "ana@example.test" });
  await assert.rejects(verifyGoogleToken(token, "wrong", "client", keys));
  await assert.rejects(verifyGoogleToken(token, "nonce", "other-client", keys));
  const other = await generateKeyPair("RS256");
  const badKeys = createLocalJWKSet({ keys: [{ ...await exportJWK(other.publicKey), kid: "test", alg: "RS256" }] });
  await assert.rejects(verifyGoogleToken(token, "nonce", "client", badKeys));

  const claims = {
    iss: "accounts.google.com", aud: "client", sub: "subject", nonce: "nonce",
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 300,
    email: "ana@example.test", email_verified: false,
  };
  const sign = values => new SignJWT(values).setProtectedHeader({ alg: "RS256", kid: "test" }).sign(privateKey);
  assert.deepEqual(await verifyGoogleToken(await sign(claims), "nonce", "client", keys),
    { subject: "subject", name: "Usuario", email: null });
  for (const claim of ["sub", "iat", "exp", "nonce"]) {
    const missing = { ...claims };
    delete missing[claim];
    await assert.rejects(verifyGoogleToken(await sign(missing), "nonce", "client", keys));
  }
  await assert.rejects(verifyGoogleToken(await sign({ ...claims, iss: "https://issuer.example.test" }), "nonce", "client", keys));
  await assert.rejects(verifyGoogleToken(await sign({ ...claims, exp: claims.iat - 60 }), "nonce", "client", keys));
  const otherAlgorithm = await new SignJWT(claims).setProtectedHeader({ alg: "HS256", kid: "test" })
    .sign(crypto.getRandomValues(new Uint8Array(32)));
  await assert.rejects(verifyGoogleToken(otherAlgorithm, "nonce", "client", keys), { code: "ERR_JOSE_ALG_NOT_ALLOWED" });
});
test("login creates a one-use PKCE flow and rejects mismatched state", async t => {
  const { db, env, send } = await authFixture(t, "http://localhost:8787");
  const login = await send("/api/auth/login");
  assert.equal(login.status, 303);
  const target = new URL(login.headers.get("Location"));
  assert.equal(target.origin, "https://accounts.google.com");
  assert.equal(target.searchParams.get("code_challenge_method"), "S256");
  assert.equal(target.searchParams.get("redirect_uri"), env.APP_ORIGIN + "/api/auth/callback");
  const cookie = login.headers.get("Set-Cookie");
  assert.match(cookie, /^kogui_flow=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=600$/);
  const callback = await send("/api/auth/callback?state=wrong&code=x", { headers: { Cookie: cookie.split(";")[0] } });
  assert.equal(callback.headers.get("Location"), env.APP_ORIGIN + "/?auth_error=1");
  assert.deepEqual(callback.headers.getSetCookie(), ["kogui_flow=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"]);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM oauth_flows").first()).n, 1);
});

test("OAuth callback rotates a compatible HTTPS session and consumes its flow once", async t => {
  const { db, env, send } = await authFixture(t);
  const { hash } = await import("../backend/.build/auth.js");
  const { SignJWT } = await import("jose");
  const { privateKey, jwk } = await googleCallbackKeys();
  const now = Math.floor(Date.now() / 1000);
  const oldToken = "A".repeat(43);
  const oldCookie = "__Host-kogui_session=" + oldToken;
  const expiredToken = "B".repeat(43);
  await db.batch([
    db.prepare("INSERT INTO users(id,google_subject,display_name) VALUES ('reader','subject','Original')"),
    db.prepare("INSERT INTO users(id,google_subject,display_name) VALUES ('admin','other-subject','Admin')"),
    db.prepare("INSERT INTO languages(id,code,display_name) VALUES ('en','en','Inglés')"),
    db.prepare(`INSERT INTO dictionaries(id,name,source_language,target_language,slug,primary_language_id,target_language_id,admin_user_id)
      VALUES ('other','Otro','kogui','en','kogui-en','kogui','en','admin')`),
    db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,'reader',?)").bind(await hash(oldToken), now + 600),
    db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,'reader',?)").bind(await hash(expiredToken), now - 1),
  ]);
  const mePath = "/api/dictionaries/other/me";
  const me = async Cookie => (await send(mePath, { headers: { Cookie } })).json();
  assert.equal((await me(oldCookie)).user.id, "reader");
  assert.equal((await me(oldCookie)).joined, false);
  assert.equal((await me("__Host-kogui_session=" + expiredToken)).user, null);

  const login = await send("/api/auth/login?dictionary=other");
  assert.equal(login.status, 303);
  assert.equal(login.headers.get("Cache-Control"), "no-store");
  assert.equal(login.headers.get("Referrer-Policy"), "no-referrer");
  const target = new URL(login.headers.get("Location"));
  const { state, nonce, code_challenge: challenge } = Object.fromEntries(target.searchParams);
  const flowCookie = login.headers.getSetCookie()[0];
  assert.equal(flowCookie, `__Host-kogui_flow=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600; Secure`);
  assert.equal(target.searchParams.get("scope"), "openid email profile");
  assert.equal(target.searchParams.get("code_challenge_method"), "S256");
  const flow = await db.prepare("SELECT * FROM oauth_flows WHERE state_hash=?").bind(await hash(state)).first();
  assert.equal(flow.nonce, nonce);
  assert.equal(flow.dictionary_id, "other");
  assert.equal(challenge, await hash(flow.verifier));

  const token = await new SignJWT({ nonce, name: "Ana", email: "ana@example.test", email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid }).setIssuer("https://accounts.google.com")
    .setAudience("client").setSubject("subject").setIssuedAt().setExpirationTime("5m").sign(privateKey);
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push(String(url));
    if (String(url) === "https://oauth2.googleapis.com/token") {
      assert.equal(options.method, "POST");
      assert.deepEqual(Object.fromEntries(options.body), {
        code: "test-code", client_id: "client", client_secret: "test-secret",
        redirect_uri: env.APP_ORIGIN + "/api/auth/callback", grant_type: "authorization_code",
        code_verifier: flow.verifier,
      });
      return Response.json({ id_token: token });
    }
    assert.equal(String(url), "https://www.googleapis.com/oauth2/v3/certs");
    return Response.json({ keys: [jwk] });
  });

  const callback = "/api/auth/callback?state=" + state + "&code=test-code";
  const headers = { Cookie: flowCookie.split(";")[0] + "; " + oldCookie };
  assert.equal((await send("https://other.example.test" + callback, { headers })).status, 400);
  const completed = await send(callback, { headers });
  assert.equal(completed.status, 303);
  assert.equal(completed.headers.get("Location"), env.APP_ORIGIN + "/");
  assert.equal(completed.headers.get("Cache-Control"), "no-store");
  assert.equal(completed.headers.get("Referrer-Policy"), "no-referrer");
  const cookies = completed.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0], "__Host-kogui_flow=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure");
  assert.match(cookies[1], /^__Host-kogui_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800; Secure$/);
  const newCookie = cookies[1].split(";")[0];
  assert.deepEqual(await me(newCookie), {
    user: { id: "reader", display_name: "Ana", email: "ana@example.test" }, role: "reader", joined: true, loginConfigured: true,
  });
  assert.equal((await me(oldCookie)).user, null);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM sessions").first()).n, 1);

  const reused = await send(callback, { headers });
  assert.equal(reused.headers.get("Location"), env.APP_ORIGIN + "/?auth_error=1");
  assert.deepEqual(reused.headers.getSetCookie(), [cookies[0]]);
  const expiredLogin = await send("/api/auth/login?dictionary=other");
  const expiredState = new URL(expiredLogin.headers.get("Location")).searchParams.get("state");
  await db.prepare("UPDATE oauth_flows SET expires_at=? WHERE state_hash=?").bind(now - 1, await hash(expiredState)).run();
  const expired = await send("/api/auth/callback?state=" + expiredState + "&code=test-code", {
    headers: { Cookie: expiredLogin.headers.getSetCookie()[0].split(";")[0] },
  });
  assert.equal(expired.headers.get("Location"), env.APP_ORIGIN + "/?auth_error=1");
  assert.deepEqual(requests, ["https://oauth2.googleapis.com/token", "https://www.googleapis.com/oauth2/v3/certs"]);

  const logout = { method: "POST", headers: { Cookie: newCookie } };
  assert.equal((await send("/api/auth/logout", logout)).status, 403);
  logout.headers.Origin = env.APP_ORIGIN;
  assert.equal((await send("https://other.example.test/api/auth/logout", logout)).status, 403);
  assert.equal((await me(newCookie)).user.id, "reader");
  const loggedOut = await send("/api/auth/logout", logout);
  assert.equal(loggedOut.status, 200);
  assert.deepEqual(await loggedOut.json(), { ok: true });
  assert.equal(loggedOut.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(loggedOut.headers.getSetCookie(), ["__Host-kogui_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure"]);
  assert.equal((await me(newCookie)).user, null);
});

test("login validates the request URL origin and uses a persistent per-IP rate bucket", async t => {
  const { db, send } = await authFixture(t);
  const { hash } = await import("../backend/.build/auth.js");
  const now = 1_800_000_030;
  t.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const path = "/api/auth/login";
  const bucket = Math.floor(now / 600);
  const ip = "192.0.2.1";
  const key = "login:" + await hash(ip) + ":" + bucket;
  const options = { headers: { "CF-Connecting-IP": ip } };
  await db.prepare("INSERT INTO rate_limits(key,count,expires_at) VALUES (?,29,?)").bind(key, (bucket + 1) * 600).run();

  assert.equal((await send("https://other.example.test" + path, options)).status, 400);
  assert.equal((await send(path, { ...options, method: "HEAD" })).status, 404);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM oauth_flows").first()).n, 0);
  assert.equal((await send(path, options)).status, 303);
  const limited = await send(path, options);
  assert.equal(limited.status, 429);
  assert.equal(await limited.text(), "Too many sign-in attempts.");
  assert.equal((await db.prepare("SELECT count FROM rate_limits WHERE key=?").bind(key).first()).count, 30);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM oauth_flows").first()).n, 1);
  assert.equal((await send(path, { headers: { "CF-Connecting-IP": "192.0.2.2" } })).status, 303);
});

test("platform OAuth returns to an allowed route without joining the legacy dictionary", async t => {
  const {db,env,send}=await authFixture(t);
  for(const destination of ["//other.example.test","https://other.example.test","/admin?next=//other.example.test","/\\evil.test","/api/auth/callback"]) {
    assert.equal((await send("/api/auth/login?returnTo="+encodeURIComponent(destination))).status,400);
  }
  assert.equal((await send("/api/auth/login?dictionary=kogui-es&returnTo=/admin")).status,400);
  const login=await send("/api/auth/login?returnTo="+encodeURIComponent("/#solicitar"));
  assert.equal(login.status,303);
  const target=new URL(login.headers.get("Location"));
  const state=target.searchParams.get("state");
  const nonce=target.searchParams.get("nonce");
  const {SignJWT}=await import("jose");
  const {privateKey,jwk}=await googleCallbackKeys();
  const token=await new SignJWT({nonce,name:"Persona",email:"person@example.test",email_verified:true})
    .setProtectedHeader({alg:"RS256",kid:jwk.kid}).setIssuer("https://accounts.google.com")
    .setAudience("client").setSubject("platform-google-user").setIssuedAt().setExpirationTime("5m").sign(privateKey);
  t.mock.method(globalThis,"fetch",async url=>String(url).includes("/token")
    ? Response.json({id_token:token}) : Response.json({keys:[jwk]}));
  const result=await send("/api/auth/callback?state="+state+"&code=platform-code",
    {headers:{Cookie:login.headers.getSetCookie()[0].split(";")[0]}});
  assert.equal(result.headers.get("Location"),env.APP_ORIGIN+"/#solicitar");
  const Cookie=result.headers.getSetCookie()[1].split(";")[0];
  assert.equal((await (await send("/api/platform/me",{headers:{Cookie}})).json()).user.email,"person@example.test");
  assert.equal((await db.prepare("SELECT count(*) AS n FROM dictionary_users").first()).n,0);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM platform_oauth_flows").first()).n,0);
});
