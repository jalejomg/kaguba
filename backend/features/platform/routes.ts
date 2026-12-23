import { Hono, type MiddlewareHandler } from "hono";
import { getUser, rateLimit } from "../../auth.js";
import type { ApiEnv } from "../../http/context.js";
import { requireSession } from "../../http/middleware.js";
import { apiJsonHeaders, routeNotFound } from "../../http/responses.js";
import { queryParams, validatedJson } from "../../http/validation.js";
import { HttpError } from "../../shared/errors.js";
import { queryInt,text } from "../../shared/validation.js";
import { auditLog, DictionaryPairConflict, directCreate, isSuperAdmin, registerLanguage, setLifecycle, transfer, updateLanguage } from "./administration.js";
import { catalog, dictionaryBySlug, languages, managedDictionaries, type DictionaryStatus } from "./catalog.js";
import { decide, mine, pending, submit } from "./requests.js";
import { decisionInput, directInput, identifier, languageFields, newLanguage, requestInput, validSlug, verifiedEmail,
  type CreateInput, type DecisionInput, type LanguageInput, type LanguageUpdate, type RequestInput } from "./validation.js";

const offsetQuery = queryParams<{offset?:string}>();
const readOffset = (query: URLSearchParams) => queryInt(query.get("offset"),0,10_000);
const requireSuperAdmin:MiddlewareHandler<ApiEnv> = async (c,next) => {
  if (!await isSuperAdmin(c.env.DB,c.var.user.id)) throw new HttpError(403,"Esta sección requiere permiso de administración de Kaugian.");
  await next();
};
function writeLimit(action:string,max:number):MiddlewareHandler<ApiEnv> {
  return async (c,next) => {
    if (!await rateLimit(c.env,"platform:"+action+":"+c.var.user.id,max,3600))
      throw new HttpError(429,"Demasiadas solicitudes. Inténtalo más tarde.");
    await next();
  };
}
const requestBody = validatedJson<RequestInput,ReturnType<typeof requestInput>>(requestInput);
const decisionBody = validatedJson<DecisionInput,ReturnType<typeof decisionInput>>(decisionInput);
const directBody = validatedJson<CreateInput,ReturnType<typeof directInput>>(directInput);
const languageBody = validatedJson<LanguageInput,ReturnType<typeof newLanguage>>(newLanguage);
const languageUpdate = validatedJson<LanguageUpdate,ReturnType<typeof languageFields>>(languageFields);
const transferBody = validatedJson<{email:string},{email:string}>(body=>({email:verifiedEmail(body.email)}));
const lifecycleBody = validatedJson<{status:DictionaryStatus},{status:DictionaryStatus}>(body=>{
  if(body.status!=="active" && body.status!=="suspended") throw new HttpError(400,"Estado no válido.");
  return {status:body.status};
});

const adminRoutes = new Hono<ApiEnv>()
  .use(requireSession,requireSuperAdmin)
  .get("/requests",queryParams<{offset?:string;status?:"pending"|"approved"|"rejected"}>(),async c=>{
    const query=c.req.valid("query"), status=query.get("status")??"pending";
    if(status!=="pending" && status!=="approved" && status!=="rejected") throw new HttpError(400,"Estado no válido.");
    return c.json(await pending(c.env.DB,readOffset(query),status),200,apiJsonHeaders);
  })
  .post("/requests/:requestId/decision",writeLimit("admin",90),decisionBody,async c=>
    c.json(await decide(c.env.DB,c.var.user,identifier(c.req.param("requestId"),"Identificador"),c.req.valid("json")),200,apiJsonHeaders))
  .get("/dictionaries",offsetQuery,async c=>c.json(await managedDictionaries(c.env.DB,readOffset(c.req.valid("query"))),200,apiJsonHeaders))
  .post("/dictionaries",writeLimit("admin",90),directBody,async c=>
    c.json(await directCreate(c.env.DB,c.var.user,c.req.valid("json")),201,apiJsonHeaders))
  .post("/dictionaries/:id/transfer",writeLimit("admin",90),transferBody,async c=>
    c.json(await transfer(c.env.DB,c.var.user,identifier(c.req.param("id"),"Diccionario"),c.req.valid("json").email),200,apiJsonHeaders))
  .patch("/dictionaries/:id/status",writeLimit("admin",90),lifecycleBody,async c=>
    c.json(await setLifecycle(c.env.DB,c.var.user,identifier(c.req.param("id"),"Diccionario"),c.req.valid("json").status),200,apiJsonHeaders))
  .post("/languages",writeLimit("admin",90),languageBody,async c=>
    c.json(await registerLanguage(c.env.DB,c.var.user,c.req.valid("json")),201,apiJsonHeaders))
  .patch("/languages/:id",writeLimit("admin",90),languageUpdate,async c=>
    c.json(await updateLanguage(c.env.DB,c.var.user,identifier(c.req.param("id"),"Idioma"),c.req.valid("json")),200,apiJsonHeaders))
  .get("/audit",offsetQuery,async c=>c.json(await auditLog(c.env.DB,readOffset(c.req.valid("query"))),200,apiJsonHeaders));

export const platformRoutes = new Hono<ApiEnv>()
  .use(async (c,next)=>{
    if(c.req.raw.method==="HEAD") return routeNotFound();
    await next();
  })
  .onError((e,c)=>{
    if (e instanceof DictionaryPairConflict) return c.json({error:e.message,conflict:e.conflict},409,apiJsonHeaders);
    throw e;
  })
  .get("/me",async c=>{
    const user=await getUser(c.req.raw,c.env);
    return c.json({user,superAdmin:user?await isSuperAdmin(c.env.DB,user.id):false,
      loginConfigured:!!(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET)},200,apiJsonHeaders);
  })
  .get("/catalog",queryParams<{offset?:string;q?:string}>(),async c=>{
    const query=c.req.valid("query");
    return c.json(await catalog(c.env.DB,readOffset(query),text(query.get("q"),70,"La búsqueda",true)),200,apiJsonHeaders);
  })
  .get("/catalog/:slug",async c=>{
    const slug=c.req.param("slug");
    if(!validSlug(slug)) throw new HttpError(404,"Diccionario no encontrado.");
    return c.json(await dictionaryBySlug(c.env.DB,slug),200,apiJsonHeaders);
  })
  .get("/languages",offsetQuery,async c=>c.json(await languages(c.env.DB,readOffset(c.req.valid("query"))),200,apiJsonHeaders))
  .get("/requests",requireSession,offsetQuery,async c=>c.json(await mine(c.env.DB,c.var.user,readOffset(c.req.valid("query"))),200,apiJsonHeaders))
  .post("/requests",requireSession,writeLimit("request",8),requestBody,async c=>
    c.json(await submit(c.env.DB,c.var.user,c.req.valid("json")),201,apiJsonHeaders))
  .route("/admin",adminRoutes);
