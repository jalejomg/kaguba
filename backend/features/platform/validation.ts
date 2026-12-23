import { HttpError } from "../../shared/errors.js";
import { normalize, text, validId } from "../../shared/validation.js";

const reserved = new Set(["admin", "api", "assets", "guides", "icons", "list", "mis-solicitudes", "qa", "solicitudes"]);
export function validSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && !reserved.has(value);
}

export function identifier(value: unknown, label: string) {
  if (!validId(value)) throw new HttpError(400, label + " no válido.");
  return value;
}
function routeSlug(value: unknown) {
  if (!validSlug(value)) throw new HttpError(400, "Ruta no válida. Usa letras minúsculas, números y guiones.");
  return value;
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "Falta seleccionar el idioma.");
  return value as Record<string, unknown>;
}
export type LanguageInput = { id: string; name: string; code?: string | null; description?: string | null };
type LanguageFields = Omit<LanguageInput, "id">;

export function languageFields(body: Record<string, unknown>) {
  const name = text(body.name, 120, "El nombre");
  const code = text(body.code, 35, "El código", true).toLowerCase() || null;
  if (code && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code)) throw new HttpError(400, "Código de idioma no válido.");
  return { name, nameKey: normalize(name), searchKey: normalize(name).normalize("NFD").replace(/\p{M}/gu,""), code, description: text(body.description, 2000, "La descripción", true) || null };
}
export function newLanguage(body: Record<string, unknown>) {
  if (typeof body.id !== "string" || body.id.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.id))
    throw new HttpError(400, "Identificador de idioma no válido.");
  return { id: body.id, ...languageFields(body) };
}
export type LanguageChoice = { kind: "registered"; id: string } | { kind: "new"; name: string; description: string };
export type RequestInput = { primary: LanguageChoice; target: LanguageChoice; explanation: string; whatsapp?: string | null };

function choice(raw: unknown) {
  const value = object(raw);
  if (value.kind === "registered") return { id: identifier(value.id, "Idioma"), name: null, nameKey: null, description: null };
  if (value.kind !== "new") throw new HttpError(400, "Selecciona un idioma registrado o describe el idioma nuevo.");
  const name = text(value.name, 120, "El nombre del idioma");
  return { id: null, name, nameKey: normalize(name), description: text(value.description, 2000, "La información del idioma") };
}
export function requestInput(body: Record<string, unknown>) {
  const primary = choice(body.primary), target = choice(body.target);
  if ((primary.id && primary.id === target.id) || (primary.nameKey && primary.nameKey === target.nameKey))
    throw new HttpError(400, "Selecciona dos idiomas distintos.");
  const whatsapp = text(body.whatsapp, 120, "El contacto de WhatsApp", true) || null;
  if (whatsapp && /[\r\n\t]/.test(whatsapp)) throw new HttpError(400, "El contacto de WhatsApp no es válido.");
  return { primary, target, explanation: text(body.explanation, 4000, "El motivo"), whatsapp };
}

export type ResolutionInput = { kind: "registered"; id: string } | ({ kind: "new" } & LanguageInput);
function resolution(raw: unknown) {
  const value = object(raw);
  if (value.kind === "registered") return { kind: "registered", id: identifier(value.id, "Idioma") } as const;
  if (value.kind === "new") return { kind: "new", ...newLanguage(value) } as const;
  throw new HttpError(400, "Selecciona cómo resolver el idioma.");
}
export type CreateInput = { slug: string; primaryId: string; targetId: string; adminEmail: string };
export function directInput(body: Record<string, unknown>) {
  return {
    slug: routeSlug(body.slug),
    primaryId: identifier(body.primaryId, "Idioma principal"),
    targetId: identifier(body.targetId, "Idioma de traducción"),
    adminEmail: verifiedEmail(body.adminEmail),
  };
}
export type DecisionInput = { decision: "reject"; reason: string }
  | { decision: "approve"; slug: string; primary?: ResolutionInput; target?: ResolutionInput };
export function decisionInput(body: Record<string, unknown>) {
  if (body.decision === "reject") return { decision: "reject", reason: text(body.reason, 2000, "El motivo de rechazo") } as const;
  if (body.decision !== "approve") throw new HttpError(400, "Decisión no válida.");
  return {
    decision: "approve", slug: routeSlug(body.slug),
    primary: body.primary === undefined ? undefined : resolution(body.primary),
    target: body.target === undefined ? undefined : resolution(body.target),
  } as const;
}

export function verifiedEmail(value: unknown) {
  const email = text(value, 254, "El correo electrónico").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, "Correo electrónico no válido.");
  return email;
}
export type LanguageUpdate = LanguageFields;
