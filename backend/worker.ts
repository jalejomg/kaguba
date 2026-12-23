import type { ExecutionContext } from "hono";
import { app } from "./app.js";
import { handleError } from "./http/responses.js";
import type { Env } from "./types.js";

export default {
  async fetch(request: Request, env: Env, context?: ExecutionContext): Promise<Response> {
    try {
      if (new URL(request.url).pathname.startsWith("/api/")) return await app.fetch(request, env, context);
      return await env.ASSETS.fetch(request);
    } catch (error) {
      return handleError(error);
    }
  },
};
