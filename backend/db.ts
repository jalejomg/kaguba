import type { D1Database, D1Statement, Entry, Operation, Role, User } from "./types.js";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const q = (db: D1Database, sql: string, ...values: (string | number | null)[]): D1Statement =>
  db.prepare(sql).bind(...values);
export const validId = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s);
export function text(value: unknown, max: number, label: string, optional = false): string {
  if (optional && (value === null || value === undefined || value === "")) return "";
  if (typeof value !== "string") throw new HttpError(400, label + " no es válido.");
  const result = value.trim();
  if ((!result && !optional) || result.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(result))
    throw new HttpError(400, label + " no es válido.");
  return result;
}
export const normalize = (s: string): string => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function integer(value: unknown, label: string, min = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < min) throw new HttpError(400, label + " no es válido.");
  return value as number;
}
export async function dictionary(db: D1Database, id: string) {
  const row = await q(db, "SELECT id,name,source_language,target_language,admin_user_id,revision FROM dictionaries WHERE id=?", id)
    .first<{ id: string; name: string; source_language: string; target_language: string; admin_user_id: string | null; revision: number }>();
  if (!row) throw new HttpError(404, "Diccionario no encontrado.");
  return row;
}
export async function roleFor(db: D1Database, id: string, user: User | null): Promise<Role> {
  if (!user) return "anonymous";
  const d = await dictionary(db, id);
  if (d.admin_user_id === user.id) return "admin";
  const editor = await q(db, "SELECT 1 AS ok FROM dictionary_editors WHERE dictionary_id=? AND user_id=?", id, user.id).first();
  return editor ? "editor" : "reader";
}
export async function requireMember(db: D1Database, id: string, user: User | null): Promise<User> {
  if (!user) throw new HttpError(401, "Inicia sesión para continuar.");
  if (!await q(db, "SELECT 1 AS ok FROM dictionary_users WHERE dictionary_id=? AND user_id=?", id, user.id).first())
    throw new HttpError(403, "Únete a este diccionario primero.");
  return user;
}
export async function requireEditor(db: D1Database, id: string, user: User | null): Promise<User> {
  const member = await requireMember(db, id, user);
  if (!["editor", "admin"].includes(await roleFor(db, id, member))) throw new HttpError(403, "Se requiere permiso de edición.");
  return member;
}
export async function requireAdmin(db: D1Database, id: string, user: User | null): Promise<User> {
  const member = await requireMember(db, id, user);
  if (await roleFor(db, id, member) !== "admin") throw new HttpError(403, "Se requiere permiso de administración.");
  return member;
}
export async function readEntry(db: D1Database, dictionaryId: string, id: string): Promise<Entry> {
  if (!validId(id)) throw new HttpError(400, "Entrada no válida.");
  const row = await q(db,
    "SELECT e.id,e.word,e.version,(SELECT json_group_array(json_object('id',t.id,'text',t.text)) " +
    "FROM (SELECT id,text FROM translations WHERE dictionary_id=e.dictionary_id AND entry_id=e.id ORDER BY id) t) AS translations " +
    "FROM entries e WHERE e.dictionary_id=? AND e.id=?", dictionaryId, id)
    .first<{ id: string; word: string; version: number; translations: string }>();
  if (!row) throw new HttpError(404, "Entrada no encontrada.");
  return { ...row, translations: JSON.parse(row.translations) };
}
export interface PreparedChange {
  operation: Operation; entryId: string | null; baseVersion: number | null;
  payloadJson: string; baseJson: string | null;
}
export async function prepareChange(db: D1Database, dictionaryId: string, body: Record<string, unknown>): Promise<PreparedChange> {
  const operation = body.operation as Operation;
  if (!["create_entry", "update_word", "add_translation", "update_translation"].includes(operation))
    throw new HttpError(400, "Tipo de cambio no válido.");
  const makeTranslation = (value: unknown) => {
    const t = text(value, 4000, "Traducción");
    return { id: crypto.randomUUID(), text: t, normalized: normalize(t) };
  };
  if (operation === "create_entry") {
    const word = text(body.word, 200, "Palabra");
    const raw = body.translations ?? [];
    if (!Array.isArray(raw) || raw.length > 20) throw new HttpError(400, "Máximo 20 traducciones.");
    const translations = raw.map(makeTranslation);
    if (new Set(translations.map(t => t.normalized)).size !== translations.length)
      throw new HttpError(400, "Hay traducciones repetidas.");
    return { operation, entryId: null, baseVersion: null, payloadJson: JSON.stringify({ word, translations }), baseJson: null };
  }
  if (!validId(body.entryId)) throw new HttpError(400, "Entrada no válida.");
  const baseVersion = integer(body.baseVersion, "Versión", 1);
  const base = await readEntry(db, dictionaryId, body.entryId);
  if (base.version !== baseVersion) throw new HttpError(409, "La entrada cambió. Actualiza y vuelve a intentarlo.");
  let payload: Record<string, unknown>;
  if (operation === "update_word") payload = { word: text(body.word, 200, "Palabra") };
  else if (operation === "add_translation") {
    const translation = makeTranslation(body.text);
    if (base.translations.some(t => normalize(t.text) === translation.normalized)) throw new HttpError(409, "La traducción ya existe.");
    payload = { translation };
  } else {
    if (!validId(body.translationId) || !base.translations.some(t => t.id === body.translationId))
      throw new HttpError(404, "Traducción no encontrada.");
    const t = text(body.text, 4000, "Traducción");
    if (base.translations.some(x => x.id !== body.translationId && normalize(x.text) === normalize(t)))
      throw new HttpError(409, "La traducción ya existe.");
    payload = { translationId: body.translationId, text: t, normalized: normalize(t) };
  }
  return { operation, entryId: body.entryId, baseVersion, payloadJson: JSON.stringify(payload), baseJson: JSON.stringify(base) };
}
export function directStatement(db: D1Database, dictionaryId: string, userId: string, change: PreparedChange): D1Statement {
  return q(db, "INSERT INTO applied_changes(id,dictionary_id,actor_id,operation,entry_id,base_version,payload_json) VALUES (?,?,?,?,?,?,?)",
    crypto.randomUUID(), dictionaryId, userId, change.operation, change.entryId || crypto.randomUUID(), change.baseVersion, change.payloadJson);
}
export function proposalVersionStatement(db: D1Database, dictionaryId: string, proposalId: string, version: number, c: PreparedChange) {
  return q(db, "INSERT INTO proposal_versions(dictionary_id,proposal_id,version,operation,entry_id,base_version,payload_json,base_json) VALUES (?,?,?,?,?,?,?,?)",
    dictionaryId, proposalId, version, c.operation, c.entryId, c.baseVersion, c.payloadJson, c.baseJson);
}
export async function reviewProposal(db: D1Database, dictionaryId: string, proposalId: string, reviewerId: string,
  version: number, decision: "approve" | "deny", reason: string, suggestion: string) {
  const results = await db.batch([
    q(db, "INSERT INTO reviews(dictionary_id,proposal_id,proposal_version,reviewer_id,decision,reason,suggested_change) " +
      "VALUES (?,?,?,?,?,?,?) ON CONFLICT(dictionary_id,proposal_id,proposal_version,reviewer_id) DO UPDATE SET " +
      "decision=excluded.decision,reason=excluded.reason,suggested_change=excluded.suggested_change,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
      dictionaryId, proposalId, version, reviewerId, decision, reason || null, suggestion || null),
    q(db, "INSERT INTO applied_changes(id,dictionary_id,actor_id,proposal_id,proposal_version,operation,entry_id,base_version,payload_json) " +
      "SELECT ?,p.dictionary_id,?,p.id,p.version,v.operation,CASE WHEN v.operation='create_entry' THEN ? ELSE v.entry_id END,v.base_version,v.payload_json " +
      "FROM proposals p JOIN proposal_versions v ON v.dictionary_id=p.dictionary_id AND v.proposal_id=p.id AND v.version=p.version " +
      "JOIN dictionaries d ON d.id=p.dictionary_id WHERE p.dictionary_id=? AND p.id=? AND p.version=? AND p.status='open' AND ?='approve' " +
      "AND (d.admin_user_id=? OR (SELECT count(*) FROM reviews r JOIN dictionary_editors e " +
      "ON e.dictionary_id=r.dictionary_id AND e.user_id=r.reviewer_id WHERE r.dictionary_id=p.dictionary_id " +
      "AND r.proposal_id=p.id AND r.proposal_version=p.version AND r.decision='approve' AND r.reviewer_id<>p.author_id)>=2)",
      crypto.randomUUID(), reviewerId, crypto.randomUUID(), dictionaryId, proposalId, version, decision, reviewerId),
  ]);
  void results;
  return q(db, "SELECT status FROM proposals WHERE dictionary_id=? AND id=?", dictionaryId, proposalId).first<{ status: string }>();
}
