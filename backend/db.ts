import type { D1Database, D1Statement } from "./types.js";

export const q = (db: D1Database, sql: string, ...values: (string | number | null)[]): D1Statement =>
  db.prepare(sql).bind(...values);
