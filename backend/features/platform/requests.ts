import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import type { D1Database, User } from "../../types.js";
import { adminAudit, DictionaryPairConflict, dictionaryConflict, ensureAvailablePair, ensureNoPendingPair, insertDictionary, insertLanguage } from "./administration.js";
import { language, page } from "./catalog.js";
import type { decisionInput, requestInput } from "./validation.js";

type RequestStatus = "pending" | "approved" | "rejected";
type RequestSummary = {
  id:string; primaryId:string|null; primaryName:string; primaryDescription:string|null;
  targetId:string|null; targetName:string; targetDescription:string|null; explanation:string;
  status:RequestStatus; reason:string|null; slug:string|null; createdAt:string; decidedAt:string|null;
};
type ManagedRequest = RequestSummary & { applicantId:string; applicantName:string; applicantEmail:string|null; whatsapp:string|null };
const requestSelect = `SELECT r.id,r.primary_language_id AS primaryId,coalesce(p.display_name,r.primary_name) AS primaryName,
  r.primary_description AS primaryDescription,r.target_language_id AS targetId,coalesce(t.display_name,r.target_name) AS targetName,
  r.target_description AS targetDescription,r.explanation,r.status,r.decision_reason AS reason,
  CASE WHEN d.status='active' THEN d.slug END AS slug,r.created_at AS createdAt,r.decided_at AS decidedAt`;
const requestTables = `FROM dictionary_requests r LEFT JOIN languages p ON p.id=r.primary_language_id
  LEFT JOIN languages t ON t.id=r.target_language_id LEFT JOIN dictionaries d ON d.id=r.dictionary_id`;

export async function submit(db: D1Database, user: User, input: ReturnType<typeof requestInput>) {
  if (!user.email) throw new HttpError(403,"Se requiere una cuenta de Google con correo verificado.");
  const {primary,target,explanation,whatsapp}=input;
  if (primary.id && target.id) await ensureAvailablePair(db,primary.id,target.id);
  const id = crypto.randomUUID();
  try {
    const row = await q(db, `INSERT INTO dictionary_requests(id,applicant_id,primary_language_id,primary_name,primary_name_key,primary_description,
      target_language_id,target_name,target_name_key,target_description,explanation,whatsapp)
      SELECT ?,id,?,?,?,?,?,?,?,?,?,? FROM users WHERE id=? AND email IS NOT NULL RETURNING id`,
      id,primary.id,primary.name,primary.nameKey,primary.description,target.id,target.name,target.nameKey,target.description,
      explanation,whatsapp,user.id).first<{id:string}>();
    if (!row) throw new HttpError(403,"Se requiere un correo verificado.");
    return row;
  } catch (error) {
    if (/FOREIGN KEY/.test(String(error))) throw new HttpError(400,"El idioma seleccionado no está registrado.");
    if (/registered_language_name/.test(String(error))) throw new HttpError(409,"Ya hay un idioma registrado con ese nombre. Selecciónalo del registro o distingue el idioma que propones.");
    if (/dictionary_pair_exists/.test(String(error)) && primary.id && target.id) await ensureAvailablePair(db,primary.id,target.id);
    if (/dictionary_pair_pending/.test(String(error))) throw new DictionaryPairConflict({kind:"pending"});
    if (/requests_pending_pair/.test(String(error))) {
      await ensureNoPendingPair(db,primary.id ? "id:"+primary.id : "name:"+primary.nameKey,
        target.id ? "id:"+target.id : "name:"+target.nameKey);
      throw new HttpError(409,"El estado del par cambió. Actualiza e inténtalo de nuevo.");
    }
    throw error;
  }
}
export async function mine(db: D1Database, user: User, offset: number) {
  const rows = await q(db, `${requestSelect} ${requestTables} WHERE r.applicant_id=?
    ORDER BY r.created_at DESC,r.id DESC LIMIT 51 OFFSET ?`, user.id,offset).all<RequestSummary>();
  return page(rows.results,offset);
}
export async function pending(db: D1Database, offset: number, status: RequestStatus) {
  const rows = await q(db, `${requestSelect},r.applicant_id AS applicantId,u.display_name AS applicantName,u.email AS applicantEmail,r.whatsapp
    ${requestTables} JOIN users u ON u.id=r.applicant_id WHERE r.status=?
    ORDER BY r.created_at,r.id LIMIT 51 OFFSET ?`, status,offset).all<ManagedRequest>();
  return page(rows.results,offset);
}
type Approval = Extract<ReturnType<typeof decisionInput>,{decision:"approve"}>;
async function resolveLanguage(db:D1Database, registered:string|null, chosen:Approval["primary"]) {
  if (registered) {
    if (chosen && (chosen.kind!=="registered" || chosen.id!==registered)) throw new HttpError(409,"El idioma ya registrado de la solicitud es fijo.");
    return {id:registered,create:null};
  }
  if (!chosen) throw new HttpError(400,"Resuelve cada idioma propuesto antes de aprobar.");
  if (chosen.kind === "registered") {
    await language(db,chosen.id);
    return {id:chosen.id,create:null};
  }
  return {id:chosen.id,create:chosen};
}

export async function decide(db:D1Database, actor: User, requestId:string, input:ReturnType<typeof decisionInput>) {
  const row = await q(db, `SELECT applicant_id AS applicantId,primary_language_id AS primaryId,target_language_id AS targetId,status
    FROM dictionary_requests WHERE id=?`, requestId).first<{applicantId:string;primaryId:string|null;targetId:string|null;status:RequestStatus}>();
  if (!row) throw new HttpError(404,"Solicitud no encontrada.");
  if (row.status!=="pending") throw new HttpError(409,"La solicitud ya fue revisada.");
  if (input.decision==="reject") {
    const result = await db.batch([
      q(db, `INSERT INTO platform_audit(id,actor_id,action,target_id,details)
        SELECT ?,(SELECT user_id FROM platform_admins WHERE user_id=?),'request.reject',id,'{}'
        FROM dictionary_requests WHERE id=? AND status='pending'`,crypto.randomUUID(),actor.id,requestId),
      q(db, `UPDATE dictionary_requests SET status='rejected',decided_by=?,decision_reason=?,decided_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
        WHERE id=? AND status='pending' AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id=?) RETURNING id`,
        actor.id,input.reason,requestId,actor.id),
    ]);
    if (!result[1].results.length) throw new HttpError(409,"La solicitud ya fue revisada.");
    return {status:"rejected" as const,slug:null};
  }
  const [primary,target] = await Promise.all([resolveLanguage(db,row.primaryId,input.primary),resolveLanguage(db,row.targetId,input.target)]);
  await ensureAvailablePair(db,primary.id,target.id);
  const id = crypto.randomUUID();
  const statements = [adminAudit(db,actor.id,"request.approve",requestId,{dictionaryId:id,primaryId:primary.id,targetId:target.id})];
  for (const side of [primary,target]) {
    if (side.create) statements.push(adminAudit(db,actor.id,"language.register",side.id,{requestId}),insertLanguage(db,side.create));
  }
  statements.push(
    insertDictionary(db,id,input.slug,primary.id,target.id,row.applicantId,requestId),
    q(db,`UPDATE dictionary_requests SET status='approved',dictionary_id=?,decided_by=?,decided_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
      WHERE id=? AND status='pending'`,id,actor.id,requestId),
  );
  try { await db.batch(statements); }
  catch (error) { await dictionaryConflict(error,db,primary.id,target.id); }
  return {status:"approved" as const,slug:input.slug};
}
