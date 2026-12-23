import { Hono } from "hono";
import type { ApiEnv } from "../../http/context.js";
import { apiJsonHeaders } from "../../http/responses.js";
import { queryParams } from "../../http/validation.js";
import { changes, readEntry } from "./service.js";

export const dictionaryRoutes = new Hono<ApiEnv>()
  .get("/", c => {
    const { id, name, source_language, target_language, revision } = c.var.dictionary;
    return c.json({ id, name, sourceLanguage: source_language, targetLanguage: target_language, revision }, 200, apiJsonHeaders);
  })
  .get("/changes", queryParams<{ since?: string; until?: string }>(), async c =>
    c.json(await changes(c.env.DB, c.var.dictionary, c.req.valid("query")), 200, apiJsonHeaders))
  .get("/entries/:entryId", async c =>
    c.json(await readEntry(c.env.DB, c.var.dictionary.id, c.req.param("entryId")), 200, apiJsonHeaders));
