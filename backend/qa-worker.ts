// Local-only QA entry point. The production Wrangler configuration never imports this file.
import worker from "./worker.js";
import { hash } from "./auth.js";
import type { Env } from "./types.js";

type QaEnv = Env & { QA_LOCAL?: string };
const accounts = [
  ["qa-reader", "Lector de prueba"],
  ["qa-editor-a", "Editor A"],
  ["qa-editor-b", "Editor B"],
  ["qa-admin", "Administrador de prueba"],
  ["qa-platform", "Administración de plataforma en QA"],
] as const;

async function seedAccounts(env: QaEnv) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS qa_seed_state (id TEXT PRIMARY KEY)").run();
  const statements = [];
  for (const [id, name] of accounts) {
    statements.push(env.DB.prepare("INSERT OR IGNORE INTO users(id,google_subject,display_name,email) VALUES (?,?,?,?)")
      .bind(id, "local-" + id, name, id + "@example.test"));
    statements.push(env.DB.prepare("INSERT OR IGNORE INTO dictionary_users(dictionary_id,user_id) VALUES ('kogui-es',?)").bind(id));
  }
  statements.push(env.DB.prepare("UPDATE dictionaries SET admin_user_id='qa-admin' WHERE id='kogui-es' AND admin_user_id IS NULL AND NOT EXISTS (SELECT 1 FROM qa_seed_state WHERE id='accounts')"));
  for (const id of ["qa-editor-a", "qa-editor-b"]) {
    statements.push(env.DB.prepare("INSERT OR IGNORE INTO dictionary_editors(dictionary_id,user_id) SELECT 'kogui-es',? WHERE NOT EXISTS (SELECT 1 FROM qa_seed_state WHERE id='accounts')").bind(id));
  }
  statements.push(env.DB.prepare("INSERT OR IGNORE INTO platform_admins(singleton,user_id) VALUES (1,'qa-platform')"));
  statements.push(env.DB.prepare("INSERT OR IGNORE INTO qa_seed_state(id) VALUES ('accounts')"));
  await env.DB.batch(statements);
}
export default {
  async fetch(request: Request, env: QaEnv): Promise<Response> {
    const url = new URL(request.url);
    if (env.QA_LOCAL !== "true" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
        url.origin !== env.APP_ORIGIN) return new Response("Local QA only", { status: 403 });
    if (url.pathname === "/qa" && request.method === "GET") {
      await seedAccounts(env);
      const forms = accounts.map(([id, name]) =>
        '<form method="post" action="/qa/session"><input type="hidden" name="account" value="' + id +
        '"><button class="suggestion-button" type="submit">' + name + "</button></form>").join("");
      return new Response('<!doctype html><html lang="es"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Pruebas locales</title>' +
        '<link rel="stylesheet" href="/styles.css"></head><body><main class="page-content">' +
        '<h1>Pruebas locales</h1><p>Selecciona una cuenta de prueba. Los datos se guardan solo en el entorno local de QA.</p>' +
        '<div class="field-list">' + forms +
        '<form method="post" action="/qa/session"><input type="hidden" name="account" value="anonymous">' +
        '<button class="suggestion-button" type="submit">Visitante sin sesión</button></form>' +
        '<a href="/kogui-es">Volver al diccionario</a></div></main></body></html>',
        { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    if (url.pathname === "/qa/session" && request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return new Response("Forbidden", { status: 403 });
      const account = (await request.formData()).get("account");
      if (account === "anonymous") {
        return new Response(null, { status: 303, headers: {
          Location: "/kogui-es", "Set-Cookie": "kogui_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0", "Cache-Control": "no-store",
        } });
      }
      if (typeof account !== "string" || !accounts.some(([id]) => id === account)) return new Response("Invalid account", { status: 400 });
      await seedAccounts(env);
      const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)")
        .bind(await hash(token), account, Math.floor(Date.now() / 1000) + 28800).run();
      return new Response(null, { status: 303, headers: {
        Location: "/kogui-es", "Set-Cookie": "kogui_session=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800",
        "Cache-Control": "no-store",
      } });
    }
    if (url.pathname.startsWith("/qa/")) return new Response("Not found", { status: 404 });
    return worker.fetch(request, env);
  },
};
