import { Hono, type Context, type MiddlewareHandler, type Next } from "hono";
import { rateLimit } from "../../auth.js";
import type { ApiEnv } from "../../http/context.js";
import { requireProposalMember, requireSession } from "../../http/middleware.js";
import { apiJsonHeaders } from "../../http/responses.js";
import { queryParams, validatedJson } from "../../http/validation.js";
import { HttpError } from "../../shared/errors.js";
import { integer, text } from "../../shared/validation.js";
import type { Env, User } from "../../types.js";
import { requireAdmin, requireEditor } from "../members/access.js";
import { prepareChange, publishEdit, type ChangeRequest, type PreparedChange } from "./changes.js";
import { closeProposal, countOpenProposals, createProposal, proposals, reviewProposal, updateProposal } from "./proposals.js";

const rateLimitError = { error: "Demasiadas solicitudes. Inténtalo más tarde." };

function withinRateLimit(env: Env, user: User, action: "proposal" | "review", max: number) {
  return rateLimit(env, action + ":" + user.id, max, 3600);
}

async function limitProposal(c: Context<ApiEnv>, next: Next) {
  if (!await withinRateLimit(c.env, c.var.user, "proposal", 20))
    return c.json(rateLimitError, 429, apiJsonHeaders);
  await next();
}

const editorOnly: MiddlewareHandler<ApiEnv> = async (c, next) => {
  await requireEditor(c.env.DB, c.var.dictionary.id, c.var.user);
  await next();
};

const adminOnly: MiddlewareHandler<ApiEnv> = async (c, next) => {
  await requireAdmin(c.env.DB, c.var.dictionary.id, c.var.user);
  await next();
};

const changeBody = validatedJson<ChangeRequest, PreparedChange>((body, c) =>
  prepareChange(c.env.DB, c.var.dictionary.id, body));

type ProposalUpdate = { version: number; change: PreparedChange };
const updateBody = validatedJson<ChangeRequest & { version: number }, ProposalUpdate>(async (body, c) => {
  const version = integer(body.version, "Versión", 1);
  const change = await prepareChange(c.env.DB, c.var.dictionary.id, body);
  return { version, change };
});

function validateClosure(body: Record<string, unknown>) {
  const version = integer(body.version, "Versión", 1);
  const reason = text(body.reason, 4000, "Motivo", true);
  return { version, reason };
}

function validateReview(body: Record<string, unknown>) {
  const decision = body.decision;
  if (decision !== "approve" && decision !== "deny") throw new HttpError(400, "Decisión no válida.");
  const { version, reason } = validateClosure(body);
  const suggestion = text(body.suggestion, 4000, "Sugerencia", true);
  return { decision, version, reason, suggestion } as const;
}

type ClosureRequest = { version: ReturnType<typeof validateClosure>["version"]; reason?: string | null };
type ReviewRequest = ClosureRequest & { decision: ReturnType<typeof validateReview>["decision"]; suggestion?: string | null };
const reviewBody = validatedJson<ReviewRequest, ReturnType<typeof validateReview>>(validateReview);
const closureBody = validatedJson<ClosureRequest, ReturnType<typeof validateClosure>>(validateClosure);

export const contributionRoutes = new Hono<ApiEnv>()
  .get("/proposals/count", requireProposalMember, editorOnly, async c => {
    const { dictionary, user } = c.var;
    return c.json(await countOpenProposals(c.env.DB, dictionary.id, user.id), 200, apiJsonHeaders);
  })
  .get("/proposals", requireProposalMember, queryParams<{ mine?: string; offset?: string }>(), async c =>
    c.json(await proposals(c.env.DB, c.var.dictionary.id, c.var.user, c.req.valid("query")), 200, apiJsonHeaders))
  .get("/proposals/:proposalId", requireProposalMember, queryParams<{ offset?: string }>(), async c =>
    c.json(await proposals(c.env.DB, c.var.dictionary.id, c.var.user, c.req.valid("query"), c.req.param("proposalId")),
      200, apiJsonHeaders))
  .post("/proposals", requireProposalMember, limitProposal, changeBody, async c => {
    const { dictionary, user } = c.var;
    return c.json(await createProposal(c.env.DB, dictionary.id, user.id, c.req.valid("json")), 201, apiJsonHeaders);
  })
  .patch("/proposals/:proposalId", requireProposalMember, updateBody, async c => {
    const { dictionary, user } = c.var;
    const { version, change } = c.req.valid("json");
    return c.json(await updateProposal(c.env.DB, dictionary.id, c.req.param("proposalId"), user.id, version, change),
      200, apiJsonHeaders);
  })
  .post("/proposals/:proposalId/review", requireProposalMember, editorOnly, reviewBody, async c => {
    const { dictionary, user } = c.var;
    const { version, decision, reason, suggestion } = c.req.valid("json");
    if (!await withinRateLimit(c.env, user, "review", 120))
      return c.json(rateLimitError, 429, apiJsonHeaders);
    return c.json(await reviewProposal(c.env.DB, dictionary.id, c.req.param("proposalId"), user.id,
      version, decision, reason, suggestion), 200, apiJsonHeaders);
  })
  .post("/proposals/:proposalId/close", requireProposalMember, adminOnly, closureBody, async c => {
    const { dictionary, user } = c.var;
    const { version, reason } = c.req.valid("json");
    return c.json(await closeProposal(c.env.DB, dictionary.id, c.req.param("proposalId"), user.id, version, reason),
      200, apiJsonHeaders);
  })
  .post("/edits", requireSession, editorOnly, changeBody, async c => {
    const { dictionary, user } = c.var;
    return c.json(await publishEdit(c.env.DB, dictionary.id, user.id, c.req.valid("json")), 201, apiJsonHeaders);
  });
