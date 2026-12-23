import { Hono } from "hono";
import type { ApplyGlobalResponse } from "hono/client";
import { authRoutes } from "./features/auth/routes.js";
import { contributionRoutes } from "./features/contributions/routes.js";
import { dictionaryRoutes } from "./features/dictionaries/routes.js";
import { memberRoutes } from "./features/members/routes.js";
import { platformRoutes } from "./features/platform/routes.js";
import { vocabularyRoutes } from "./features/vocabulary/routes.js";
import type { ApiEnv } from "./http/context.js";
import { dictionaryNotFound, enforceOrigin, scopeDictionary } from "./http/middleware.js";
import { handleError, routeNotFound } from "./http/responses.js";
import type { HttpError } from "./shared/errors.js";

const dictionaryPath = "/api/dictionaries/:dictionaryId";

function apiPath(request: Request) {
  const { pathname } = new URL(request.url);
  // The original dictionary routes accept trailing or repeated slashes.
  // Authentication paths stay exact and path identifiers stay encoded.
  if (!/^\/api\/+dictionaries(?:\/|$)/.test(pathname)) return pathname;
  return pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "");
}

export const app = new Hono<ApiEnv>({ getPath: apiPath })
  .use(enforceOrigin)
  .use("/api/dictionaries/*", scopeDictionary)
  .route("/api/auth", authRoutes)
  .route("/api/platform", platformRoutes)
  .route(dictionaryPath, dictionaryRoutes)
  .route(dictionaryPath, memberRoutes)
  .route(dictionaryPath, contributionRoutes)
  .route(dictionaryPath, vocabularyRoutes)
  .onError(handleError)
  .notFound(c => c.var.dictionary ? dictionaryNotFound(c) : routeNotFound());

export type AppType = ApplyGlobalResponse<typeof app, {
  [Status in Exclude<HttpError["status"],429> | 500]: { json: { error: string } };
}>;
