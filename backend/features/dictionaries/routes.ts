import { Hono } from "hono";
import type { ApiEnv } from "../../http/context.js";
import { json } from "../../http/responses.js";
import { changes, readEntry } from "./service.js";

export const dictionaryRoutes = new Hono<ApiEnv>()
  .get("/", c => {
    const { id, name, source_language, target_language, revision } = c.var.dictionary;
    return json({ id, name, sourceLanguage: source_language, targetLanguage: target_language, revision });
  })
  .get("/changes", async c =>
    json(await changes(c.env.DB, c.var.dictionary, new URL(c.req.raw.url).searchParams)))
  .get("/entries/:entryId", async c =>
    json(await readEntry(c.env.DB, c.var.dictionary.id, c.req.param("entryId"))));
