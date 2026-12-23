import type { ExecutionContext } from "hono";
import { app } from "./app.js";
import { validSlug } from "./features/platform/validation.js";
import { handleError } from "./http/responses.js";
import type { Env } from "./types.js";

export default {
  async fetch(request: Request, env: Env, context?: ExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) return await app.fetch(request,env,context);
      if ((request.method === "GET" || request.method === "HEAD")
        && (["/list","/admin","/mis-solicitudes"].includes(url.pathname) || validSlug(url.pathname.slice(1)))) {
        return await env.ASSETS.fetch(new Request(new URL("/",url),request));
      }
      return await env.ASSETS.fetch(request);
    } catch (error) {
      return handleError(error);
    }
  },
};
