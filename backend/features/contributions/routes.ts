import { Hono } from "hono";
import { rateLimit } from "../../auth.js";
import { bodyOf } from "../../http/body.js";
import type { ApiEnv } from "../../http/context.js";
import { requireProposalMember, requireSession } from "../../http/middleware.js";
import { json } from "../../http/responses.js";
import { HttpError } from "../../shared/errors.js";
import { integer, text } from "../../shared/validation.js";
import type { Env, User } from "../../types.js";
import { requireAdmin, requireEditor } from "../members/access.js";
import { publishEdit } from "./changes.js";
import { closeProposal, countOpenProposals, createProposal, proposals, reviewProposal, updateProposal } from "./proposals.js";

async function throttle(env: Env, user: User, action: "proposal" | "review", max: number) {
  if (!await rateLimit(env, action + ":" + user.id, max, 3600))
    throw new HttpError(429, "Demasiadas solicitudes. Inténtalo más tarde.");
}

export const contributionRoutes = new Hono<ApiEnv>()
  .get("/proposals/count", requireProposalMember, async c => {
    const { dictionary, user } = c.var;
    await requireEditor(c.env.DB, dictionary.id, user);
    return json(await countOpenProposals(c.env.DB, dictionary.id, user.id));
  })
  .get("/proposals", requireProposalMember, async c =>
    json(await proposals(c.env.DB, c.var.dictionary.id, c.var.user, new URL(c.req.raw.url).searchParams)))
  .get("/proposals/:proposalId", requireProposalMember, async c =>
    json(await proposals(c.env.DB, c.var.dictionary.id, c.var.user, new URL(c.req.raw.url).searchParams, c.req.param("proposalId"))))
  .post("/proposals", requireProposalMember, async c => {
    const { dictionary, user } = c.var;
    await throttle(c.env, user, "proposal", 20);
    return json(await createProposal(c.env.DB, dictionary.id, user.id, await bodyOf(c.req.raw)), 201);
  })
  .patch("/proposals/:proposalId", requireProposalMember, async c =>
    json(await updateProposal(c.env.DB, c.var.dictionary.id, c.req.param("proposalId"), c.var.user.id, await bodyOf(c.req.raw))))
  .post("/proposals/:proposalId/review", requireProposalMember, async c => {
    const { dictionary, user } = c.var;
    await requireEditor(c.env.DB, dictionary.id, user);
    const body = await bodyOf(c.req.raw);
    if (body.decision !== "approve" && body.decision !== "deny") throw new HttpError(400, "Decisión no válida.");
    const version = integer(body.version, "Versión", 1);
    const reason = text(body.reason, 4000, "Motivo", true);
    const suggestion = text(body.suggestion, 4000, "Sugerencia", true);
    await throttle(c.env, user, "review", 120);
    return json(await reviewProposal(c.env.DB, dictionary.id, c.req.param("proposalId"), user.id,
      version, body.decision, reason, suggestion));
  })
  .post("/proposals/:proposalId/close", requireProposalMember, async c => {
    const { dictionary, user } = c.var;
    await requireAdmin(c.env.DB, dictionary.id, user);
    const body = await bodyOf(c.req.raw);
    const version = integer(body.version, "Versión", 1);
    const reason = text(body.reason, 4000, "Motivo", true);
    return json(await closeProposal(c.env.DB, dictionary.id, c.req.param("proposalId"), user.id, version, reason));
  })
  .post("/edits", requireSession, async c => {
    const { dictionary, user } = c.var;
    await requireEditor(c.env.DB, dictionary.id, user);
    return json(await publishEdit(c.env.DB, dictionary.id, user.id, await bodyOf(c.req.raw)), 201);
  });
