import type { Translation } from "../../../backend/types";
import { DICTIONARY_ID, isEntry, isProposal } from "../../infrastructure/api.ts";
import type { ChangeContext, ChangeValues } from "./model";

export interface Draft {
  context: ChangeContext;
  values: ChangeValues;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTranslation(value: unknown): value is Translation {
  return isObject(value) && typeof value.id === "string" && typeof value.text === "string";
}

export function draftKey(userId?: string | null,dictionaryId = DICTIONARY_ID): string {
  return "kogui-draft:" + dictionaryId + ":" + (userId || "guest");
}

export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || !isObject(parsed.context)) return null;
    const { operation, entry = null, translation = null, proposal = null } = parsed.context;
    if (operation !== "create_entry" && operation !== "update_word" &&
        operation !== "add_translation" && operation !== "update_translation") return null;
    if ((operation !== "create_entry" || entry !== null) && !isEntry(entry)) return null;
    if ((operation === "update_translation" || translation !== null) && !isTranslation(translation)) return null;
    if (proposal !== null && (!isProposal(proposal) || proposal.operation !== operation)) return null;

    const values: ChangeValues = {};
    if (isObject(parsed.values)) {
      const { word, translations, text, mode } = parsed.values;
      if (typeof word === "string") values.word = word;
      if (typeof translations === "string") values.translations = translations;
      if (typeof text === "string") values.text = text;
      if (mode === "direct" || mode === "proposal") values.mode = mode;
    }
    return { context: { operation, entry, translation, proposal }, values };
  } catch {
    return null;
  }
}

function readDraft(key: string): Draft | null {
  try { return parseDraft(localStorage.getItem(key)); }
  catch { return null; }
}

export function findDraft(userId?: string,dictionaryId = DICTIONARY_ID): { key: string; draft: Draft } | null {
  const key = draftKey(userId,dictionaryId);
  const draft = readDraft(key);
  if (draft) return { key, draft };
  if (!userId) return null;
  const guestKey = draftKey(null,dictionaryId);
  const guestDraft = readDraft(guestKey);
  return guestDraft ? { key: guestKey, draft: guestDraft } : null;
}

export function saveDraft(draft: Draft,userId?: string,dictionaryId = DICTIONARY_ID): boolean {
  try {
    localStorage.setItem(draftKey(userId,dictionaryId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraftOnSuccess(userId?: string,restoredKey?: string,dictionaryId = DICTIONARY_ID): () => void {
  const key = draftKey(userId,dictionaryId);
  const keys = restoredKey && restoredKey !== key ? [key, restoredKey] : [key];
  try {
    const submittedDrafts = keys.map(key => ({ key, raw: localStorage.getItem(key) }));
    return () => {
      try {
        for (const { key, raw } of submittedDrafts) {
          // Leave drafts saved in another tab while the network request was pending.
          if (raw !== null && localStorage.getItem(key) === raw) localStorage.removeItem(key);
        }
      } catch { /* Storage may have become unavailable. */ }
    };
  } catch {
    return () => {};
  }
}
