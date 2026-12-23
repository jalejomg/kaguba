import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { TypedResponse } from "hono";
import { safeReturnPath } from "./features/auth/navigation.js";
import type { Env, User } from "./types.js";

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const encoder = new TextEncoder();
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const FLOW_SECONDS = 600;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
export async function hash(value: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}
export function originOf(env: Env): string {
  const url = new URL(env.APP_ORIGIN);
  if (url.origin !== env.APP_ORIGIN || (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
    throw Error("APP_ORIGIN must be an HTTPS origin or localhost.");
  }
  return url.origin;
}
function cookieName(env: Env, kind: "session" | "flow"): string {
  return (originOf(env).startsWith("https:") ? "__Host-" : "") + "kogui_" + kind;
}
function cookieValue(request: Request, name: string): string | null {
  const part = (request.headers.get("Cookie") || "").split(";").map(v => v.trim())
    .find(v => v.startsWith(name + "="));
  const value = part?.slice(name.length + 1);
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
function cookie(env: Env, kind: "session" | "flow", value: string, seconds: number): string {
  return cookieName(env, kind) + "=" + value + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    seconds + (originOf(env).startsWith("https:") ? "; Secure" : "");
}
type RedirectResponse = Response & TypedResponse<undefined, 303, "redirect">;

export function redirect(location: string, cookies: string[] = []): RedirectResponse {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 303, headers }) as RedirectResponse;
}
export async function getUser(request: Request, env: Env): Promise<User | null> {
  const token = cookieValue(request, cookieName(env, "session"));
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.id,u.display_name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?"
  ).bind(await hash(token), Math.floor(Date.now() / 1000)).first<User>();
}
export async function rateLimit(env: Env, key: string, max: number, seconds: number): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / seconds);
  const row = await env.DB.prepare(
    "INSERT INTO rate_limits(key,count,expires_at) VALUES (?,1,?) " +
    "ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<? RETURNING count"
  ).bind(key + ":" + bucket, (bucket + 1) * seconds, max).first<{ count: number }>();
  return row !== null;
}
export async function verifyGoogleToken(
  token: string, nonce: string, clientId: string, keys: JWTVerifyGetKey = googleKeys
): Promise<{ subject: string; name: string; email: string | null }> {
  const { payload } = await jwtVerify(token, keys, {
    algorithms: ["RS256"], audience: clientId,
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    requiredClaims: ["sub", "exp", "iat", "nonce"],
  });
  if (!payload.sub || payload.nonce !== nonce || payload.sub.length > 255) throw Error("Invalid identity");
  const email = payload.email_verified === true && typeof payload.email === "string" ? payload.email.slice(0, 254) : null;
  const name = typeof payload.name === "string" ? payload.name.slice(0, 100) : "Usuario";
  return { subject: payload.sub, name, email };
}
function loginError<Status extends 429 | 503>(message: string, status: Status) {
  return new Response(message, { status }) as Response & TypedResponse<string, Status, "text">;
}

export async function startLogin(request: Request, env: Env, dictionaryId: string | null, returnPath: string | null = null) {
  const origin = originOf(env);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return loginError("Google sign-in is not configured.", 503);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  if (!await rateLimit(env, "login:" + await hash(ip), 30, 600)) return loginError("Too many sign-in attempts.", 429);
  const state = randomToken(), verifier = randomToken(), nonce = randomToken();
  const now = Math.floor(Date.now() / 1000);
  const stateHash = await hash(state);
  const insertFlow = returnPath === null
    ? env.DB.prepare("INSERT INTO oauth_flows(state_hash,verifier,nonce,dictionary_id,expires_at) VALUES (?,?,?,?,?)")
      .bind(stateHash,verifier,nonce,dictionaryId,now+FLOW_SECONDS)
    : env.DB.prepare("INSERT INTO platform_oauth_flows(state_hash,verifier,nonce,dictionary_id,return_path,expires_at) VALUES (?,?,?,?,?,?)")
      .bind(stateHash,verifier,nonce,dictionaryId,returnPath,now+FLOW_SECONDS);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM platform_oauth_flows WHERE expires_at<=?").bind(now),
    env.DB.prepare("DELETE FROM oauth_flows WHERE expires_at<=?").bind(now),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at<=?").bind(now),
    env.DB.prepare("DELETE FROM rate_limits WHERE expires_at<=?").bind(now),
    insertFlow,
  ]);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: origin + "/api/auth/callback",
    response_type: "code", scope: "openid email profile", state, nonce,
    code_challenge: await hash(verifier), code_challenge_method: "S256",
  }).toString();
  return redirect(url.toString(), [cookie(env, "flow", state, FLOW_SECONDS)]);
}
export async function finishLogin(request: Request, env: Env, query = new URL(request.url).searchParams): Promise<RedirectResponse> {
  const origin = originOf(env);
  const state = query.get("state");
  const code = query.get("code");
  const clear = cookie(env, "flow", "", 0);
  const fail = () => redirect(origin + "/?auth_error=1", [clear]);
  if (!state || state !== cookieValue(request, cookieName(env, "flow")) || !code ||
      !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return fail();
  const now = Math.floor(Date.now() / 1000);
  type Flow = { verifier:string; nonce:string; dictionary_id:string|null; return_path:string };
  const stateHash = await hash(state);
  const flow = await env.DB.prepare(
    "DELETE FROM platform_oauth_flows WHERE state_hash=? AND expires_at>? RETURNING verifier,nonce,dictionary_id,return_path"
  ).bind(stateHash,now).first<Flow>() ?? await env.DB.prepare(
    "DELETE FROM oauth_flows WHERE state_hash=? AND expires_at>? RETURNING verifier,nonce,dictionary_id,'/' AS return_path"
  ).bind(stateHash,now).first<Flow>();
  if (!flow) return fail();
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: origin + "/api/auth/callback", grant_type: "authorization_code", code_verifier: flow.verifier,
      }),
    });
    if (!response.ok) return fail();
    const tokens = await response.json() as { id_token?: string };
    if (!tokens.id_token) return fail();
    const identity = await verifyGoogleToken(tokens.id_token, flow.nonce, env.GOOGLE_CLIENT_ID);
    await env.DB.prepare(
      "INSERT INTO users(id,google_subject,display_name,email) VALUES (?,?,?,?) " +
      "ON CONFLICT(google_subject) DO UPDATE SET display_name=excluded.display_name,email=excluded.email"
    ).bind(crypto.randomUUID(), identity.subject, identity.name, identity.email).run();
    const user = await env.DB.prepare("SELECT id FROM users WHERE google_subject=?")
      .bind(identity.subject).first<{ id: string }>();
    if (!user) return fail();
    const token = randomToken();
    const previous = cookieValue(request, cookieName(env, "session"));
    const statements = [
      env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)")
        .bind(await hash(token), user.id, now + SESSION_SECONDS),
    ];
    if (flow.dictionary_id) statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO dictionary_users(dictionary_id,user_id) SELECT id,? FROM dictionaries WHERE id=? AND status='active'"
    ).bind(user.id,flow.dictionary_id));
    const destination = safeReturnPath(flow.return_path);
    if (previous) statements.push(env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await hash(previous)));
    await env.DB.batch(statements);
    return redirect(origin + destination, [clear, cookie(env, "session", token, SESSION_SECONDS)]);
  } catch {
    return fail();
  }
}
export async function logout(request: Request, env: Env) {
  const token = cookieValue(request, cookieName(env, "session"));
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await hash(token)).run();
  return Response.json({ ok: true }, {
    headers: { "Set-Cookie": cookie(env, "session", "", 0), "Cache-Control": "no-store" },
  }) as Response & TypedResponse<{ ok: true }, 200, "json">;
}
