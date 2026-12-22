import type { Entry, Operation, Translation } from "../../../backend/types";
import type { ChangeInput, Proposal } from "../../infrastructure/api";

export const operationLabels: Record<Operation, string> = {
  create_entry: "Nueva palabra",
  update_word: "Corregir palabra",
  add_translation: "Agregar traducción",
  update_translation: "Corregir traducción",
};

export const proposalStatuses: Record<Proposal["status"], string> = {
  open: "Abierta",
  applied: "Aplicada",
  closed: "Cerrada por administración",
};

export interface ChangeContext {
  operation: Operation;
  entry: Entry | null;
  translation: Translation | null;
  proposal: Proposal | null;
}

export interface ChangeValues {
  word?: string;
  translations?: string;
  text?: string;
  mode?: "direct" | "proposal";
}

export function formDefaults(context: ChangeContext, values: ChangeValues): ChangeValues {
  const { operation, entry, translation, proposal } = context;
  switch (operation) {
    case "create_entry":
      return {
        ...values,
        word: values.word ?? (proposal?.operation === "create_entry" ? proposal.payload.word : ""),
        translations: values.translations ?? (proposal?.operation === "create_entry"
          ? proposal.payload.translations.map(item => item.text).join("\n")
          : ""),
      };
    case "update_word":
      return { ...values, word: values.word ?? (proposal?.operation === "update_word" ? proposal.payload.word : entry?.word) };
    case "add_translation":
      return { ...values, text: values.text ?? (proposal?.operation === "add_translation" ? proposal.payload.translation.text : "") };
    case "update_translation":
      return { ...values, text: values.text ?? (proposal?.operation === "update_translation" ? proposal.payload.text : translation?.text) };
  }
}

export function formValues(form: FormData): ChangeValues {
  const values: ChangeValues = {};
  const word = form.get("word");
  const translations = form.get("translations");
  const text = form.get("text");
  const mode = form.get("mode");
  if (typeof word === "string") values.word = word.trim();
  if (typeof translations === "string") values.translations = translations.trim();
  if (typeof text === "string") values.text = text.trim();
  if (mode === "direct" || mode === "proposal") values.mode = mode;
  return values;
}

export function changePayload(context: ChangeContext, values: ChangeValues): ChangeInput {
  const { operation, entry, translation } = context;
  if (operation === "create_entry") {
    return {
      operation,
      word: values.word ?? "",
      translations: (values.translations ?? "").split(/\r?\n/).map(text => text.trim()).filter(Boolean),
    };
  }
  if (!entry) throw Error("La entrada ya no está disponible.");
  const reference = { entryId: entry.id, baseVersion: entry.version };
  if (operation === "update_word") return { operation, ...reference, word: values.word ?? "" };
  if (operation === "add_translation") return { operation, ...reference, text: values.text ?? "" };
  if (!translation) throw Error("La traducción ya no está disponible.");
  return { operation, ...reference, translationId: translation.id, text: values.text ?? "" };
}

export function describeEntry(entry: Entry | null): string {
  if (!entry) return "Entrada nueva";
  return entry.word + (entry.translations.length
    ? " — " + entry.translations.map(item => item.text).join(" · ")
    : " — Sin traducción");
}

export function proposedText(proposal: Proposal): string {
  switch (proposal.operation) {
    case "create_entry":
      return proposal.payload.word + " — " + proposal.payload.translations.map(item => item.text).join(" · ");
    case "update_word":
      return proposal.payload.word;
    case "add_translation":
      return proposal.payload.translation.text;
    case "update_translation":
      return proposal.payload.text;
  }
}

export function errorMessage(error: unknown, fallback = "No se pudo completar la solicitud."): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
