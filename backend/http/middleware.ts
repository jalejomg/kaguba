import type { Context, MiddlewareHandler } from "hono";
import { getUser, originOf } from "../auth.js";
import { dictionary } from "../features/dictionaries/service.js";
import { requireMember } from "../features/members/access.js";
import { HttpError } from "../shared/errors.js";
import { validId } from "../shared/validation.js";
import type { ApiEnv } from "./context.js";
import { routeNotFound } from "./responses.js";

export const enforceOrigin: MiddlewareHandler<ApiEnv> = async (c, next) => {
  const request = c.req.raw;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = originOf(c.env);
    if (new URL(request.url).origin !== origin || request.headers.get("Origin") !== origin)
      throw new HttpError(403, "Origen no permitido.");
  }
  await next();
};

async function sessionUser(c: Context<ApiEnv>) {
  const user = await getUser(c.req.raw, c.env);
  if (!user) throw new HttpError(401, "Inicia sesión para continuar.");
  return user;
}

export const requireSession: MiddlewareHandler<ApiEnv> = async (c, next) => {
  c.set("user", await sessionUser(c));
  await next();
};

export const requireProposalMember: MiddlewareHandler<ApiEnv> = async (c, next) => {
  c.set("user", await requireMember(c.env.DB, c.var.dictionary.id, await sessionUser(c)));
  await next();
};

export async function dictionaryNotFound(c: Context<ApiEnv>) {
  const user = await sessionUser(c);
  if (c.req.path.split("/")[4] === "proposals") await requireMember(c.env.DB, c.var.dictionary.id, user);
  return routeNotFound();
}

export const scopeDictionary: MiddlewareHandler<ApiEnv> = async (c, next) => {
  // Validate the raw path before Hono decodes its route parameters.
  const parts = c.req.path.split("/");
  const id = parts[3];
  const item = parts[5];
  if (!validId(id) || parts.length > 7 || (item && !validId(item))) return routeNotFound();
  c.set("dictionary", await dictionary(c.env.DB, id));
  // Hono matches HEAD as GET. Preserve the existing unsupported-method checks.
  if (c.req.raw.method === "HEAD") return dictionaryNotFound(c);
  await next();
};
