import { Hono } from "hono";
import { getUser } from "../../auth.js";
import type { ApiEnv } from "../../http/context.js";
import { requireSession } from "../../http/middleware.js";
import { apiJsonHeaders } from "../../http/responses.js";
import { queryParams, validatedJson } from "../../http/validation.js";
import { requireAdmin } from "./access.js";
import { account, join, members, readAssignableRole, setRole } from "./service.js";

type RoleChange = { role: ReturnType<typeof readAssignableRole> };
const roleChange = validatedJson<RoleChange, RoleChange>(async (body, c) => {
  await requireAdmin(c.env.DB, c.var.dictionary.id, c.var.user);
  return { role: readAssignableRole(body.role) };
});

export const memberRoutes = new Hono<ApiEnv>()
  .get("/me", async c => {
    const { DB, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = c.env;
    const user = await getUser(c.req.raw, c.env);
    return c.json(await account(DB, c.var.dictionary.id, user, !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET)), 200, apiJsonHeaders);
  })
  .post("/join", requireSession, async c =>
    c.json(await join(c.env.DB, c.var.dictionary.id, c.var.user), 200, apiJsonHeaders))
  .get("/members", requireSession, queryParams<{ offset?: string }>(), async c =>
    c.json(await members(c.env.DB, c.var.dictionary.id, c.var.user, c.req.valid("query")), 200, apiJsonHeaders))
  .patch("/members/:memberId", requireSession, roleChange, async c =>
    c.json(await setRole(c.env.DB, c.var.dictionary.id, c.var.user, c.req.param("memberId"), c.req.valid("json").role),
      200, apiJsonHeaders));
