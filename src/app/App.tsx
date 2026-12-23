import { useEffect, useMemo, useState } from "preact/hooks";
import { Header } from "../features/account/Header";
import { useAccount } from "../features/account/useAccount";
import { errorMessage } from "../features/contributions/model";
import { useContributions } from "../features/contributions/useContributions";
import { DictionaryContext,legacyDictionary,useDictionaryContext } from "../features/dictionary/context";
import { DictionarySearch } from "../features/dictionary/DictionarySearch";
import { useDictionary } from "../features/dictionary/useDictionary";
import { Admin } from "../features/platform/Admin";
import { Catalog } from "../features/platform/Catalog";
import { Landing } from "../features/platform/Landing";
import { PlatformShell } from "../features/platform/PlatformShell";
import { MyRequests } from "../features/platform/Requests";
import { usePlatformAccount } from "../features/platform/resources";
import { ApiError,createDictionaryApi,loginUrl,platformApi,type CatalogDictionary } from "../infrastructure/api";

function takeAuthError() {
  const url=new URL(location.href);
  if (!url.searchParams.has("auth_error")) return "";
  url.searchParams.delete("auth_error");
  history.replaceState(null,"",url.pathname+url.search+url.hash);
  return "No se pudo iniciar sesión. Inténtalo de nuevo.";
}

function DictionaryPage() {
  const {summary} = useDictionaryContext();
  const [notice,notify]=useState(takeAuthError);
  const session=useAccount();
  const dictionary=useDictionary();
  const contributions=useContributions({
    account:session.account,refreshAccount:session.refreshAccount,refreshDictionary:dictionary.refresh,notify,
  });
  useEffect(()=>{document.title=summary.name+" · Kaugian";},[summary.name]);
  return <>
    <Header session={session} hasDraft={contributions.hasDraft} openPanel={contributions.openPanel}
      restoreDraft={contributions.restoreDraft} notify={notify}/>
    <main class="page-content">
      {notice && <p class="notice" id="app-notice" role="status">{notice}</p>}
      <DictionarySearch dictionary={dictionary} open={contributions.open}/>
    </main>
    {contributions.dialogs}
    <footer class="site-footer"><p>{summary.name} · Kaugian</p></footer>
  </>;
}
function DictionaryRoute({slug}:{slug:string}) {
  const [summary,setSummary]=useState<CatalogDictionary|null>(slug===legacyDictionary.slug?legacyDictionary:null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active:AbortController|undefined;
    function lookup() {
      active?.abort();
      const controller=new AbortController();
      active=controller;
      void platformApi.dictionary(slug,controller.signal).then(data=>{
        if(!controller.signal.aborted){setSummary(data);setError("");}
      }).catch(error=>{
        if(controller.signal.aborted)return;
        if(error instanceof ApiError && (error.status===404 || error.status===410)) {
          setSummary(null);setError(error.message);
        } else if (slug!==legacyDictionary.slug) {
          setError(navigator.onLine?errorMessage(error):"Conéctate a internet para abrir este diccionario.");
        }
      });
    }
    const foreground=()=>{if(!document.hidden && navigator.onLine)lookup();};
    addEventListener("online",lookup);
    document.addEventListener("visibilitychange",foreground);
    lookup();
    return ()=>{active?.abort();removeEventListener("online",lookup);document.removeEventListener("visibilitychange",foreground);};
  },[slug]);
  const id=summary?.id;
  const api=useMemo(()=>id?createDictionaryApi(id):null,[id]);
  const scope=useMemo(()=>summary&&api?{summary,api,login:loginUrl("/"+summary.slug,summary.id)}:null,[summary,api]);
  if(error)return <main class="page-content"><h1>Diccionario</h1><p role="alert">{error}</p><a href="/list">Ver diccionarios</a></main>;
  if(!scope)return <main class="page-content"><p role="status">Cargando diccionario…</p></main>;
  return <DictionaryContext.Provider key={scope.summary.id} value={scope}><DictionaryPage/></DictionaryContext.Provider>;
}

function PlatformRoute({path}:{path:string}) {
  const account=usePlatformAccount();
  const [authError]=useState(takeAuthError);
  return <PlatformShell {...account}>
    {authError && <p class="notice" role="alert">{authError}</p>}
    {path==="/"||path==="/index.html"?<Landing account={account.session}/>:
      path==="/list"?<Catalog/>:
      path==="/admin"?<Admin account={account.session}/>:
      path==="/mis-solicitudes"?<MyRequests account={account.session}/>:
      <><h1>Página no encontrada</h1><a href="/list">Ver diccionarios</a></>}
  </PlatformShell>;
}
export function App() {
  const path=location.pathname;
  if (["/","/index.html","/list","/admin","/mis-solicitudes"].includes(path)) return <PlatformRoute path={path}/>;
  if (/^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) && path.length<=81) return <DictionaryRoute slug={path.slice(1)}/>;
  return <PlatformRoute path={path}/>;
}
