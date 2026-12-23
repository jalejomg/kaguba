import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import { queryInt, validId } from "../../shared/validation.js";
import type { D1Database, Entry } from "../../types.js";

export async function dictionary(db: D1Database, id: string) {
  const row = await q(db, "SELECT id,name,source_language,target_language,admin_user_id,revision,status,slug FROM dictionaries WHERE id=?", id)
    .first<{ id: string; name: string; source_language: string; target_language: string; admin_user_id: string | null; revision: number; slug: string; status: "active" | "suspended" }>();
  if (!row) throw new HttpError(404, "Diccionario no encontrado.");
  if (row.status === "suspended") throw new HttpError(410, "Este diccionario no está disponible temporalmente.");
  return row;
}
export async function readEntry(db: D1Database, dictionaryId: string, id: string): Promise<Entry> {
  if (!validId(id)) throw new HttpError(400, "Entrada no válida.");
  const row = await q(db,
    "SELECT e.id,coalesce(w.form,e.word) AS word,e.version,(SELECT json_group_array(json_object('id',t.id,'text',t.text)) " +
    "FROM (SELECT id,text FROM translations WHERE dictionary_id=e.dictionary_id AND entry_id=e.id ORDER BY id) t) AS translations " +
    "FROM entries e LEFT JOIN words w ON w.id=e.word_id WHERE e.dictionary_id=? AND e.id=?", dictionaryId, id)
    .first<{ id: string; word: string; version: number; translations: string }>();
  if (!row) throw new HttpError(404, "Entrada no encontrada.");
  return { ...row, translations: JSON.parse(row.translations) as Entry["translations"] };
}
export const CHANGE_PAGE_SQL = `WITH candidates AS (
      SELECT revision,entry_json FROM applied_changes
      WHERE dictionary_id=? AND revision>? AND revision<=? ORDER BY revision LIMIT 200
    ), measured AS (
      SELECT revision,entry_json,sum(length(CAST(entry_json AS BLOB))) OVER (ORDER BY revision) AS bytes
      FROM candidates
    )
    SELECT revision,entry_json FROM measured WHERE bytes<=262144 OR revision=? ORDER BY revision`;

export async function changes(db: D1Database, d: Awaited<ReturnType<typeof dictionary>>, query: URLSearchParams) {
  const from = queryInt(query.get("since"), 0);
  const head = queryInt(query.get("until"), d.revision);
  if (from > head || head > d.revision) throw new HttpError(409, "Revisión no válida.");
  // Keep the hot no-change path to the dictionary status/revision lookup.
  const rows = from === head ? [] : (await q(db,
    CHANGE_PAGE_SQL,
    d.id, from, head, from + 1).all<{ revision: number; entry_json: string }>()).results;
  const revision = rows.length ? rows[rows.length - 1].revision : from;
  return { dictionaryId: d.id, from, revision, head,
    changes: rows.map(r => ({ revision: r.revision, entry: JSON.parse(r.entry_json) as Entry })) };
}
