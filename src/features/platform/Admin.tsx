import type { ComponentChildren, JSX } from "preact";
import { useState } from "preact/hooks";
import { loginUrl, platformApi, type DictionaryRequest, type Language, type LanguageInput, type ManagedDictionary,
  type ManagedRequest, type PlatformAccount, type ResolutionInput } from "../../infrastructure/api";
import { errorMessage } from "../contributions/model";
import { Pagination, RequestCard, requestStatuses } from "./Requests";
import { readLanguages, useResource } from "./resources";

const sections = ["Solicitudes","Diccionarios","Idiomas","Historial"] as const;
type Section = typeof sections[number];
const statusLabel={active:"Activo",suspended:"Suspendido"};
const actions:Record<string,string>={
  bootstrap:"Activación de administración de plataforma",
  "request.approve":"Solicitud aprobada","request.reject":"Solicitud rechazada","language.register":"Idioma registrado",
  "language.update":"Idioma actualizado","dictionary.create":"Diccionario creado","dictionary.transfer":"Administración transferida",
  "dictionary.suspend":"Diccionario suspendido","dictionary.restore":"Diccionario restaurado",
};

function string(form:FormData,key:string){return String(form.get(key)??"");}
function AdminForm({children,label,submit}:{children:ComponentChildren;label:string;submit:(form:FormData)=>Promise<void>}) {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function save(event:JSX.TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy)return;
    const values=new FormData(event.currentTarget);
    setBusy(true);setMessage("");
    try {await submit(values);setMessage("Guardado.");}
    catch(error){setMessage(errorMessage(error));}
    finally{setBusy(false);}
  }
  return <form class="field-list admin-form" onSubmit={save}>
    {children}
    <div><button class="suggestion-button primary-action" type="submit" disabled={busy}>{busy?"Guardando…":label}</button></div>
    {message && <p role="status">{message}</p>}
  </form>;
}

function LanguageSelect({name,label,languages,defaultValue}:{name:string;label:string;languages:Language[];defaultValue?:string}) {
  return <label>{label}
    <select name={name} required defaultValue={defaultValue??""}>
      <option value="">Selecciona un idioma</option>
      {languages.map(language=><option key={language.id} value={language.id}>{language.name}{language.code?" ("+language.code+")":""}</option>)}
    </select>
  </label>;
}
function LanguageFields({prefix,initial,name}:{prefix:string;initial?:Language;name?:string}) {
  return <>
    <label>Identificador estable
      <input name={prefix+"Id"} required maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" readOnly={!!initial} value={initial?.id}/>
    </label>
    <label>Nombre<input name={prefix+"Name"} required maxLength={120} defaultValue={initial?.name??name??""}/></label>
    <label>Código (opcional)<input name={prefix+"Code"} maxLength={35} defaultValue={initial?.code??""}/></label>
    <label>Descripción<textarea name={prefix+"Description"} maxLength={2000} defaultValue={initial?.description??""}/></label>
  </>;
}
function languageFields(form:FormData,prefix:string):LanguageInput {
  return {id:string(form,prefix+"Id"),name:string(form,prefix+"Name"),code:string(form,prefix+"Code"),description:string(form,prefix+"Description")};
}
function Resolve({prefix,id,name,description,languages}:{prefix:string;id:string|null;name:string;description:string|null;languages:Language[]}) {
  const [mode,setMode]=useState<""|"registered"|"new">("");
  if(id)return <p>{name} · idioma registrado</p>;
  return <fieldset class="platform-field-group">
    <legend>{prefix==="primary"?"Idioma principal":"Idioma de traducción"} · {name}</legend>
    {description && <p>{description}</p>}
    <label>Resolución del idioma
      <select required value={mode} onChange={event=>setMode(event.currentTarget.value as typeof mode)} name={prefix+"Mode"}>
        <option value="">Selecciona la resolución</option><option value="registered">Usar un idioma registrado</option>
        <option value="new">Registrar como idioma nuevo</option>
      </select>
    </label>
    {mode==="registered" && <LanguageSelect name={prefix+"Registered"} label="Idioma registrado" languages={languages}/>}
    {mode==="new" && <LanguageFields prefix={prefix} name={name}/>}
  </fieldset>;
}
function resolve(form:FormData,prefix:string):ResolutionInput|undefined {
  const mode=string(form,prefix+"Mode");
  if (mode==="new") return {kind:"new",...languageFields(form,prefix)};
  if (mode==="registered") return {kind:"registered",id:string(form,prefix+"Registered")};
}

function ReviewRequest({item,languages,reload}:{item:ManagedRequest;languages:Language[];reload:()=>void}) {
  return <RequestCard request={item}>
    <p>{item.applicantName}{item.applicantEmail && <> · {item.applicantEmail}</>}</p>
    {item.whatsapp && <p><strong>WhatsApp</strong> · {item.whatsapp}</p>}
    {item.status==="pending" && <div class="platform-stack">
      <details class="admin-details">
        <summary>Preparar aprobación</summary>
        <AdminForm label="Aprobar y crear diccionario" submit={async form=>{
          await platformApi.decide(item.id,{decision:"approve",slug:string(form,"slug"),primary:resolve(form,"primary"),target:resolve(form,"target")});
          reload();
        }}>
          <Resolve prefix="primary" id={item.primaryId} name={item.primaryName} description={item.primaryDescription} languages={languages}/>
          <Resolve prefix="target" id={item.targetId} name={item.targetName} description={item.targetDescription} languages={languages}/>
          <label>Ruta permanente<input name="slug" required maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="kogui-en"/></label>
        </AdminForm>
      </details>
      <details class="admin-details">
        <summary>Rechazar solicitud</summary>
        <AdminForm label="Confirmar rechazo" submit={async form=>{
          await platformApi.decide(item.id,{decision:"reject",reason:string(form,"reason")});reload();
        }}><label>Motivo del rechazo<textarea name="reason" required maxLength={2000}/></label></AdminForm>
      </details>
    </div>}
  </RequestCard>;
}
function AdminRequests({languages,reloadLanguages}:{languages:Language[];reloadLanguages:()=>void}) {
  const [offset,setOffset]=useState(0);
  const [status,setStatus]=useState<DictionaryRequest["status"]>("pending");
  const page=useResource(signal=>platformApi.adminRequests(status,offset,signal),[status,offset]);
  return <>
    <label class="platform-filter">Estado
      <select value={status} onChange={event=>{setOffset(0);setStatus(event.currentTarget.value as typeof status);}}>
        {Object.entries(requestStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
    </label>
    <PageFeedback page={page}/>
    <div class="platform-stack">{page.data?.items.map(item=><ReviewRequest key={item.id} item={item} languages={languages}
      reload={()=>{page.reload();reloadLanguages();}}/>)}</div>
    {page.data && <Pagination offset={offset} next={page.data.nextOffset} onChange={setOffset}/>}
  </>;
}
function PageFeedback({page}:{page:{data:{items:unknown[]}|null;error:string}}) {
  if(page.error)return <p role="alert">{page.error}</p>;
  if(!page.data)return <p role="status">Cargando…</p>;
  if(!page.data.items.length)return <p>No hay elementos para mostrar.</p>;
  return null;
}
function DictionaryControls({item,reload}:{item:ManagedDictionary;reload:()=>void}) {
  return <article class="platform-card">
    <h2>{item.primaryName} / {item.targetName}</h2>
    <p>{statusLabel[item.status]} · {item.adminName??"Sin administrador"}</p>
    {item.status==="active" && <a href={"/"+item.slug}>Abrir diccionario</a>}
    <details class="admin-details"><summary>Transferir administración</summary>
      <AdminForm label="Confirmar transferencia" submit={async form=>{await platformApi.transfer(item.id,string(form,"email"));reload();}}>
        <label>Correo de la nueva cuenta administradora<input name="email" type="email" required maxLength={254}/></label>
      </AdminForm>
    </details>
    <details class="admin-details"><summary>{item.status==="active"?"Suspender diccionario":"Restaurar diccionario"}</summary>
      <AdminForm label={item.status==="active"?"Confirmar suspensión":"Confirmar restauración"} submit={async()=>{
        await platformApi.lifecycle(item.id,item.status==="active"?"suspended":"active");reload();
      }}>
        <p>{item.status==="active"?"La suspensión oculta el diccionario y pausa el acceso en línea.":"El diccionario volverá a estar disponible."}</p>
      </AdminForm>
    </details>
  </article>;
}
function AdminDictionaries({languages}:{languages:Language[]}) {
  const [offset,setOffset]=useState(0);
  const page=useResource(signal=>platformApi.adminDictionaries(offset,signal),[offset]);
  return <>
    <details class="platform-card admin-details"><summary>Crear diccionario</summary>
      <AdminForm label="Crear diccionario" submit={async form=>{
        await platformApi.createDictionary({slug:string(form,"slug"),primaryId:string(form,"primary"),targetId:string(form,"target"),
          adminEmail:string(form,"email")});page.reload();
      }}>
        <div class="platform-columns">
          <LanguageSelect name="primary" label="Idioma principal" languages={languages}/>
          <LanguageSelect name="target" label="Idioma de traducción" languages={languages}/>
        </div>
        <label>Ruta permanente<input name="slug" required maxLength={80} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="kogui-en"/></label>
        <label>Correo de la cuenta administradora<input name="email" type="email" required maxLength={254}/></label>
      </AdminForm>
    </details>
    <PageFeedback page={page}/>
    <div class="platform-grid">{page.data?.items.map(item=><DictionaryControls key={item.id} item={item} reload={page.reload}/>)}</div>
    {page.data && <Pagination offset={offset} next={page.data.nextOffset} onChange={setOffset}/>}
  </>;
}
function AdminLanguages({languages,reload}:{languages:Language[];reload:()=>void}) {
  return <>
    <details class="platform-card admin-details"><summary>Registrar un idioma</summary>
      <AdminForm label="Registrar idioma" submit={async form=>{await platformApi.addLanguage(languageFields(form,"new"));reload();}}>
        <LanguageFields prefix="new"/>
      </AdminForm>
    </details>
    <div class="platform-grid">{languages.map(language=><article key={language.id} class="platform-card">
      <h2>{language.name}</h2>
      <p>{language.id}{language.code && " · "+language.code}</p>
      {language.description && <p>{language.description}</p>}
      <details class="admin-details"><summary>Editar datos del idioma</summary>
        <AdminForm label="Guardar datos" submit={async form=>{await platformApi.updateLanguage(languageFields(form,"edit"));reload();}}>
          <LanguageFields prefix="edit" initial={language}/>
        </AdminForm>
      </details>
    </article>)}</div>
  </>;
}
function AdminAudit() {
  const [offset,setOffset]=useState(0);
  const page=useResource(signal=>platformApi.audit(offset,signal),[offset]);
  return <>
    <PageFeedback page={page}/>
    <div class="platform-stack">{page.data?.items.map(item=><article key={item.id} class="platform-card">
      <h2>{actions[item.action]??item.action}</h2>
      <p><time dateTime={item.createdAt}>{item.createdAt.slice(0,19).replace("T"," ")} UTC</time></p>
      <p>Cuenta · {item.actorId}</p><p>Registro · {item.targetId}</p>
      {item.details!=="{}" && <details><summary>Detalles</summary><pre>{JSON.stringify(JSON.parse(item.details),null,2)}</pre></details>}
    </article>)}</div>
    {page.data && <Pagination offset={offset} next={page.data.nextOffset} onChange={setOffset}/>}
  </>;
}
function Dashboard() {
  const [section,setSection]=useState<Section>("Solicitudes");
  const languages=useResource(readLanguages,[]);
  return <>
    <h1>Administración de Kaugian</h1>
    <nav class="platform-actions platform-tabs" aria-label="Secciones de administración">
      {sections.map(item=><button class="suggestion-button" type="button" key={item} aria-pressed={section===item} onClick={()=>setSection(item)}>{item}</button>)}
    </nav>
    {section==="Historial"?<AdminAudit/>:languages.data?(
      section==="Solicitudes"?<AdminRequests languages={languages.data} reloadLanguages={languages.reload}/>:
      section==="Diccionarios"?<AdminDictionaries languages={languages.data}/>:
      <AdminLanguages languages={languages.data} reload={languages.reload}/>
    ):languages.error?<p role="alert">{languages.error}</p>:<p role="status">Cargando idiomas…</p>}
  </>;
}
export function Admin({account}:{account:PlatformAccount|null}) {
  if(!account)return <p role="status">Consultando tu sesión…</p>;
  if(!account.user)return <><h1>Acceso restringido</h1><a class="suggestion-button" href={loginUrl("/admin")}>Entrar con Google</a></>;
  if(!account.superAdmin)return <><h1>Acceso restringido</h1><p>Tu cuenta no tiene acceso a esta sección.</p></>;
  return <Dashboard key={account.user.id}/>;
}
