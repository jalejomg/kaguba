export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: { changes?: number };
}
export interface D1Statement {
  bind(...values: (string | number | null | ArrayBuffer)[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}
export interface D1Database {
  prepare(sql: string): D1Statement;
  batch<T = Record<string, unknown>>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}
export interface Env {
  DB: D1Database;
  ASSETS: { fetch(request: Request): Promise<Response> };
  APP_ORIGIN: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET?: string;
}
export type Role = "anonymous" | "reader" | "editor" | "admin";
export interface User { id: string; display_name: string; email: string | null }
export interface Translation { id: string; text: string }
export interface Entry { id: string; word: string; version: number; translations: Translation[] }
export type Operation = "create_entry" | "update_word" | "add_translation" | "update_translation";
export interface Change {
  operation: Operation;
  entryId: string | null;
  baseVersion: number | null;
  payload: Record<string, unknown>;
  base: Entry | null;
}
