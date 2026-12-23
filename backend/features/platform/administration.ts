import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import type { D1Database, User } from "../../types.js";
import { language, page, verifiedAccount, type DictionaryStatus } from "./catalog.js";
import type { directInput, languageFields, newLanguage } from "./validation.js";

export async function isSuperAdmin(db: D1Database, id: string) {
  return !!await q(db, "SELECT 1 FROM platform_admins WHERE user_id=?", id).first();
}
export function adminAudit(db: D1Database, actor: string, action: string, target: string, details: object) {
  // A missing privilege makes actor_id NULL and fails the entire D1 batch.
  return q(db, `INSERT INTO platform_audit(id,actor_id,action,target_id,details)
    VALUES (?,(SELECT user_id FROM platform_admins WHERE user_id=?),?,?,?)`,
    crypto.randomUUID(), actor, action, target, JSON.stringify(details));
}
export async function auditLog(db: D1Database, offset: number) {
  const { results } = await q(db, `SELECT id,actor_id AS actorId,action,target_id AS targetId,details,created_at AS createdAt
    FROM platform_audit ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET ?`, offset)
    .all<{id:string; actorId:string; action:string; targetId:string; details:string; createdAt:string}>();
  return page(results, offset);
}
export function insertLanguage(db: D1Database, input: ReturnType<typeof newLanguage>) {
  return q(db, "INSERT INTO languages(id,display_name,name_key,search_key,code,description) VALUES (?,?,?,?,?,?)",
    input.id, input.name, input.nameKey,input.searchKey,input.code, input.description);
}
function languageConflict(error: unknown): never {
  if (/UNIQUE constraint failed: languages/.test(String(error)))
    throw new HttpError(409, "Ya existe un idioma con ese identificador, nombre o código. Revisa el registro.");
  throw error;
}
export async function registerLanguage(db: D1Database, actor: User, input: ReturnType<typeof newLanguage>) {
  try {
    await db.batch([adminAudit(db, actor.id, "language.register", input.id, {}), insertLanguage(db,input)]);
  } catch (error) { languageConflict(error); }
  return { id: input.id };
}
export async function updateLanguage(db: D1Database, actor: User, id: string, input: ReturnType<typeof languageFields>) {
  await language(db,id);
  try {
    await db.batch([
      adminAudit(db, actor.id, "language.update", id, {}),
      q(db, "UPDATE languages SET display_name=?,name_key=?,search_key=?,code=?,description=? WHERE id=?",
        input.name,input.nameKey,input.searchKey,input.code,input.description,id),
    ]);
  } catch (error) { languageConflict(error); }
  return { id };
}

type PairConflict = { kind: "existing"; slug: string } | { kind: "suspended" | "pending" };
export class DictionaryPairConflict extends HttpError {
  constructor(readonly conflict: PairConflict) {
    super(409, conflict.kind === "pending" ? "Ya hay una solicitud en revisión para este par."
      : conflict.kind === "suspended" ? "Este par de idiomas no está disponible temporalmente."
      : "Ya existe un diccionario para este par de idiomas.");
  }
}
export async function ensureAvailablePair(db: D1Database, primary: string, target: string) {
  if (primary === target) throw new HttpError(400, "Selecciona dos idiomas distintos.");
  const existing = await q(db, `SELECT slug,status FROM dictionaries
    WHERE min(primary_language_id,target_language_id)=min(?,?) AND max(primary_language_id,target_language_id)=max(?,?)`,
    primary,target,primary,target).first<{slug:string; status:DictionaryStatus}>();
  if (existing) throw new DictionaryPairConflict(existing.status === "active" ? { kind:"existing",slug:existing.slug } : { kind:"suspended" });
}
export async function ensureNoPendingPair(db: D1Database, primaryKey: string, targetKey: string) {
  const row = await q(db, `SELECT 1 FROM dictionary_requests WHERE status='pending'
    AND min(primary_key,target_key)=min(?,?) AND max(primary_key,target_key)=max(?,?)`,
    primaryKey,targetKey,primaryKey,targetKey).first();
  if (row) throw new DictionaryPairConflict({kind:"pending"});
}

export function insertDictionary(db: D1Database, id: string, slug: string, primary: string, target: string, admin: string, request: string | null) {
  return q(db, `INSERT INTO dictionaries(id,slug,name,source_language,target_language,primary_language_id,target_language_id,admin_user_id,creation_request_id)
    VALUES (?,?,(SELECT 'Diccionario '||p.display_name||'/'||t.display_name
      FROM languages p CROSS JOIN languages t WHERE p.id=? AND t.id=?),?,?,?,?,
      (SELECT id FROM users WHERE id=? AND email IS NOT NULL),?)`,
    id,slug,primary,target,primary,target,primary,target,admin,request);
}
export async function dictionaryConflict(error: unknown, db: D1Database, primary: string, target: string): Promise<never> {
  if (/dictionary_pair_pending/.test(String(error))) throw new DictionaryPairConflict({kind:"pending"});
  if (/dictionary_request_stale|platform_audit.target_id/.test(String(error))) throw new HttpError(409, "La solicitud ya fue revisada.");
  if (/UNIQUE constraint|dictionary_pair_exists/.test(String(error))) {
    await ensureAvailablePair(db,primary,target);
    if (/UNIQUE constraint failed: languages/.test(String(error))) languageConflict(error);
    throw new HttpError(409, "Ya existe un diccionario con esa ruta.");
  }
  if (/invalid_dictionary_identity/.test(String(error))) throw new HttpError(409, "La cuenta o el par de idiomas ya no está disponible.");
  throw error;
}

export async function directCreate(db: D1Database, actor: User, input: ReturnType<typeof directInput>) {
  const {slug,primaryId,targetId,adminEmail}=input;
  await ensureAvailablePair(db,primaryId,targetId);
  const [adminId] = await Promise.all([verifiedAccount(db,adminEmail), language(db,primaryId), language(db,targetId)]);
  const id = crypto.randomUUID();
  try {
    await db.batch([
      adminAudit(db,actor.id,"dictionary.create",id,{primaryId,targetId,adminId}),
      insertDictionary(db,id,slug,primaryId,targetId,adminId,null),
    ]);
  } catch (error) { await dictionaryConflict(error,db,primaryId,targetId); }
  return {id,slug};
}

async function administrationState(db: D1Database, id: string) {
  const row = await q(db,"SELECT admin_user_id AS adminId,status FROM dictionaries WHERE id=?",id)
    .first<{adminId:string|null;status:DictionaryStatus}>();
  if (!row) throw new HttpError(404,"Diccionario no encontrado.");
  return row;
}
export async function transfer(db: D1Database, actor: User, id: string, email: string) {
  const [{adminId: previous}, next] = await Promise.all([administrationState(db,id),verifiedAccount(db,email)]);
  if (previous === next) return {ok:true as const};
  try {
    await db.batch([
      adminAudit(db,actor.id,"dictionary.transfer",id,{from:previous,to:next}),
      q(db, "INSERT OR IGNORE INTO dictionary_users(dictionary_id,user_id) VALUES (?,?)",id,next),
      // A changed incumbent or a no-longer-verified new administrator makes the guarded update fail atomically.
      q(db, `UPDATE dictionaries SET admin_user_id=CASE WHEN admin_user_id IS ? THEN
        (SELECT id FROM users WHERE id=? AND email IS NOT NULL) ELSE NULL END WHERE id=?`, previous,next,id),
      q(db, "DELETE FROM dictionary_editors WHERE dictionary_id=? AND user_id IN (?,?)",id,previous,next),
    ]);
  } catch (error) {
    if (/dictionary_admin_requires_membership/.test(String(error))) throw new HttpError(409,"La administración cambió. Actualiza e inténtalo de nuevo.");
    throw error;
  }
  return {ok:true as const};
}
export async function setLifecycle(db: D1Database, actor: User, id: string, status: DictionaryStatus) {
  await administrationState(db,id);
  await db.batch([
    q(db, `INSERT INTO platform_audit(id,actor_id,action,target_id,details)
      SELECT ?,(SELECT user_id FROM platform_admins WHERE user_id=?),?,id,json_object('from',status,'to',?)
      FROM dictionaries WHERE id=? AND status<>?`,
      crypto.randomUUID(),actor.id,status==="active"?"dictionary.restore":"dictionary.suspend",status,id,status),
    q(db, `UPDATE dictionaries SET status=? WHERE id=? AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id=?)`,
      status,id,actor.id),
  ]);
  return {ok:true as const};
}
