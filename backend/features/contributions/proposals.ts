import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import { queryInt } from "../../shared/validation.js";
import type { D1Database, Entry, Operation, Translation, User } from "../../types.js";
import { roleFor } from "../members/access.js";
import type { PreparedChange } from "./changes.js";

type ProposalStatus = "open" | "applied" | "closed";
type ProposalReview = {
  reviewerId: string; name: string; decision: "approve" | "deny";
  reason: string | null; suggestion: string | null;
};

type ProposalRow = {
  id: string; author_id: string; author_name: string; version: number; status: ProposalStatus; created_at: string;
  resolved_at: string | null; closure_reason: string | null; operation: Operation; entry_id: string | null;
  base_version: number | null; payload_json: string; base_json: string | null; reviews_json: string;
  approvals: number;
};
type ProposalSummary = Omit<ProposalRow, "operation" | "entry_id" | "base_version" | "payload_json" | "base_json" | "reviews_json"> & {
  reviews: ProposalReview[];
};
type ProposalReference = { entry_id: string; base_version: number; base: Entry };
type StoredTranslation = Translation & { normalized?: string };
type Proposal = ProposalSummary & (
  | { operation: "create_entry"; entry_id: null; base_version: null; base: null;
      payload: { word: string; translations: StoredTranslation[] } }
  | (ProposalReference & { operation: "update_word"; payload: { word: string } })
  | (ProposalReference & { operation: "add_translation"; payload: { translation: StoredTranslation } })
  | (ProposalReference & { operation: "update_translation"; payload: { translationId: string; text: string; normalized?: string } })
);
type ProposalPage = { items: Proposal[]; nextOffset: number | null };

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
function formatProposal(row: ProposalRow): Proposal {
  const { payload_json, base_json, reviews_json, ...rest } = row;
  // Proposal writes persist a payload and reference for the same operation.
  // Keep the serialized fields intact, including translation normalization.
  return {
    ...rest,
    payload: JSON.parse(payload_json) as Record<string, unknown>,
    base: base_json ? JSON.parse(base_json) as Entry : null,
    reviews: JSON.parse(reviews_json) as ProposalReview[],
  } as Proposal;
}
export function proposals(db: D1Database, id: string, user: User, query: URLSearchParams): Promise<ProposalPage>;
export function proposals(db: D1Database, id: string, user: User, query: URLSearchParams, proposalId: string): Promise<Proposal>;
export async function proposals(db: D1Database, id: string, user: User, query: URLSearchParams, proposalId?: string) {
  const role = await roleFor(db, id, user);
  const mine = query.get("mine") === "1";
  if (!mine && role !== "editor" && role !== "admin" && !proposalId)
    throw new HttpError(403, "Se requiere permiso de revisión.");
  const offset = queryInt(query.get("offset"), 0, 1000000);
  let where = "WHERE p.dictionary_id=?";
  const args: (string | number | null)[] = [id];
  if (proposalId) {
    where += " AND p.id=?"; args.push(proposalId);
    if (role !== "editor" && role !== "admin") { where += " AND p.author_id=?"; args.push(user.id); }
  } else if (mine) { where += " AND p.author_id=?"; args.push(user.id); }
  else where += " AND p.status='open'";
  const rows = (await q(db, proposalSelect + where + " ORDER BY p.created_at DESC,p.id DESC LIMIT 51 OFFSET ?",
    ...args, offset).all<ProposalRow>()).results;
  if (proposalId) {
    if (!rows.length) throw new HttpError(404, "Propuesta no encontrada.");
    return formatProposal(rows[0]);
  }
  return { items: rows.slice(0, 50).map(formatProposal), nextOffset: rows.length > 50 ? offset + 50 : null };
}

export async function countOpenProposals(db: D1Database, id: string, userId: string) {
  return q(db, "SELECT count(*) AS count FROM proposals WHERE dictionary_id=? AND status='open' AND author_id<>?",
    id, userId).first<{ count: number }>();
}

function proposalVersionStatement(db: D1Database, dictionaryId: string, proposalId: string, version: number, c: PreparedChange) {
  return q(db, "INSERT INTO proposal_versions(dictionary_id,proposal_id,version,operation,entry_id,base_version,payload_json,base_json) VALUES (?,?,?,?,?,?,?,?)",
    dictionaryId, proposalId, version, c.operation, c.entryId, c.baseVersion, c.payloadJson, c.baseJson);
}

export async function createProposal(db: D1Database, id: string, userId: string, change: PreparedChange) {
  const proposalId = crypto.randomUUID();
  await db.batch([
    q(db, "INSERT INTO proposals(id,dictionary_id,author_id) VALUES (?,?,?)", proposalId, id, userId),
    proposalVersionStatement(db, id, proposalId, 1, change),
  ]);
  return { id: proposalId, status: "open" as const, version: 1 };
}

export async function updateProposal(db: D1Database, id: string, item: string, userId: string, version: number, change: PreparedChange) {
  const result = await db.batch([
    q(db, "INSERT INTO proposal_versions(dictionary_id,proposal_id,version,operation,entry_id,base_version,payload_json,base_json) " +
      "SELECT dictionary_id,id,version+1,?,?,?,?,? FROM proposals WHERE dictionary_id=? AND id=? AND author_id=? AND status='open' AND version=?",
      change.operation, change.entryId, change.baseVersion, change.payloadJson, change.baseJson, id, item, userId, version),
    q(db, "UPDATE proposals SET version=version+1 WHERE dictionary_id=? AND id=? AND author_id=? AND status='open' AND version=? RETURNING version",
      id, item, userId, version),
  ]);
  if (!result[1].results.length) throw new HttpError(409, "La propuesta cambió o no puedes editarla.");
  return { id: item, version: version + 1, status: "open" as const };
}

export async function closeProposal(db: D1Database, id: string, item: string, userId: string, version: number, reason: string) {
  const row = await q(db, "UPDATE proposals SET status='closed',closed_by=?,closure_reason=?," +
    "resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE dictionary_id=? AND id=? AND version=? AND status='open' " +
    "AND EXISTS(SELECT 1 FROM dictionaries WHERE id=? AND status='active' AND (admin_user_id=? OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=?))) RETURNING id",
    userId, reason || null, id, item, version, id, userId,userId).first();
  if (!row) throw new HttpError(409, "La propuesta ya no está disponible.");
  return { status: "closed" as const };
}

export async function reviewProposal(db: D1Database, dictionaryId: string, proposalId: string, reviewerId: string,
  version: number, decision: "approve" | "deny", reason: string, suggestion: string) {
  await db.batch([
    q(db, "INSERT INTO reviews(dictionary_id,proposal_id,proposal_version,reviewer_id,decision,reason,suggested_change) " +
      "VALUES (?,?,?,?,?,?,?) ON CONFLICT(dictionary_id,proposal_id,proposal_version,reviewer_id) DO UPDATE SET " +
      "decision=excluded.decision,reason=excluded.reason,suggested_change=excluded.suggested_change,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')",
      dictionaryId, proposalId, version, reviewerId, decision, reason || null, suggestion || null),
    q(db, "INSERT INTO applied_changes(id,dictionary_id,actor_id,proposal_id,proposal_version,operation,entry_id,base_version,payload_json) " +
      "SELECT ?,p.dictionary_id,?,p.id,p.version,v.operation,CASE WHEN v.operation='create_entry' THEN ? ELSE v.entry_id END,v.base_version,v.payload_json " +
      "FROM proposals p JOIN proposal_versions v ON v.dictionary_id=p.dictionary_id AND v.proposal_id=p.id AND v.version=p.version " +
      "JOIN dictionaries d ON d.id=p.dictionary_id WHERE p.dictionary_id=? AND p.id=? AND p.version=? AND p.status='open' AND ?='approve' " +
      "AND (d.admin_user_id=? OR EXISTS (SELECT 1 FROM platform_admins WHERE user_id=?) OR (SELECT count(*) FROM reviews r JOIN dictionary_editors e " +
      "ON e.dictionary_id=r.dictionary_id AND e.user_id=r.reviewer_id WHERE r.dictionary_id=p.dictionary_id " +
      "AND r.proposal_id=p.id AND r.proposal_version=p.version AND r.decision='approve' AND r.reviewer_id<>p.author_id)>=2)",
      crypto.randomUUID(), reviewerId, crypto.randomUUID(), dictionaryId, proposalId, version, decision, reviewerId,reviewerId),
  ]);
  return q(db, "SELECT status FROM proposals WHERE dictionary_id=? AND id=?", dictionaryId, proposalId).first<{ status: ProposalStatus }>();
}
