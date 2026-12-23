import { Hono } from "hono";
import { finishLogin, logout, originOf, startLogin } from "../../auth.js";
import type { ApiEnv } from "../../http/context.js";
import { routeNotFound } from "../../http/responses.js";
import { queryParams } from "../../http/validation.js";
import { HttpError } from "../../shared/errors.js";
import { validId } from "../../shared/validation.js";
import { safeReturnPath } from "./navigation.js";
import { dictionary } from "../dictionaries/service.js";

export const authRoutes = new Hono<ApiEnv>()
  .use(async (c, next) => {
    // HEAD must not start or consume an OAuth flow.
    if (c.req.raw.method === "HEAD") return routeNotFound();
    await next();
  })
  .get("/login", queryParams<{ dictionary?: string; returnTo?: string }>(), async c => {
    const url = new URL(c.req.raw.url);
    if (url.origin !== originOf(c.env)) throw new HttpError(400, "Origen no configurado.");
    const query = c.req.valid("query");
    const returnTo = query.get("returnTo");
    const id = query.get("dictionary") || (returnTo === null ? "kogui-es" : null);
    const path = returnTo === null ? null : safeReturnPath(returnTo);
    if (id !== null) {
      if (!validId(id)) throw new HttpError(400, "Diccionario no válido.");
      const scoped=await dictionary(c.env.DB,id);
      if (path!==null && path!=="/"+scoped.slug) throw new HttpError(400,"El destino no corresponde al diccionario.");
    }
    return startLogin(c.req.raw,c.env,id,path);
  })
  .get("/callback", queryParams<{ state?: string; code?: string }>(), c => {
    if (new URL(c.req.raw.url).origin !== originOf(c.env)) throw new HttpError(400, "Origen no permitido.");
    return finishLogin(c.req.raw, c.env, c.req.valid("query"));
  })
  .post("/logout", c => logout(c.req.raw, c.env));
