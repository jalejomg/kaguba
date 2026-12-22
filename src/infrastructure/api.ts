import type { Entry, Role, Translation, User } from "../../backend/types.ts";
import { parseEntry } from "../features/dictionary/core.mts";

export const DICTIONARY_ID = "kogui-es";
const dictionaryPath = `/api/dictionaries/${DICTIONARY_ID}`;
export const LOGIN_URL = `/api/auth/login?dictionary=${DICTIONARY_ID}`;

export type { Entry, Role, Translation, User };

export interface Account {
  user: User | null;
  role: Role;
  joined: boolean;
  loginConfigured: boolean;
}

export interface Member extends User {
  role: Exclude<Role, "anonymous">;
}

interface EntryReference {
  entryId: string;
  baseVersion: number;
}

export type ChangeInput =
  | { operation: "create_entry"; word: string; translations: string[] }
  | (EntryReference & { operation: "update_word"; word: string })
  | (EntryReference & { operation: "add_translation"; text: string })
  | (EntryReference & { operation: "update_translation"; translationId: string; text: string });

export type ProposalStatus = "open" | "applied" | "closed";
export type ProposalMode = "mine" | "review";
export type ReviewDecision = "approve" | "deny";

export interface ProposalReview {
  reviewerId: string;
  name: string;
  decision: ReviewDecision;
  reason: string | null;
  suggestion: string | null;
}

interface ProposalSummary {
  id: string;
  author_id: string;
  author_name: string;
  version: number;
  status: ProposalStatus;
  created_at: string;
  resolved_at: string | null;
  closure_reason: string | null;
  approvals: number;
  reviews: ProposalReview[];
}

interface ProposalReference {
  entry_id: string;
  base_version: number;
  base: Entry;
}

export type Proposal = ProposalSummary & (
  | { operation: "create_entry"; entry_id: null; base_version: null; base: null; payload: { word: string; translations: Translation[] } }
  | (ProposalReference & { operation: "update_word"; payload: { word: string } })
  | (ProposalReference & { operation: "add_translation"; payload: { translation: Translation } })
  | (ProposalReference & { operation: "update_translation"; payload: { translationId: string; text: string } })
);

export interface Page<T> {
  items: T[];
  nextOffset: number | null;
}

interface ProposalMutation {
  id: string;
  version: number;
  status: "open";
}

interface ReviewInput {
  version: number;
  decision: ReviewDecision;
  reason?: string;
  suggestion?: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH";
  body?: object;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const connectionError = "No se pudo conectar al servicio.";
const requestError = "No se pudo completar la solicitud.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function requestJson(path: string, options: RequestOptions = {}): Promise<unknown> {
  const { method = "GET", body, signal, timeoutMs = 12_000 } = options;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(path, {
      method,
      signal: controller.signal,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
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

function isOk(value: unknown): value is { ok: true } {
  return isRecord(value) && value.ok === true;
}

function isStatus(value: unknown): value is { status: ProposalStatus } {
  return isRecord(value) && isProposalStatus(value.status);
}

async function validated<T>(path: string, validate: (value: unknown) => value is T, options?: RequestOptions): Promise<T> {
  const value = await requestJson(path, options);
  if (!validate(value)) throw new Error(connectionError);
  return value;
}

function proposalPath(id: string) {
  return `${dictionaryPath}/proposals/${encodeURIComponent(id)}`;
}

export const api = {
  getAccount(signal?: AbortSignal) {
    return validated(`${dictionaryPath}/me`, isAccount, { signal });
  },
  join(signal?: AbortSignal) {
    return validated(`${dictionaryPath}/join`, isOk, { method: "POST", body: {}, signal });
  },
  logout(signal?: AbortSignal) {
    return validated("/api/auth/logout", isOk, { method: "POST", body: {}, signal });
  },
  getEntry(id: string, signal?: AbortSignal) {
    return validated(`${dictionaryPath}/entries/${encodeURIComponent(id)}`, isEntry, { signal });
  },
  getChanges(since: number, until: number | undefined, signal?: AbortSignal) {
    const query = `?since=${since}${until === undefined ? "" : `&until=${until}`}`;
    return requestJson(`${dictionaryPath}/changes${query}`, { signal, timeoutMs: 10_000 });
  },
  listProposals(mode: ProposalMode, offset: number, signal?: AbortSignal) {
    const query = `?offset=${offset}${mode === "mine" ? "&mine=1" : ""}`;
    return validated(`${dictionaryPath}/proposals${query}`, (value): value is Page<Proposal> => isPage(value, isProposal), { signal });
  },
  getProposal(id: string, signal?: AbortSignal) {
    return validated(proposalPath(id), isProposal, { signal });
  },
  createProposal(change: ChangeInput) {
    return validated(`${dictionaryPath}/proposals`, isProposalMutation, { method: "POST", body: change });
  },
  updateProposal(id: string, version: number, change: ChangeInput) {
    return validated(proposalPath(id), isProposalMutation, { method: "PATCH", body: { ...change, version } });
  },
  publish(change: ChangeInput) {
    return validated(`${dictionaryPath}/edits`, isOk, { method: "POST", body: change });
  },
  review(id: string, input: ReviewInput) {
    return validated(`${proposalPath(id)}/review`, isStatus, { method: "POST", body: input });
  },
  close(id: string, input: { version: number; reason?: string }) {
    return validated(`${proposalPath(id)}/close`, isStatus, { method: "POST", body: input });
  },
  async getPendingCount(signal?: AbortSignal): Promise<number> {
    const response = await requestJson(`${dictionaryPath}/proposals/count`, { signal });
    if (!isRecord(response) || !isCount(response.count)) throw new Error(connectionError);
    return response.count;
  },
  listMembers(offset: number, signal?: AbortSignal) {
    return validated(`${dictionaryPath}/members?offset=${offset}`, (value): value is Page<Member> => isPage(value, isMember), { signal });
  },
  setRole(id: string, role: "reader" | "editor") {
    return validated(`${dictionaryPath}/members/${encodeURIComponent(id)}`, isOk, { method: "PATCH", body: { role } });
  },
};
