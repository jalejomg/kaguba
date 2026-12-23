import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import { type D1Database } from "../../types.js";

export type DictionaryStatus = "active" | "suspended";
export interface Language {
  id: string;
  name: string;
  code: string | null;
  description: string | null;
}
export interface CatalogDictionary {
  id: string;
  slug: string;
  name: string;
  primaryId: string;
  primaryName: string;
  targetId: string;
  targetName: string;
}
export interface ManagedDictionary extends CatalogDictionary { status: DictionaryStatus; adminId: string | null; adminName: string | null }
export const pairNameSql = "'Diccionario '||p.display_name||'/'||t.display_name";
const catalogSelect = `SELECT d.id,d.slug,${pairNameSql} AS name,
  p.id AS primaryId,p.display_name AS primaryName,t.id AS targetId,t.display_name AS targetName`;
const catalogTables = `FROM dictionaries d JOIN languages p ON p.id=d.primary_language_id JOIN languages t ON t.id=d.target_language_id`;
const pageSize = 50;
export function page<T>(rows: T[], offset: number) {
  return { items: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset+pageSize : null };
}

export async function catalog(db: D1Database, offset: number, query: string) {
  const terms = query.toLowerCase().split(/[\s/–-]+/).filter(Boolean).slice(0,4);
  const filter = terms.map(()=>"AND (instr(coalesce(p.search_key,p.name_key,''),?)>0 OR instr(coalesce(t.search_key,t.name_key,''),?)>0 OR p.code=? OR t.code=?)").join(" ");
  const rows = await q(db, `${catalogSelect} ${catalogTables} WHERE d.status='active' ${filter}
    ORDER BY d.slug LIMIT 51 OFFSET ?`, ...terms.flatMap(term=>[term,term,term,term]),offset).all<CatalogDictionary>();
  return page(rows.results, offset);
}
export async function dictionaryBySlug(db: D1Database, slug: string) {
  const record = await q(db, `${catalogSelect},d.status ${catalogTables} WHERE d.slug=?`, slug)
    .first<CatalogDictionary & { status: DictionaryStatus }>();
  if (!record) throw new HttpError(404, "Diccionario no encontrado.");
  if (record.status === "suspended") throw new HttpError(410, "Este diccionario no está disponible temporalmente.");
  const { status: _, ...summary } = record;
  return summary;
}
export async function managedDictionaries(db: D1Database, offset: number) {
  const rows = await q(db, `${catalogSelect},d.status,d.admin_user_id AS adminId,u.display_name AS adminName
    ${catalogTables} LEFT JOIN users u ON u.id=d.admin_user_id ORDER BY d.slug LIMIT 51 OFFSET ?`, offset)
    .all<ManagedDictionary>();
  return page(rows.results, offset);
}
export async function languages(db: D1Database, offset: number) {
  const rows = await q(db, `SELECT id,display_name AS name,code,description FROM languages ORDER BY name_key,id LIMIT 51 OFFSET ?`, offset)
    .all<Language>();
  return page(rows.results, offset);
}
export async function language(db: D1Database, id: string) {
  const result = await q(db, "SELECT id,display_name AS name,code,description FROM languages WHERE id=?", id).first<Language>();
  if (!result) throw new HttpError(400, "El idioma seleccionado no está registrado.");
  return result;
}
export async function verifiedAccount(db: D1Database, email: string) {
  const { results } = await q(db, "SELECT id FROM users WHERE email IS NOT NULL AND lower(email)=? LIMIT 2", email).all<{id: string}>();
  if (results.length !== 1) throw new HttpError(400, "El correo debe identificar a una sola cuenta verificada en Kaugian.");
  return results[0].id;
}
