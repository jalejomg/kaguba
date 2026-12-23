import { HttpError } from "./errors.js";

export const validId = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(s);
export function text(value: unknown, max: number, label: string, optional = false): string {
  if (optional && (value === null || value === undefined || value === "")) return "";
  if (typeof value !== "string") throw new HttpError(400, label + " no es válido.");
  const result = value.trim();
  if ((!result && !optional) || result.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(result))
    throw new HttpError(400, label + " no es válido.");
  return result;
}
export const normalize = (s: string): string => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export function integer(value: unknown, label: string, min = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < min) throw new HttpError(400, label + " no es válido.");
  return value as number;
}
export function queryInt(value: string | null, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) throw new HttpError(400, "Parámetro no válido.");
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n > max) throw new HttpError(400, "Parámetro no válido.");
  return n;
}
