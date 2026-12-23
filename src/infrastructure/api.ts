import { hc, type ClientRequestOptions, type InferRequestType, type InferResponseType } from "hono/client";
import type { AppType } from "../../backend/app.ts";
import type { Entry, Role, Translation, User } from "../../backend/types.ts";
import { parseEntry } from "../features/dictionary/core.mts";

export const DICTIONARY_ID = "kogui-es";
export const LOGIN_URL = `/api/auth/login?dictionary=${DICTIONARY_ID}`;

const rpc = hc<AppType>("/");
const dictionary = rpc.api.dictionaries[":dictionaryId"];
const dictionaryParams = { dictionaryId: DICTIONARY_ID };
const proposal = dictionary.proposals[":proposalId"];
const member = dictionary.members[":memberId"];

export type { Entry, Role, Translation, User };
export type Account = InferResponseType<typeof dictionary.me.$get, 200>;
export type Proposal = InferResponseType<typeof proposal.$get, 200>;
export type ProposalStatus = Proposal["status"];
export type ProposalReview = Proposal["reviews"][number];
export type ProposalMode = "mine" | "review";
export type Member = MemberPage["items"][number];
export type Page<T> = Omit<ProposalPage, "items"> & { items: T[] };

type ProposalPage = InferResponseType<typeof dictionary.proposals.$get, 200>;
type MemberPage = InferResponseType<typeof dictionary.members.$get, 200>;
type ProposalMutation = InferResponseType<typeof dictionary.proposals.$post, 201>;
type Acknowledgement = InferResponseType<typeof dictionary.join.$post, 200>;
type MemberRoleInput = InferRequestType<typeof member.$patch>["json"]["role"];

type ChangeRequest = InferRequestType<typeof dictionary.proposals.$post>["json"];
type NewEntryRequest = Extract<ChangeRequest, { operation: "create_entry" }>;
export type ChangeInput = Exclude<ChangeRequest, NewEntryRequest>
  | (NewEntryRequest & { translations: NonNullable<NewEntryRequest["translations"]> });

type ReviewRequest = InferRequestType<typeof proposal.review.$post>["json"];
type ReviewInput = Omit<ReviewRequest, "reason" | "suggestion"> & {
  reason?: NonNullable<ReviewRequest["reason"]>;
  suggestion?: NonNullable<ReviewRequest["suggestion"]>;
};
export type ReviewDecision = ReviewInput["decision"];

type CloseRequest = InferRequestType<typeof proposal.close.$post>["json"];
type CloseInput = Omit<CloseRequest, "reason"> & { reason?: NonNullable<CloseRequest["reason"]> };

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestTiming {
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface RequestOptions extends RequestTiming {
  method?: "GET" | "POST" | "PATCH";
  body?: object;
}

type SendRequest = (options: ClientRequestOptions) => Promise<Response>;

const connectionError = "No se pudo conectar al servicio.";
const requestError = "No se pudo completar la solicitud.";
const emptyJson = { headers: { "Content-Type": "application/json" }, body: "{}" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJson(send: SendRequest, { signal, timeoutMs = 12_000 }: RequestTiming = {}): Promise<unknown> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  try {
    const response = await send({
      init: {
        signal: controller.signal,
        credentials: "same-origin",
        cache: "no-store",
      },
    });
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      if (!response.ok) throw new ApiError(response.status, requestError);
      throw new Error(connectionError);
    }
    if (!response.ok) {
      const message = isRecord(data) && typeof data.error === "string" && data.error ? data.error : requestError;
      throw new ApiError(response.status, message);
    }
    return data;
  } catch (error) {
    if (error instanceof ApiError || controller.signal.aborted) throw error;
    throw new Error(connectionError);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

export function requestJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  const { method = "GET", body } = options;
  return readJson(({ init }) => fetch(path, {
    ...init,
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), options);
}

function isVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isMemberRole(value: unknown): value is Member["role"] {
  return value === "reader" || value === "editor" || value === "admin";
}

function isUser(value: unknown): value is User {
  return isRecord(value) && isId(value.id) && typeof value.display_name === "string" && isNullableString(value.email);
}

function isAccount(value: unknown): value is Account {
  return isRecord(value) && (value.user === null ? value.role === "anonymous" : isUser(value.user) && isMemberRole(value.role))
    && typeof value.joined === "boolean" && typeof value.loginConfigured === "boolean";
}

function isMember(value: unknown): value is Member {
  return isRecord(value) && isMemberRole(value.role) && isUser(value);
}

function isTranslation(value: unknown): value is Translation {
  return isRecord(value) && isId(value.id) && typeof value.text === "string";
}

export function isEntry(value: unknown): value is Entry {
  return parseEntry(value) !== null;
}

function isProposalReview(value: unknown): value is ProposalReview {
  return isRecord(value) && isId(value.reviewerId) && typeof value.name === "string"
    && (value.decision === "approve" || value.decision === "deny")
    && isNullableString(value.reason) && isNullableString(value.suggestion);
}

function isProposalStatus(value: unknown): value is ProposalStatus {
  return value === "open" || value === "applied" || value === "closed";
}

export function isProposal(value: unknown): value is Proposal {
  if (!isRecord(value) || !isId(value.id) || !isId(value.author_id) || typeof value.author_name !== "string"
    || !isVersion(value.version) || !isProposalStatus(value.status) || typeof value.created_at !== "string"
    || !isNullableString(value.resolved_at) || !isNullableString(value.closure_reason) || !isCount(value.approvals)
    || !Array.isArray(value.reviews) || !value.reviews.every(isProposalReview) || !isRecord(value.payload)) return false;

  const { operation, payload } = value;
  if (operation === "create_entry") {
    return value.entry_id === null && value.base_version === null && value.base === null && typeof payload.word === "string"
      && Array.isArray(payload.translations) && payload.translations.every(isTranslation);
  }
  if (!isId(value.entry_id) || !isVersion(value.base_version) || !isEntry(value.base)
    || value.entry_id !== value.base.id || value.base_version !== value.base.version) return false;
  if (operation === "update_word") return typeof payload.word === "string";
  if (operation === "add_translation") return isTranslation(payload.translation);
  return operation === "update_translation" && isId(payload.translationId) && typeof payload.text === "string";
}

function isPage<T>(value: unknown, isItem: (item: unknown) => item is T): value is Page<T> {
  return isRecord(value) && Array.isArray(value.items) && value.items.every(isItem)
    && (value.nextOffset === null || isVersion(value.nextOffset));
}

function isProposalMutation(value: unknown): value is ProposalMutation {
  return isRecord(value) && isId(value.id) && isVersion(value.version) && value.status === "open";
}

function isOk(value: unknown): value is Acknowledgement {
  return isRecord(value) && value.ok === true;
}

function isStatus(value: unknown): value is { status: ProposalStatus } {
  return isRecord(value) && isProposalStatus(value.status);
}

async function validated<T>(send: SendRequest, validate: (value: unknown) => value is T, timing?: RequestTiming): Promise<T> {
  const value = await readJson(send, timing);
  if (!validate(value)) throw new Error(connectionError);
  return value;
}

function proposalParams(id: string) {
  return { ...dictionaryParams, proposalId: encodeURIComponent(id) };
}

export const api = {
  getAccount(signal?: AbortSignal) {
    return validated(options => dictionary.me.$get({ param: dictionaryParams }, options), isAccount, { signal });
  },
  join(signal?: AbortSignal) {
    return validated(({ init }) => dictionary.join.$post({ param: dictionaryParams }, { init: { ...init, ...emptyJson } }),
      isOk, { signal });
  },
  logout(signal?: AbortSignal) {
    return validated(({ init }) => rpc.api.auth.logout.$post(undefined, { init: { ...init, ...emptyJson } }), isOk, { signal });
  },
  getEntry(id: string, signal?: AbortSignal) {
    const param = { ...dictionaryParams, entryId: encodeURIComponent(id) };
    return validated(options => dictionary.entries[":entryId"].$get({ param }, options), isEntry, { signal });
  },
  getChanges(since: number, until: number | undefined, signal?: AbortSignal) {
    const query = { since: String(since), until: until === undefined ? undefined : String(until) };
    return readJson(options => dictionary.changes.$get({ param: dictionaryParams, query }, options), { signal, timeoutMs: 10_000 });
  },
  listProposals(mode: ProposalMode, offset: number, signal?: AbortSignal) {
    const query = { offset: String(offset), mine: mode === "mine" ? "1" : undefined };
    return validated(options => dictionary.proposals.$get({ param: dictionaryParams, query }, options),
      (value): value is ProposalPage => isPage(value, isProposal), { signal });
  },
  getProposal(id: string, signal?: AbortSignal) {
    const param = proposalParams(id);
    return validated(options => proposal.$get({ param }, options), isProposal, { signal });
  },
  createProposal(change: ChangeInput) {
    return validated(options => dictionary.proposals.$post({ param: dictionaryParams, json: change }, options), isProposalMutation);
  },
  updateProposal(id: string, version: number, change: ChangeInput) {
    const param = proposalParams(id);
    const json = { ...change, version };
    return validated(options => proposal.$patch({ param, json }, options), isProposalMutation);
  },
  publish(change: ChangeInput) {
    return validated(options => dictionary.edits.$post({ param: dictionaryParams, json: change }, options), isOk);
  },
  review(id: string, input: ReviewInput) {
    const param = proposalParams(id);
    return validated(options => proposal.review.$post({ param, json: input }, options), isStatus);
  },
  close(id: string, input: CloseInput) {
    const param = proposalParams(id);
    return validated(options => proposal.close.$post({ param, json: input }, options), isStatus);
  },
  async getPendingCount(signal?: AbortSignal): Promise<number> {
    const response = await readJson(options => dictionary.proposals.count.$get({ param: dictionaryParams }, options), { signal });
    if (!isRecord(response) || !isCount(response.count)) throw new Error(connectionError);
    return response.count;
  },
  listMembers(offset: number, signal?: AbortSignal) {
    const query = { offset: String(offset) };
    return validated(options => dictionary.members.$get({ param: dictionaryParams, query }, options),
      (value): value is MemberPage => isPage(value, isMember), { signal });
  },
  setRole(id: string, role: MemberRoleInput) {
    const param = { ...dictionaryParams, memberId: encodeURIComponent(id) };
    return validated(options => member.$patch({ param, json: { role } }, options), isOk);
  },
};
