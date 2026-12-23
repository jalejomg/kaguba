import { q } from "../../db.js";
import { HttpError } from "../../shared/errors.js";
import { integer, normalize, text, validId } from "../../shared/validation.js";
import type { D1Database, Operation } from "../../types.js";
import { readEntry } from "../dictionaries/service.js";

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
export async function publishEdit(db: D1Database, dictionaryId: string, userId: string, body: Record<string, unknown>) {
  const change = await prepareChange(db, dictionaryId, body);
  await q(db, "INSERT INTO applied_changes(id,dictionary_id,actor_id,operation,entry_id,base_version,payload_json) VALUES (?,?,?,?,?,?,?)",
    crypto.randomUUID(), dictionaryId, userId, change.operation, change.entryId || crypto.randomUUID(), change.baseVersion, change.payloadJson).run();
  return { ok: true as const };
}
