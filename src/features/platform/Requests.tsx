import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { ApiError, loginUrl, platformApi, type DictionaryRequest, type Language, type LanguageChoice,
  type PairConflict, type PlatformAccount, type RequestInput } from "../../infrastructure/api";
import { errorMessage } from "../contributions/model";
import { ActionIcon } from "../../ui/ActionIcon";
import { readLanguages, useResource } from "./resources";

const storageKey = "kaugian:dictionary-request";
export const requestStatuses = {pending:"En revisión",approved:"Aprobada",rejected:"Rechazada"} as const;

function savedRequest():RequestInput|undefined {
  try {
    const value=JSON.parse(sessionStorage.getItem(storageKey)??"null") as RequestInput|null;
    if (value && typeof value.explanation==="string" &&
      [value.primary,value.target].every(choice=>choice && (choice.kind==="registered" || choice.kind==="new"))) return value;
  } catch { /* The optional browser draft is unavailable. */ }
}
function LanguageFields({prefix,label,languages,initial}:{prefix:string;label:string;languages:Language[];initial?:LanguageChoice}) {
  const [selection,setSelection]=useState(initial?.kind==="registered"?initial.id:initial?.kind==="new"?"__proposed__":"");
  return <fieldset class="platform-field-group">
    <legend>{label}</legend>
    <label> {label}
      <select name={prefix} required value={selection} onChange={event=>setSelection(event.currentTarget.value)}>
        <option value="">Selecciona un idioma</option>
        {languages.map(language=><option key={language.id} value={language.id}>{language.name}{language.code? " ("+language.code+")":""}</option>)}
        <option value="__proposed__">Proponer un idioma nuevo</option>
      </select>
    </label>
    {selection==="__proposed__" && <>
      <label>Nombre del idioma<input name={prefix+"Name"} required maxLength={120} defaultValue={initial?.kind==="new"?initial.name:""}/></label>
      <label>Información para identificarlo<textarea name={prefix+"Description"} required maxLength={2000}
        defaultValue={initial?.kind==="new"?initial.description:""}/></label>
    </>}
  </fieldset>;
}
function choice(form:FormData,prefix:string):LanguageChoice {
  const value=String(form.get(prefix)??"");
  return value==="__proposed__" ? {kind:"new",name:String(form.get(prefix+"Name")),description:String(form.get(prefix+"Description"))}
    : {kind:"registered",id:value};
}

export function RequestForm({account}:{account:PlatformAccount|null}) {
  const resources=useResource(readLanguages,[]);
  const [initial]=useState(savedRequest);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState("");
  const [done,setDone]=useState(false);
  const [conflict,setConflict]=useState<PairConflict>();
  useEffect(()=>{
    if(location.hash==="#solicitar") document.getElementById("solicitar")?.scrollIntoView();
  },[]);
  return <section id="solicitar" class="platform-section" aria-labelledby="request-title">
    <h2 id="request-title">Solicita un diccionario</h2>
    <p>Elige el idioma de las palabras y el de las traducciones. Puedes describir un idioma que todavía no esté registrado.</p>
    {resources.error && <p role="alert">{resources.error} <button class="suggestion-button" onClick={resources.reload}>Reintentar</button></p>}
    {!resources.data && !resources.error && <p role="status">Cargando idiomas…</p>}
    {done ? <p role="status">Solicitud enviada. Puedes consultar su estado en <a href="/mis-solicitudes">Mis solicitudes</a>.</p> :
      resources.data && <form class="platform-card field-list" onSubmit={async event=>{
        event.preventDefault();
        if(busy)return;
        const values=new FormData(event.currentTarget);
        const input={primary:choice(values,"primary"),target:choice(values,"target"),explanation:String(values.get("explanation")),whatsapp:String(values.get("whatsapp"))};
        if(!account?.user) {
          try {sessionStorage.setItem(storageKey,JSON.stringify(input));} catch { /* The browser may disable draft storage. */ }
          location.assign(loginUrl("/#solicitar"));
          return;
        }
        setBusy(true);setResult("");setConflict(undefined);
        try {
          await platformApi.submit(input);
          try {sessionStorage.removeItem(storageKey);} catch { /* Optional browser draft. */ }
          setDone(true);
        } catch(error) {
          setResult(errorMessage(error));
          if(error instanceof ApiError)setConflict(error.conflict);
        } finally{setBusy(false);}
      }}>
        <div class="platform-columns">
          <LanguageFields prefix="primary" label="Idioma principal" languages={resources.data} initial={initial?.primary}/>
          <LanguageFields prefix="target" label="Idioma de traducción" languages={resources.data} initial={initial?.target}/>
        </div>
        <label>Describe el motivo de tu solicitud e incluye detalles sobre los idiomas, especialmente si son poco conocidos.
          <textarea name="explanation" required maxLength={4000} rows={4} defaultValue={initial?.explanation??""}/>
        </label>
        <label>WhatsApp (opcional)
          <input name="whatsapp" type="text" maxLength={120} placeholder="Usuario o número con código de país" defaultValue={initial?.whatsapp??""} aria-describedby="request-contact"/>
        </label>
        <p class="platform-hint" id="request-contact">Puedes compartir tu contacto para que la persona responsable te consulte si surgen preguntas. Tu contacto es privado y no se enviarán mensajes automáticos.</p>
        {result && <p role="alert">{result}{conflict?.kind==="existing" && <> <a href={"/"+conflict.slug}>Abrir diccionario</a></>}</p>}
        <div><button class="suggestion-button primary-action" type="submit" disabled={busy || !account}>
          {busy?"Enviando…":account?.user?"Enviar solicitud":"Entrar con Google para enviar"}
        </button></div>
      </form>}
  </section>;
}

export function Pagination({offset,next,onChange,icons=false}:{
  offset:number;next:number|null;onChange:(offset:number)=>void;icons?:boolean;
}) {
  if (!offset && next===null) return null;
  return <nav aria-label="Páginas" class="platform-actions">
    {offset>0 && <button class={icons ? "icon-button" : "suggestion-button"} type="button"
      aria-label={icons ? "Página anterior" : undefined} title={icons ? "Página anterior" : undefined}
      onClick={()=>onChange(Math.max(0,offset-50))}>{icons ? <ActionIcon name="previous"/> : "Anterior"}</button>}
    {next!==null && <button class={icons ? "icon-button" : "suggestion-button"} type="button"
      aria-label={icons ? "Página siguiente" : undefined} title={icons ? "Página siguiente" : undefined}
      onClick={()=>onChange(next)}>{icons ? <ActionIcon name="next"/> : "Siguiente"}</button>}
  </nav>;
}
export function RequestCard({request,children}:{request:DictionaryRequest;children?:ComponentChildren}) {
  return <article class="platform-card request-card">
    <h2>{request.primaryName} / {request.targetName}</h2>
    <p class="platform-hint">{requestStatuses[request.status]} · <time dateTime={request.createdAt}>{request.createdAt.slice(0,10)}</time></p>
    <p>{request.explanation}</p>
    {request.reason && <p><strong>Motivo del rechazo</strong> · {request.reason}</p>}
    {request.slug && <p><a href={"/"+request.slug}>Abrir diccionario</a></p>}
    {children}
  </article>;
}
export function MyRequests({account}:{account:PlatformAccount|null}) {
  if(!account) return <p role="status">Consultando tu sesión…</p>;
  if(!account.user) return <><h1>Mis solicitudes</h1><p>Inicia sesión para consultar tus solicitudes.</p>
    {account.loginConfigured && <a class="suggestion-button" href={loginUrl("/mis-solicitudes")}>Entrar con Google</a>}</>;
  return <MyRequestList key={account.user.id}/>;
}
function MyRequestList() {
  const [offset,setOffset]=useState(0);
  const page=useResource(signal=>platformApi.requests(offset,signal),[offset]);
  return <>
    <h1>Mis solicitudes</h1>
    <a href="/#solicitar">Solicitar un diccionario</a>
    {page.error && <p role="alert">{page.error}</p>}
    {!page.data && !page.error && <p role="status">Cargando solicitudes…</p>}
    {page.data && <div class="platform-grid">
      {!page.data.items.length && <p>Aún no tienes solicitudes de diccionario.</p>}
      {page.data.items.map(item=><RequestCard key={item.id} request={item}/>)}
    </div>}
    {page.data && <Pagination offset={offset} next={page.data.nextOffset} onChange={setOffset}/>}
  </>;
}
