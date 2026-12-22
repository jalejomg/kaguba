"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const { TestD1 } = require("./d1-fixture.js");
globalThis.crypto ||= webcrypto;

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
});
test("login creates a one-use PKCE flow and rejects mismatched state", async t => {
  const { default: worker } = await import("../backend/.build/worker.js");
  const db = new TestD1(); t.after(() => db.close());
  const env = { DB: db, APP_ORIGIN: "http://localhost:8787", GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret",
    ASSETS: { fetch: () => new Response("asset") } };
  const login = await worker.fetch(new Request(env.APP_ORIGIN + "/api/auth/login"), env);
  assert.equal(login.status, 303);
  const target = new URL(login.headers.get("Location"));
  assert.equal(target.origin, "https://accounts.google.com");
  assert.equal(target.searchParams.get("code_challenge_method"), "S256");
  assert.equal(target.searchParams.get("redirect_uri"), env.APP_ORIGIN + "/api/auth/callback");
  const cookie = login.headers.get("Set-Cookie");
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  const callback = await worker.fetch(new Request(env.APP_ORIGIN + "/api/auth/callback?state=wrong&code=x",
    { headers: { Cookie: cookie.split(";")[0] } }), env);
  assert.match(callback.headers.get("Location"), /auth_error=1/);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM oauth_flows").first()).n, 1);
});
