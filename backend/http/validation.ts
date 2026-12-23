import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { bodyOf } from "./body.js";
import type { ApiEnv } from "./context.js";

export function validatedJson<Wire extends object, Value extends object>(
  validate: (body: Record<string, unknown>, context: Context<ApiEnv>) => Value | Promise<Value>,
) {
  return createMiddleware<ApiEnv, string, { in: { json: Wire }; out: { json: Value } }>(async (c, next) => {
    const body = await bodyOf(c.req.raw);
    c.req.addValidatedData("json", await validate(body, c));
    await next();
  });
}

export function queryParams<Wire extends Record<string, string | undefined>>() {
  // Keep URLSearchParams.get's first-value semantics and parse values in the feature at the usual point.
  return createMiddleware<ApiEnv, string, { in: { query?: Wire }; out: { query: URLSearchParams } }>(async (c, next) => {
    c.req.addValidatedData("query", new URL(c.req.raw.url).searchParams);
    await next();
  });
}
