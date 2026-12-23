import { Hono, type MiddlewareHandler } from "hono";
import { rateLimit } from "../../auth.js";
import type { ApiEnv } from "../../http/context.js";
import { requireSession } from "../../http/middleware.js";
import { apiJsonHeaders } from "../../http/responses.js";
import { queryParams, validatedJson } from "../../http/validation.js";
import { HttpError } from "../../shared/errors.js";
import { integer, text, validId } from "../../shared/validation.js";
import { requireAdmin } from "../members/access.js";
import { advanceImport, browse, openImports, sources, startImport, type ImportSelection } from "./service.js";

const adminOnly: MiddlewareHandler<ApiEnv> = async (c, next) => {
  await requireAdmin(c.env.DB, c.var.dictionary.id, c.var.user);
  await next();
};

function limit(action: "browse" | "start" | "advance", max: number): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    if (!await rateLimit(c.env, "vocabulary:" + action + ":" + c.var.user.id, max, 3600))
      return c.json({ error: "Demasiadas solicitudes de importación. Inténtalo más tarde." }, 429, apiJsonHeaders);
    await next();
  };
}

function optionalId(value: string | null) {
  if (value === null) return "";
  if (!validId(value)) throw new HttpError(400, "Parámetro no válido.");
  return value;
}

const selectionBody = validatedJson<ImportSelection, ImportSelection>(body => {
  if (!validId(body.id) || !validId(body.sourceId)) throw new HttpError(400, "Importación no válida.");
  const { id, sourceId, mode } = body;
  if (mode === "all") return { id, sourceId, mode };
  if (mode !== "selected" || !Array.isArray(body.words) || body.words.length < 1 || body.words.length > 100)
    throw new HttpError(400, "Selecciona entre 1 y 100 palabras.");
  const words = Array.from(new Set(body.words.map(word => integer(word, "Palabra", 1)))).sort((a, b) => a - b);
  return { id, sourceId, mode, words };
});

const cursorBody = validatedJson<{ cursor: number }, { cursor: number }>(body => ({
  cursor: integer(body.cursor, "Progreso"),
}));

export const vocabularyRoutes = new Hono<ApiEnv>()
  .use("/vocabulary/*", requireSession, adminOnly)
  .get("/vocabulary/sources", limit("browse", 300), queryParams<{ after?: string }>(), async c =>
    c.json(await sources(c.env.DB, c.var.dictionary.id, optionalId(c.req.valid("query").get("after"))), 200, apiJsonHeaders))
  .get("/vocabulary/words", limit("browse", 300), queryParams<{ source: string; q?: string; after?: string }>(), async c => {
    const query = c.req.valid("query");
    const source = query.get("source");
    const after = query.get("after");
    if (!validId(source) || (after !== null && (after.length > 400 || after.includes("\0"))))
      throw new HttpError(400, "Parámetro no válido.");
    const term = text(query.get("q"), 200, "Búsqueda", true);
    return c.json(await browse(c.env.DB, c.var.dictionary.id, source, term, after), 200, apiJsonHeaders);
  })
  .get("/vocabulary/imports", limit("browse", 300), queryParams<{ after?: string }>(), async c =>
    c.json(await openImports(c.env.DB, c.var.dictionary.id, optionalId(c.req.valid("query").get("after"))), 200, apiJsonHeaders))
  .post("/vocabulary/imports", limit("start", 20), selectionBody, async c =>
    c.json(await startImport(c.env.DB, c.var.dictionary.id, c.var.user.id, c.req.valid("json")), 200, apiJsonHeaders))
  .post("/vocabulary/imports/:jobId", limit("advance", 200), cursorBody, async c => {
    const id = c.req.param("jobId");
    if (!validId(id)) throw new HttpError(400, "Importación no válida.");
    return c.json(await advanceImport(c.env.DB, c.var.dictionary.id, c.var.user.id, id, c.req.valid("json").cursor),
      200, apiJsonHeaders);
  });
