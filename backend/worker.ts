import { finishLogin, getUser, logout, originOf, rateLimit, startLogin } from "./auth.js";
import {
  dictionary, directStatement, HttpError, integer, prepareChange, proposalVersionStatement, q,
  readEntry, requireAdmin, requireEditor, requireMember, reviewProposal, roleFor, text, validId,
} from "./db.js";
import type { Env, User } from "./types.js";

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json"))
    throw new HttpError(415, "Se requiere JSON.");
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > 65536) throw new HttpError(413, "Solicitud demasiado grande.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Falta el contenido.");
  const decoder = new TextDecoder();
  let size = 0, raw = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 65536) { await reader.cancel(); throw new HttpError(413, "Solicitud demasiado grande."); }
    raw += decoder.decode(value, { stream: true });
  }
  raw += decoder.decode();
  try {
    const result: unknown = JSON.parse(raw);
    if (!result || typeof result !== "object" || Array.isArray(result)) throw Error();
    return result as Record<string, unknown>;
  } catch { throw new HttpError(400, "JSON no válido."); }
}
function queryInt(value: string | null, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new HttpError(400, "Parámetro no válido.");
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n > max) throw new HttpError(400, "Parámetro no válido.");
  return n;
}
async function throttle(env: Env, user: User, action: string, max: number, seconds: number) {
  if (!await rateLimit(env, action + ":" + user.id, max, seconds))
    throw new HttpError(429, "Demasiadas solicitudes. Inténtalo más tarde.");
}
type ProposalRow = {
  id: string; author_id: string; author_name: string; version: number; status: string; created_at: string;
  resolved_at: string | null; closure_reason: string | null; operation: string; entry_id: string | null;
  base_version: number | null; payload_json: string; base_json: string | null; reviews_json: string;
  approvals: number;
};
const proposalSelect =
  "SELECT p.id,p.author_id,u.display_name AS author_name,p.version,p.status,p.created_at,p.resolved_at,p.closure_reason," +
  "v.operation,v.entry_id,v.base_version,v.payload_json,v.base_json," +
  "(SELECT json_group_array(json_object('reviewerId',r.reviewer_id,'name',ru.display_name,'decision',r.decision," +
  "'reason',r.reason,'suggestion',r.suggested_change)) FROM reviews r JOIN users ru ON ru.id=r.reviewer_id " +
  "WHERE r.dictionary_id=p.dictionary_id AND r.proposal_id=p.id AND r.proposal_version=p.version) AS reviews_json," +
  "(SELECT count(*) FROM reviews r JOIN dictionary_editors e ON e.dictionary_id=r.dictionary_id AND e.user_id=r.reviewer_id " +
  "WHERE r.dictionary_id=p.dictionary_id AND r.proposal_id=p.id AND r.proposal_version=p.version " +
  "AND r.decision='approve' AND r.reviewer_id<>p.author_id) AS approvals " +
  "FROM proposals p JOIN users u ON u.id=p.author_id JOIN proposal_versions v " +
  "ON v.dictionary_id=p.dictionary_id AND v.proposal_id=p.id AND v.version=p.version ";
function formatProposal(row: ProposalRow) {
  const { payload_json, base_json, reviews_json, ...rest } = row;
  return { ...rest, payload: JSON.parse(payload_json), base: base_json ? JSON.parse(base_json) : null, reviews: JSON.parse(reviews_json) };
}
async function proposals(env: Env, id: string, user: User, url: URL, proposalId?: string) {
  const role = await roleFor(env.DB, id, user);
  const mine = url.searchParams.get("mine") === "1";
  if (!mine && role !== "editor" && role !== "admin" && !proposalId)
    throw new HttpError(403, "Se requiere permiso de revisión.");
  const offset = queryInt(url.searchParams.get("offset"), 0, 1000000);
  let where = "WHERE p.dictionary_id=?";
  const args: (string | number | null)[] = [id];
  if (proposalId) {
    where += " AND p.id=?"; args.push(proposalId);
    if (role !== "editor" && role !== "admin") { where += " AND p.author_id=?"; args.push(user.id); }
  } else if (mine) { where += " AND p.author_id=?"; args.push(user.id); }
  else where += " AND p.status='open'";
  const rows = (await q(env.DB, proposalSelect + where + " ORDER BY p.created_at DESC,p.id DESC LIMIT 51 OFFSET ?",
    ...args, offset).all<ProposalRow>()).results;
  if (proposalId) {
    if (!rows.length) throw new HttpError(404, "Propuesta no encontrada.");
    return json(formatProposal(rows[0]));
  }
  return json({ items: rows.slice(0, 50).map(formatProposal), nextOffset: rows.length > 50 ? offset + 50 : null });
}
async function changes(env: Env, id: string, url: URL) {
  const d = await dictionary(env.DB, id);
  const from = queryInt(url.searchParams.get("since"), 0);
  const head = queryInt(url.searchParams.get("until"), d.revision);
  if (from > head || head > d.revision) throw new HttpError(409, "Revisión no válida.");
  const rows = (await q(env.DB,
    "SELECT revision,entry_json FROM applied_changes WHERE dictionary_id=? AND revision>? AND revision<=? ORDER BY revision LIMIT 200",
    id, from, head).all<{ revision: number; entry_json: string }>()).results;
  const revision = rows.length ? rows[rows.length - 1].revision : from;
  return json({ dictionaryId: id, from, revision, head,
    changes: rows.map(r => ({ revision: r.revision, entry: JSON.parse(r.entry_json) })) });
}
async function members(env: Env, id: string, user: User, url: URL) {
  await requireAdmin(env.DB, id, user);
  const offset = queryInt(url.searchParams.get("offset"), 0, 1000000);
  const rows = (await q(env.DB,
    "SELECT u.id,u.display_name,u.email,CASE WHEN d.admin_user_id=u.id THEN 'admin' WHEN e.user_id IS NOT NULL THEN 'editor' ELSE 'reader' END AS role " +
    "FROM dictionary_users m JOIN users u ON u.id=m.user_id JOIN dictionaries d ON d.id=m.dictionary_id " +
    "LEFT JOIN dictionary_editors e ON e.dictionary_id=m.dictionary_id AND e.user_id=m.user_id " +
    "WHERE m.dictionary_id=? ORDER BY u.display_name,u.id LIMIT 101 OFFSET ?", id, offset).all()).results;
  return json({ items: rows.slice(0, 100), nextOffset: rows.length > 100 ? offset + 100 : null });
}
async function setRole(env: Env, id: string, actor: User, target: string, role: unknown) {
  await requireAdmin(env.DB, id, actor);
  if (role !== "reader" && role !== "editor") throw new HttpError(400, "Rol no válido.");
  const d = await dictionary(env.DB, id);
  if (target === d.admin_user_id) throw new HttpError(400, "No se puede cambiar el administrador.");
  if (!await q(env.DB, "SELECT 1 FROM dictionary_users WHERE dictionary_id=? AND user_id=?", id, target).first())
    throw new HttpError(404, "Usuario no encontrado.");
  const guard = "EXISTS(SELECT 1 FROM dictionaries WHERE id=? AND admin_user_id=?)";
  const action = role === "editor" ? "grant" : "revoke";
  await env.DB.batch([
    q(env.DB, "INSERT INTO membership_audit(id,dictionary_id,actor_id,user_id,action) SELECT ?,?,?,?,? WHERE " + guard +
      " AND " + (role === "editor" ? "NOT " : "") + "EXISTS(SELECT 1 FROM dictionary_editors WHERE dictionary_id=? AND user_id=?)",
      crypto.randomUUID(), id, actor.id, target, action, id, actor.id, id, target),
    role === "editor"
      ? q(env.DB, "INSERT OR IGNORE INTO dictionary_editors(dictionary_id,user_id) SELECT ?,? WHERE " + guard, id, target, id, actor.id)
      : q(env.DB, "DELETE FROM dictionary_editors WHERE dictionary_id=? AND user_id=? AND " + guard, id, target, id, actor.id),
  ]);
  return json({ ok: true });
}
async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
  const method = request.method;
  if (!["GET", "HEAD"].includes(method)) {
    if (url.origin !== originOf(env) || request.headers.get("Origin") !== originOf(env))
      throw new HttpError(403, "Origen no permitido.");
  }
  if (path === "/api/auth/login" && method === "GET") {
    if (url.origin !== originOf(env)) throw new HttpError(400, "Origen no configurado.");
    const id = url.searchParams.get("dictionary") || "kogui-es";
    if (!validId(id)) throw new HttpError(400, "Diccionario no válido.");
    await dictionary(env.DB, id);
    return startLogin(request, env, id);
  }
  if (path === "/api/auth/callback" && method === "GET") {
    if (url.origin !== originOf(env)) throw new HttpError(400, "Origen no permitido.");
    return finishLogin(request, env);
  }
  if (path === "/api/auth/logout" && method === "POST") return logout(request, env);
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "api" || parts[1] !== "dictionaries" || !validId(parts[2]))
    throw new HttpError(404, "Ruta no encontrada.");
  const id = parts[2], resource = parts[3], item = parts[4], action = parts[5];
  if (parts.length > 6 || (item && !validId(item))) throw new HttpError(404, "Ruta no encontrada.");
  const d = await dictionary(env.DB, id);
  if (!resource && method === "GET") return json({
    id: d.id, name: d.name, sourceLanguage: d.source_language, targetLanguage: d.target_language, revision: d.revision,
  });
  if (resource === "changes" && !item && method === "GET") return changes(env, id, url);
  if (resource === "entries" && item && !action && method === "GET") return json(await readEntry(env.DB, id, item));
  const user = await getUser(request, env);
  if (resource === "me" && !item && method === "GET") {
    const joined = user ? !!await q(env.DB, "SELECT 1 FROM dictionary_users WHERE dictionary_id=? AND user_id=?", id, user.id).first() : false;
    return json({ user, role: await roleFor(env.DB, id, user), joined, loginConfigured: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
  }
  if (resource === "join" && !item && method === "POST") {
    if (!user) throw new HttpError(401, "Inicia sesión para continuar.");
    await q(env.DB, "INSERT OR IGNORE INTO dictionary_users(dictionary_id,user_id) VALUES (?,?)", id, user.id).run();
    return json({ ok: true });
  }
  if (!user) throw new HttpError(401, "Inicia sesión para continuar.");
  if (resource === "members") {
    if (!item && method === "GET") return members(env, id, user, url);
    if (item && !action && method === "PATCH") {
      const body = await bodyOf(request);
      return setRole(env, id, user, item, body.role);
    }
  }
  if (resource === "proposals") {
    await requireMember(env.DB, id, user);
    if (item === "count" && !action && method === "GET") {
      await requireEditor(env.DB, id, user);
      const row = await q(env.DB, "SELECT count(*) AS count FROM proposals WHERE dictionary_id=? AND status='open' AND author_id<>?",
        id, user.id).first<{ count: number }>();
      return json(row);
    }
    if (method === "GET" && !action) return proposals(env, id, user, url, item);
    if (!item && method === "POST") {
      await throttle(env, user, "proposal", 20, 3600);
      const c = await prepareChange(env.DB, id, await bodyOf(request));
      const proposalId = crypto.randomUUID();
      await env.DB.batch([
        q(env.DB, "INSERT INTO proposals(id,dictionary_id,author_id) VALUES (?,?,?)", proposalId, id, user.id),
        proposalVersionStatement(env.DB, id, proposalId, 1, c),
      ]);
      return json({ id: proposalId, status: "open", version: 1 }, 201);
    }
    if (item && !action && method === "PATCH") {
      const body = await bodyOf(request);
      const version = integer(body.version, "Versión", 1);
      const c = await prepareChange(env.DB, id, body);
      const result = await env.DB.batch([
        q(env.DB, "INSERT INTO proposal_versions(dictionary_id,proposal_id,version,operation,entry_id,base_version,payload_json,base_json) " +
          "SELECT dictionary_id,id,version+1,?,?,?,?,? FROM proposals WHERE dictionary_id=? AND id=? AND author_id=? AND status='open' AND version=?",
          c.operation, c.entryId, c.baseVersion, c.payloadJson, c.baseJson, id, item, user.id, version),
        q(env.DB, "UPDATE proposals SET version=version+1 WHERE dictionary_id=? AND id=? AND author_id=? AND status='open' AND version=? RETURNING version",
          id, item, user.id, version),
      ]);
      if (!result[1].results.length) throw new HttpError(409, "La propuesta cambió o no puedes editarla.");
      return json({ id: item, version: version + 1, status: "open" });
    }
    if (item && action === "review" && method === "POST") {
      await requireEditor(env.DB, id, user);
      const body = await bodyOf(request);
      if (body.decision !== "approve" && body.decision !== "deny") throw new HttpError(400, "Decisión no válida.");
      const version = integer(body.version, "Versión", 1);
      const reason = text(body.reason, 4000, "Motivo", true);
      const suggestion = text(body.suggestion, 4000, "Sugerencia", true);
      await throttle(env, user, "review", 120, 3600);
      const result = await reviewProposal(env.DB, id, item, user.id, version, body.decision, reason, suggestion);
      return json(result);
    }
    if (item && action === "close" && method === "POST") {
      await requireAdmin(env.DB, id, user);
      const body = await bodyOf(request);
      const version = integer(body.version, "Versión", 1);
      const reason = text(body.reason, 4000, "Motivo", true);
      const row = await q(env.DB, "UPDATE proposals SET status='closed',closed_by=?,closure_reason=?," +
        "resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE dictionary_id=? AND id=? AND version=? AND status='open' " +
        "AND EXISTS(SELECT 1 FROM dictionaries WHERE id=? AND admin_user_id=?) RETURNING id",
        user.id, reason || null, id, item, version, id, user.id).first();
      if (!row) throw new HttpError(409, "La propuesta ya no está disponible.");
      return json({ status: "closed" });
    }
  }
  if (resource === "edits" && !item && method === "POST") {
    await requireEditor(env.DB, id, user);
    const c = await prepareChange(env.DB, id, await bodyOf(request));
    await directStatement(env.DB, id, user.id, c).run();
    return json({ ok: true }, 201);
  }
  throw new HttpError(404, "Ruta no encontrada.");
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try { return await handle(request, env); }
    catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      const message = String(error);
      if (/entry_conflict|translation_conflict|UNIQUE constraint|approval_not_satisfied/.test(message))
        return json({ error: "La entrada cambió o la traducción ya existe. Revisa la propuesta antes de continuar." }, 409);
      if (/review_forbidden_or_stale|change_forbidden/.test(message))
        return json({ error: "La operación ya no está disponible o no tienes permiso." }, 409);
      console.error("Error interno del diccionario");
      return json({ error: "No se pudo completar la solicitud." }, 500);
    }
  },
};
