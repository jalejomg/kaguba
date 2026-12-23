import { Hono } from "hono";
import { finishLogin, logout, originOf, startLogin } from "../../auth.js";
import type { ApiEnv } from "../../http/context.js";
import { routeNotFound } from "../../http/responses.js";
import { queryParams } from "../../http/validation.js";
import { HttpError } from "../../shared/errors.js";
import { validId } from "../../shared/validation.js";
import { dictionary } from "../dictionaries/service.js";

export const authRoutes = new Hono<ApiEnv>()
  .use(async (c, next) => {
    // HEAD must not start or consume an OAuth flow.
    if (c.req.raw.method === "HEAD") return routeNotFound();
    await next();
  })
  .get("/login", queryParams<{ dictionary?: string }>(), async c => {
    const url = new URL(c.req.raw.url);
    if (url.origin !== originOf(c.env)) throw new HttpError(400, "Origen no configurado.");
    const id = c.req.valid("query").get("dictionary") || "kogui-es";
    if (!validId(id)) throw new HttpError(400, "Diccionario no válido.");
    await dictionary(c.env.DB, id);
    return startLogin(c.req.raw, c.env, id);
  })
  .get("/callback", queryParams<{ state?: string; code?: string }>(), c => {
    if (new URL(c.req.raw.url).origin !== originOf(c.env)) throw new HttpError(400, "Origen no permitido.");
    return finishLogin(c.req.raw, c.env, c.req.valid("query"));
  })
  .post("/logout", c => logout(c.req.raw, c.env));
