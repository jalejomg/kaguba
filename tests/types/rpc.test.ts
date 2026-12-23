import type { hc, InferRequestType, InferResponseType } from "hono/client";
import type { AppType } from "../../backend/app.ts";

type Client = ReturnType<typeof hc<AppType>>;
type Dictionary = Client["api"]["dictionaries"][":dictionaryId"];
type Proposal = Dictionary["proposals"][":proposalId"];
type Equal<Left, Right> = (<T>() => T extends Left ? 1 : 2) extends
  (<T>() => T extends Right ? 1 : 2) ? true : false;
type Assert<T extends true> = T;

type Created = InferResponseType<Dictionary["proposals"]["$post"], 201>;
type CreatedId = Assert<Created["id"] extends string ? true : false>;
type CreatedVersion = Assert<Equal<Created["version"], number>>;
type CreatedStatus = Assert<Equal<Created["status"], "open">>;
type Conflict = Assert<Equal<InferResponseType<Proposal["review"]["$post"], 409>, { error: string }>>;
type LoginLimit = Assert<Equal<InferResponseType<Client["api"]["auth"]["login"]["$get"], 429>, string>>;
type ProposalLimit = Assert<Equal<InferResponseType<Dictionary["proposals"]["$post"], 429>, { error: string }>>;
type ReviewLimit = Assert<Equal<InferResponseType<Proposal["review"]["$post"], 429>, { error: string }>>;
type Reviewed = Assert<Equal<InferResponseType<Proposal["review"]["$post"], 200>,
  { status: "open" | "applied" | "closed" } | null>>;
type Account = Assert<Equal<InferResponseType<Dictionary["me"]["$get"], 200>["joined"], boolean>>;
type Sync = Assert<Equal<InferResponseType<Dictionary["changes"]["$get"], 200>["head"], number>>;
type List = Assert<Equal<InferResponseType<Dictionary["proposals"]["$get"], 200>["nextOffset"], number | null>>;
type NewEntryProposal = Extract<InferResponseType<Proposal["$get"], 200>, { operation: "create_entry" }>;
type NewEntryWord = Assert<Equal<NewEntryProposal["payload"]["word"], string>>;
type Platform = Client["api"]["platform"];
type PublicPairHasSlug = Assert<Equal<InferResponseType<Platform["catalog"]["$get"], 200>["items"][number]["slug"], string>>;
type PlatformSession = Assert<Equal<InferResponseType<Platform["me"]["$get"], 200>["superAdmin"], boolean>>;
type ReviewDecision = Assert<Equal<InferRequestType<Proposal["review"]["$post"]>["json"]["decision"], "approve" | "deny">>;

function requestContracts(client: Client) {
  const dictionary = client.api.dictionaries[":dictionaryId"];
  const proposals = dictionary.proposals;
  const proposal = proposals[":proposalId"];
  const param = { dictionaryId: "kogui-es" };
  const detail = { ...param, proposalId: "proposal" };

  void client.api.auth.login.$get({ query: { dictionary: param.dictionaryId } });
  void client.api.auth.login.$get({query:{returnTo:"/mis-solicitudes"}});
  void client.api.platform.requests.$post({json:{primary:{kind:"registered",id:"kogui"},
    target:{kind:"new",name:"Propuesto",description:"Comunidad"},explanation:"Uso comunitario"}});
  void client.api.platform.admin.dictionaries[":id"].status.$patch({param:{id:"diccionario"},json:{status:"suspended"}});
  // @ts-expect-error Platform requests cannot name another user as the applicant.
  void client.api.platform.requests.$post({json:{primary:{kind:"registered",id:"kogui"},target:{kind:"registered",id:"en"},explanation:"Motivo",applicantId:"other"}});
  void dictionary.$get({ param });
  void dictionary.changes.$get({ param, query: { since: "12", until: "20" } });
  void proposals.$get({ param, query: { offset: "0", mine: "1" } });
  void proposal.$get({ param: detail });
  void proposals.$post({ param, json: { operation: "create_entry", word: "Ána" } });
  void proposal.$patch({ param: detail, json: {
    operation: "update_translation", entryId: "entry", translationId: "translation", text: "abuela", baseVersion: 2, version: 3,
  } });
  void proposal.review.$post({ param: detail, json: { version: 3, decision: "deny", reason: null } });
  void dictionary.members[":memberId"].$patch({ param: { ...param, memberId: "member" }, json: { role: "editor" } });

  // @ts-expect-error Dictionary parameters are required.
  void dictionary.me.$get({});
  // @ts-expect-error Proposal IDs are required for the detail route.
  void proposal.$get({ param });
  // @ts-expect-error Query revisions are strings on the HTTP wire.
  void dictionary.changes.$get({ param, query: { since: 12 } });
  // @ts-expect-error The sync route has no offset query parameter.
  void dictionary.changes.$get({ param, query: { offset: "12" } });
  // @ts-expect-error Proposal input requires an operation.
  void proposals.$post({ param, json: { word: "Ána" } });
  // @ts-expect-error Removing an entry is outside the API.
  void dictionary.edits.$post({ param, json: { operation: "delete_entry", entryId: "entry" } });
  // @ts-expect-error Updating a translation requires its ID.
  void proposals.$post({ param, json: { operation: "update_translation", entryId: "entry", baseVersion: 2, text: "abuela" } });
  // @ts-expect-error Proposal updates require the proposal version.
  void proposal.$patch({ param: detail, json: { operation: "create_entry", word: "Ána" } });
  // @ts-expect-error The API accepts approve and deny decisions.
  void proposal.review.$post({ param: detail, json: { version: 3, decision: "close" } });
  // @ts-expect-error Member role changes cannot assign an administrator.
  void dictionary.members[":memberId"].$patch({ param: { ...param, memberId: "member" }, json: { role: "admin" } });
  // @ts-expect-error There is no DELETE method on proposals.
  void proposal.$delete({ param: detail });
  // @ts-expect-error The client exposes only registered routes.
  void dictionary.unknown.$get({ param });
}
