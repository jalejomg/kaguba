import { hc, type ClientRequestOptions, type InferRequestType, type InferResponseType } from "hono/client";
import type { AppType } from "../../backend/app.ts";
import type { Entry, Role, Translation, User } from "../../backend/types.ts";
import { parseEntry } from "../features/dictionary/core.mts";

export const DICTIONARY_ID = "kogui-es";
export const LOGIN_URL = `/api/auth/login?dictionary=${DICTIONARY_ID}`;

const rpc = hc<AppType>("/");
const dictionary = rpc.api.dictionaries[":dictionaryId"];

const proposal = dictionary.proposals[":proposalId"];
const member = dictionary.members[":memberId"];
const vocabulary = dictionary.vocabulary;
const importJob = vocabulary.imports[":jobId"];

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
export type VocabularySource = InferResponseType<typeof vocabulary.sources.$get, 200>["items"][number];
export type VocabularyWord = InferResponseType<typeof vocabulary.words.$get, 200>["items"][number];
export type VocabularyImport = InferResponseType<typeof importJob.$post, 200>;
export type VocabularySelection = InferRequestType<typeof vocabulary.imports.$post>["json"];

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
  readonly conflict?: PairConflict;

  constructor(status: number, message: string, conflict?: PairConflict) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.conflict = conflict;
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
      throw new ApiError(response.status,message,isRecord(data) && isPairConflict(data.conflict) ? data.conflict : undefined);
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

type CursorPage<T> = { items: T[]; next: string | null };
type VocabularyJobs = InferResponseType<typeof vocabulary.imports.$get, 200>;

function isCursorPage<T>(value: unknown, item: (value: unknown) => value is T,
  cursor: (value: unknown) => boolean): value is CursorPage<T> {
  return isRecord(value) && Array.isArray(value.items) && value.items.length <= 30 && value.items.every(item)
    && (value.next === null || cursor(value.next));
}

function isVocabularySource(value: unknown): value is VocabularySource {
  return isRecord(value) && isId(value.id) && typeof value.name === "string";
}

function isVocabularyWord(value: unknown): value is VocabularyWord {
  return isRecord(value) && isVersion(value.id) && isSpelling(value.word);
}

function isSpelling(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 400;
}

function isVocabularyImport(value: unknown): value is VocabularyImport {
  return isRecord(value) && isId(value.id) && isId(value.sourceId) && typeof value.sourceName === "string"
    && isCount(value.sourceRevision) && isCount(value.cursor) && isCount(value.imported) && isCount(value.skipped)
    && typeof value.complete === "boolean";
}

function isVocabularyJobs(value: unknown): value is VocabularyJobs {
  return isRecord(value) && Array.isArray(value.recent) && value.recent.length <= 10
    && value.recent.every(item => isVocabularyImport(item) && item.complete)
    && isCursorPage(value, isVocabularyImport, isId) && value.items.every(item => !item.complete);
}

async function validated<T>(send: SendRequest, validate: (value: unknown) => value is T, timing?: RequestTiming): Promise<T> {
  const value = await readJson(send, timing);
  if (!validate(value)) throw new Error(connectionError);
  return value;
}

export function createDictionaryApi(dictionaryId: string) {
  const dictionaryParams = {dictionaryId:encodeURIComponent(dictionaryId)};
  const proposalParams = (id:string) => ({...dictionaryParams,proposalId:encodeURIComponent(id)});
  return {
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
    vocabularySources(after?: string, signal?: AbortSignal) {
      return validated(options => vocabulary.sources.$get({ param: dictionaryParams, query: { after } }, options),
        (value): value is CursorPage<VocabularySource> => isCursorPage(value, isVocabularySource, isId), { signal });
    },
    vocabularyWords(source: string, term: string, after?: string, signal?: AbortSignal) {
      return validated(options => vocabulary.words.$get({ param: dictionaryParams, query: { source, q: term, after } }, options),
        (value): value is CursorPage<VocabularyWord> => isCursorPage(value, isVocabularyWord, isSpelling), { signal });
    },
    vocabularyImports(after?: string, signal?: AbortSignal) {
      return validated(options => vocabulary.imports.$get({ param: dictionaryParams, query: { after } }, options),
        isVocabularyJobs, { signal });
    },
    startVocabularyImport(json: VocabularySelection, signal?: AbortSignal) {
      return validated(options => vocabulary.imports.$post({ param: dictionaryParams, json }, options),
        isVocabularyImport, { signal });
    },
    advanceVocabularyImport(id: string, cursor: number, signal?: AbortSignal) {
      const param = { ...dictionaryParams, jobId: encodeURIComponent(id) };
      return validated(options => importJob.$post({ param, json: { cursor } }, options), isVocabularyImport, { signal });
    },
  };
}

export const api = createDictionaryApi(DICTIONARY_ID);

const platform = rpc.api.platform;
const admin = platform.admin;
const managedDictionary = admin.dictionaries[":id"];
const decision = admin.requests[":requestId"].decision;
export type PlatformAccount = InferResponseType<typeof platform.me.$get,200>;
export type CatalogDictionary = InferResponseType<typeof platform.catalog[":slug"]["$get"],200>;
export type Language = InferResponseType<typeof platform.languages.$get,200>["items"][number];
export type DictionaryRequest = InferResponseType<typeof platform.requests.$get,200>["items"][number];
export type ManagedRequest = InferResponseType<typeof admin.requests.$get,200>["items"][number];
export type ManagedDictionary = InferResponseType<typeof admin.dictionaries.$get,200>["items"][number];
export type AuditEvent = InferResponseType<typeof admin.audit.$get,200>["items"][number];
export type RequestInput = InferRequestType<typeof platform.requests.$post>["json"];
export type LanguageChoice = RequestInput["primary"];
export type DecisionInput = InferRequestType<typeof decision.$post>["json"];
export type ResolutionInput = NonNullable<Extract<DecisionInput,{decision:"approve"}>["primary"]>;
export type DictionaryCreateInput = InferRequestType<typeof admin.dictionaries.$post>["json"];
export type LanguageInput = InferRequestType<typeof admin.languages.$post>["json"];
export type PairConflict = {kind:"existing";slug:string} | {kind:"pending"|"suspended"};

function isSlug(input:unknown):input is string {
  return typeof input==="string" && input.length<=80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input);
}
function isPairConflict(value:unknown):value is PairConflict {
  return isRecord(value) && (value.kind === "existing" ? isSlug(value.slug) : value.kind==="pending" || value.kind==="suspended");
}
export function isCatalog(value:unknown):value is CatalogDictionary {
  return isRecord(value) && isId(value.id) && isSlug(value.slug) && typeof value.name==="string"
    && isId(value.primaryId) && typeof value.primaryName==="string" && isId(value.targetId) && typeof value.targetName==="string";
}
function isPlatformAccount(value:unknown):value is PlatformAccount {
  return isRecord(value) && (value.user===null || isUser(value.user)) && typeof value.superAdmin==="boolean"
    && typeof value.loginConfigured==="boolean" && (value.user!==null || !value.superAdmin);
}
function isLanguage(value:unknown):value is Language {
  return isRecord(value) && isId(value.id) && typeof value.name==="string"
    && isNullableString(value.code) && isNullableString(value.description);
}
function isDictionaryRequest(value:unknown):value is DictionaryRequest {
  return isRecord(value) && isId(value.id) && (value.primaryId===null || isId(value.primaryId))
    && (value.targetId===null || isId(value.targetId)) && typeof value.primaryName==="string" && typeof value.targetName==="string"
    && isNullableString(value.primaryDescription) && isNullableString(value.targetDescription) && typeof value.explanation==="string"
    && (value.status==="pending" || value.status==="approved" || value.status==="rejected") && isNullableString(value.reason)
    && (value.slug===null || isSlug(value.slug)) && isNullableString(value.decidedAt) && typeof value.createdAt==="string";
}
function isManagedRequest(value:unknown):value is ManagedRequest {
  return isRecord(value) && isId(value.applicantId) && typeof value.applicantName==="string"
    && isNullableString(value.applicantEmail) && isNullableString(value.whatsapp) && isDictionaryRequest(value);
}
function isManagedDictionary(value:unknown):value is ManagedDictionary {
  return isRecord(value) && (value.status==="active" || value.status==="suspended")
    && (value.adminId===null || isId(value.adminId)) && isNullableString(value.adminName) && isCatalog(value);
}
function isAuditEvent(value:unknown):value is AuditEvent {
  if (!isRecord(value) || !isId(value.id) || !isId(value.actorId) || !isId(value.targetId)
    || typeof value.action!=="string" || typeof value.details!=="string" || typeof value.createdAt!=="string") return false;
  try { return isRecord(JSON.parse(value.details)); } catch { return false; }
}
function isIdentifier(value:unknown):value is {id:string} {
  return isRecord(value) && isId(value.id);
}
const paged = <T>(validate: (value:unknown)=>value is T) => (value:unknown):value is Page<T> => isPage(value,validate);

export function loginUrl(returnTo:string,dictionaryId?:string) {
  const params = new URLSearchParams({returnTo});
  if (dictionaryId) params.set("dictionary",dictionaryId);
  return "/api/auth/login?"+params;
}
export const platformApi = {
  session(signal?:AbortSignal) {
    return validated(options=>platform.me.$get(undefined,options),isPlatformAccount,{signal});
  },
  catalog(offset:number,signal?:AbortSignal,q?:string) {
    return validated(options=>platform.catalog.$get({query:{offset:String(offset),q}},options),paged(isCatalog),{signal});
  },
  dictionary(slug:string,signal?:AbortSignal) {
    return validated(options=>platform.catalog[":slug"].$get({param:{slug:encodeURIComponent(slug)}},options),isCatalog,{signal});
  },
  languages(offset:number,signal?:AbortSignal) {
    return validated(options=>platform.languages.$get({query:{offset:String(offset)}},options),paged(isLanguage),{signal});
  },
  submit(json:RequestInput) {
    return validated(options=>platform.requests.$post({json},options),isIdentifier);
  },
  requests(offset:number,signal?:AbortSignal) {
    return validated(options=>platform.requests.$get({query:{offset:String(offset)}},options),paged(isDictionaryRequest),{signal});
  },
  adminRequests(status:DictionaryRequest["status"],offset:number,signal?:AbortSignal) {
    return validated(options=>admin.requests.$get({query:{offset:String(offset),status}},options),paged(isManagedRequest),{signal});
  },
  decide(id:string,json:DecisionInput) {
    return validated(options=>decision.$post({param:{requestId:encodeURIComponent(id)},json},options),
      (value):value is {status:"approved";slug:string}|{status:"rejected";slug:null} =>
        isRecord(value) && (value.status==="approved" ? isSlug(value.slug) : value.status==="rejected" && value.slug===null));
  },
  adminDictionaries(offset:number,signal?:AbortSignal) {
    return validated(options=>admin.dictionaries.$get({query:{offset:String(offset)}},options),paged(isManagedDictionary),{signal});
  },
  createDictionary(json:DictionaryCreateInput) {
    return validated(options=>admin.dictionaries.$post({json},options),
      (value):value is {id:string;slug:string}=>isRecord(value) && isId(value.id) && isSlug(value.slug));
  },
  transfer(id:string,email:string) {
    return validated(options=>managedDictionary.transfer.$post({param:{id:encodeURIComponent(id)},json:{email}},options),isOk);
  },
  lifecycle(id:string,status:ManagedDictionary["status"]) {
    return validated(options=>managedDictionary.status.$patch({param:{id:encodeURIComponent(id)},json:{status}},options),isOk);
  },
  addLanguage(json:LanguageInput) {
    return validated(options=>admin.languages.$post({json},options),isIdentifier);
  },
  updateLanguage({id,...json}:LanguageInput) {
    return validated(options=>admin.languages[":id"].$patch({param:{id:encodeURIComponent(id)},json},options),isIdentifier);
  },
  audit(offset:number,signal?:AbortSignal) {
    return validated(options=>admin.audit.$get({query:{offset:String(offset)}},options),paged(isAuditEvent),{signal});
  },
};
