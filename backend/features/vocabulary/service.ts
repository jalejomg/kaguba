import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import type { D1Database } from "../../types.js";
import { pairNameSql } from "../platform/catalog.js";

const pageSize = 30;
const batchSize = 50;

export type ImportSelection =
  | { id: string; sourceId: string; mode: "all" }
  | { id: string; sourceId: string; mode: "selected"; words: number[] };

type JobRow = {
  id: string; sourceId: string; sourceName: string; sourceRevision: number;
  cursor: number; imported: number; skipped: number; complete: number;
  startedBy: string; selected: string | null; maxWordId: number;
};

const sourceLanguages = `JOIN languages p ON p.id=s.primary_language_id JOIN languages t ON t.id=s.target_language_id`;
const jobFields = `j.id,j.source_id AS sourceId,${pairNameSql} AS sourceName,j.source_revision AS sourceRevision,
  j.cursor,j.imported,j.skipped,j.complete,j.started_by AS startedBy,j.selected_json AS selected,j.max_word_id AS maxWordId
  FROM vocabulary_imports j JOIN dictionaries s ON s.id=j.source_id ${sourceLanguages}`;

function jobProgress(row: JobRow) {
  const { id, sourceId, sourceName, sourceRevision, cursor, imported, skipped, complete } = row;
  return { id, sourceId, sourceName, sourceRevision, cursor, imported, skipped, complete: complete === 1 };
}

async function findJob(db: D1Database, destination: string, id: string) {
  return q(db, `SELECT ${jobFields} WHERE j.dictionary_id=? AND j.id=?`, destination, id).first<JobRow>();
}

export async function sources(db: D1Database, destination: string, after: string) {
  const { results } = await q(db, `SELECT s.id,${pairNameSql} AS name FROM dictionaries d JOIN dictionaries s
    ON s.primary_language_id=d.primary_language_id ${sourceLanguages} WHERE d.id=? AND s.id<>d.id
    AND s.status='active' AND s.id>? ORDER BY s.id LIMIT ?`, destination, after, pageSize + 1)
    .all<{ id: string; name: string }>();
  const items = results.slice(0, pageSize);
  return { items, next: results.length > pageSize ? items[pageSize - 1].id : null };
}

async function availableSource(db: D1Database, destination: string, source: string) {
  const row = await q(db, `SELECT s.status,
    EXISTS(SELECT 1 FROM entries WHERE dictionary_id=s.id AND word_id IS NULL) AS incomplete
    FROM dictionaries d JOIN dictionaries s ON s.primary_language_id=d.primary_language_id
    WHERE d.id=? AND s.id=? AND s.id<>d.id`, destination, source).first<{ status: string; incomplete: number }>();
  if (!row) throw new HttpError(404, "Diccionario de origen no encontrado.");
  if (row.status !== "active") throw new HttpError(410, "El diccionario de origen no está disponible.");
  if (row.incomplete) throw new HttpError(409, "El vocabulario de origen aún se está preparando.");
}

function prefixEnd(prefix: string): string | null {
  const characters = Array.from(prefix);
  while (characters.length) {
    const last = characters.pop()!.codePointAt(0)!;
    if (last < 0x10ffff) return characters.join("") + String.fromCodePoint(last === 0xd7ff ? 0xe000 : last + 1);
  }
  return null;
}

export async function browse(db: D1Database, destination: string, source: string, term: string, after: string | null) {
  await availableSource(db, destination, source);
  const end = prefixEnd(term);
  const bounds = [
    ...(term ? [{ sql: "AND e.word>=?", value: term }] : []),
    ...(end ? [{ sql: "AND e.word<?", value: end }] : []),
    ...(after !== null ? [{ sql: "AND e.word>?", value: after }] : []),
  ];
  const { results } = await q(db, `SELECT e.word,min(e.word_id) AS id
    FROM entries e JOIN dictionaries s ON s.id=e.dictionary_id AND s.status='active'
    WHERE e.dictionary_id=? AND e.word_id IS NOT NULL ${bounds.map(bound => bound.sql).join(" ")}
    GROUP BY e.word ORDER BY e.word LIMIT ?`, source, ...bounds.map(bound => bound.value), pageSize + 1)
    .all<{ id: number; word: string }>();
  const items = results.slice(0, pageSize);
  return { items, next: results.length > pageSize ? items[pageSize - 1].word : null };
}

export async function openImports(db: D1Database, destination: string, after: string) {
  const [open, recent] = await Promise.all([
    q(db, `SELECT ${jobFields}
      WHERE j.dictionary_id=? AND j.complete=0 AND j.finished_at IS NULL AND j.id>? ORDER BY j.id LIMIT ?`,
      destination, after, pageSize + 1).all<JobRow>(),
    after ? undefined : q(db, `SELECT ${jobFields}
      WHERE j.dictionary_id=? AND j.complete=1 ORDER BY j.finished_at DESC,j.id DESC LIMIT 10`, destination).all<JobRow>(),
  ]);
  const { results } = open;
  const items = results.slice(0, pageSize).map(jobProgress);
  return { items, next: results.length > pageSize ? items[pageSize - 1].id : null, recent: recent?.results.map(jobProgress) ?? [] };
}

export async function startImport(db: D1Database, destination: string, actor: string, selection: ImportSelection) {
  const { id, sourceId } = selection;
  const selected = selection.mode === "all" ? null : JSON.stringify(selection.words);
  const existing = (row: JobRow) => {
    if (row.startedBy !== actor || row.sourceId !== sourceId || row.selected !== selected)
      throw new HttpError(409, "La solicitud de importación ya está registrada.");
    return jobProgress(row);
  };
  const previous = await findJob(db, destination, id);
  if (previous) return existing(previous);

  await availableSource(db, destination, sourceId);
  await q(db, `INSERT INTO vocabulary_imports
    (dictionary_id,id,source_id,started_by,source_revision,max_word_id,selected_json)
    SELECT d.id,?,s.id,?,s.revision,coalesce((SELECT max(id) FROM words),0),?
    FROM dictionaries d JOIN dictionaries s ON s.primary_language_id=d.primary_language_id
    WHERE d.id=? AND s.id=? AND s.id<>d.id AND d.status='active' AND s.status='active'
    AND (d.admin_user_id=? OR EXISTS(SELECT 1 FROM platform_admins WHERE user_id=?))
    AND NOT EXISTS (SELECT 1 FROM entries WHERE dictionary_id=s.id AND word_id IS NULL)
    AND NOT EXISTS (
      SELECT 1 FROM json_each(?) choice WHERE NOT EXISTS (
        SELECT 1 FROM entries WHERE dictionary_id=s.id AND word_id=choice.value
      )
    ) ON CONFLICT(dictionary_id,id) DO NOTHING`,
    id, actor, selected, destination, sourceId, actor, actor, selected).run();

  const created = await findJob(db, destination, id);
  if (!created) throw new HttpError(409, "El vocabulario o los permisos cambiaron. Revisa tu selección.");
  return existing(created);
}

async function snapshotPage(db: D1Database, job: JobRow): Promise<number[]> {
  if (job.selected !== null) return (JSON.parse(job.selected) as number[]).filter(id => id > job.cursor).slice(0, batchSize + 1);
  const limit = batchSize + 1;
  const { results } = await q(db, `WITH current_words AS (
      SELECT DISTINCT word_id FROM entries
      WHERE dictionary_id=? AND word_id>? AND word_id<=? AND form_revision<=?
      ORDER BY word_id LIMIT ?
    ), prior_words AS (
      SELECT DISTINCT word_id FROM published_word_periods
      WHERE dictionary_id=? AND word_id>? AND word_id<=? AND first_revision<=? AND end_revision>?
      ORDER BY word_id LIMIT ?
    ) SELECT word_id AS id FROM current_words UNION SELECT word_id FROM prior_words ORDER BY id LIMIT ?`,
    job.sourceId, job.cursor, job.maxWordId, job.sourceRevision, limit,
    job.sourceId, job.cursor, job.maxWordId, job.sourceRevision, job.sourceRevision, limit, limit).all<{ id: number }>();
  return results.map(row => row.id);
}

export async function advanceImport(db: D1Database, destination: string, actor: string, id: string, cursor: number) {
  const job = await findJob(db, destination, id);
  if (!job) throw new HttpError(404, "Importación no encontrada.");
  await availableSource(db, destination, job.sourceId);
  if (job.complete || job.cursor !== cursor) return jobProgress(job);
  const candidates = await snapshotPage(db, job);
  const words = candidates.slice(0, batchSize);
  await q(db, "INSERT INTO advance_vocabulary_import VALUES(?,?,?,?,?,?,?)",
    destination, id, actor, cursor, words[words.length - 1] ?? cursor, candidates.length <= batchSize ? 1 : 0, JSON.stringify(words)).run();
  const progress = await findJob(db, destination, id);
  if (!progress) throw new HttpError(404, "Importación no encontrada.");
  return jobProgress(progress);
}
