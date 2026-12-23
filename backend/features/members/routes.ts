import { Hono } from "hono";
import { getUser } from "../../auth.js";
import { bodyOf } from "../../http/body.js";
import type { ApiEnv } from "../../http/context.js";
import { requireSession } from "../../http/middleware.js";
import { json } from "../../http/responses.js";
import { account, join, members, setRole } from "./service.js";

export const memberRoutes = new Hono<ApiEnv>()
  .get("/me", async c => {
    const { DB, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = c.env;
    const user = await getUser(c.req.raw, c.env);
    return json(await account(DB, c.var.dictionary.id, user, !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET)));
  })
  .post("/join", requireSession, async c =>
    json(await join(c.env.DB, c.var.dictionary.id, c.var.user)))
  .get("/members", requireSession, async c =>
    json(await members(c.env.DB, c.var.dictionary.id, c.var.user, new URL(c.req.raw.url).searchParams)))
  .patch("/members/:memberId", requireSession, async c => {
    const body = await bodyOf(c.req.raw);
    return json(await setRole(c.env.DB, c.var.dictionary.id, c.var.user, c.req.param("memberId"), body.role));
  });
