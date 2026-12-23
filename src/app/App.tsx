import { useEffect, useMemo, useState } from "preact/hooks";
import { Header } from "../features/account/Header";
import { useAccount } from "../features/account/useAccount";
import { rememberDictionary } from "../pwa/launch";
import { listPacks, updatePackInfo } from "../features/dictionary/storage";
import { packSummary } from "../features/dictionary/usePacks";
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
import { ImportDialog } from "../features/vocabulary/ImportDialog";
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
  const [importOpen, setImportOpen] = useState(false);
  const session=useAccount();
  const dictionary=useDictionary();
  const contributions=useContributions({
    account:session.account,refreshAccount:session.refreshAccount,refreshDictionary:dictionary.refresh,notify,
  });
  useEffect(()=>{document.title=summary.name+" · Kaugian";},[summary.name]);
  const ready = !!dictionary.snapshot;
  useEffect(()=>{
    if (ready) rememberDictionary(summary.slug);
  },[ready,summary.slug]);
  const canImport = session.online && session.account.role === "admin";
  useEffect(() => { if (!canImport) setImportOpen(false); }, [canImport]);
  return <>
    <Header session={session} hasDraft={contributions.hasDraft} openPanel={contributions.openPanel}
      restoreDraft={contributions.restoreDraft} notify={notify}
      openImport={canImport ? () => setImportOpen(true) : undefined}/>
    <main class="page-content">
      {notice && <p class="notice" id="app-notice" role="status">{notice}</p>}
      <DictionarySearch dictionary={dictionary} open={contributions.open}/>
    </main>
    {contributions.dialogs}
    {importOpen && canImport && <ImportDialog
      dismiss={() => { setImportOpen(false); void dictionary.refresh(); }} refreshDictionary={dictionary.refresh}/>}
    <footer class="site-footer"><p>{summary.name} · Kaugian</p></footer>
  </>;
}
function DictionaryRoute({slug}:{slug:string}) {
  const [summary,setSummary]=useState<CatalogDictionary|null>(slug===legacyDictionary.slug?legacyDictionary:null);
  const [error,setError]=useState("");
  useEffect(() => {
    let active: AbortController | undefined;
    const fallback = slug === legacyDictionary.slug ? legacyDictionary : undefined;
    function show(next: CatalogDictionary | null) {
      setSummary(previous => next && previous && previous.id === next.id && previous.slug === next.slug &&
        previous.name === next.name && previous.primaryId === next.primaryId && previous.primaryName === next.primaryName &&
        previous.targetId === next.targetId && previous.targetName === next.targetName ? previous : next);
    }
    function lookup() {
      active?.abort();
      const request = new AbortController();
      active = request;
      const observed = Date.now();
      const cached = listPacks().then(packs => packs.find(pack => packSummary(pack)?.slug === slug)).catch(() => undefined);
      void cached.then(pack => {
        if (request.signal.aborted) return;
        if (pack?.unavailable) {
          setError("Este diccionario no está disponible temporalmente.");
        } else if (pack?.complete) {
          show(packSummary(pack) ?? null);
          setError("");
        } else if (!navigator.onLine && !fallback) {
          setError("Conéctate a internet para abrir o completar la descarga de este diccionario.");
        }
      });
      if (!navigator.onLine) return;
      void platformApi.dictionary(slug, request.signal).then(async data => {
        await cached;
        if (request.signal.aborted) return;
        show(data);
        setError("");
        void updatePackInfo(data.id, observed, false, data).catch(() => {});
      }).catch(async error => {
        const pack = await cached;
        if (request.signal.aborted) return;
        if (error instanceof ApiError && (error.status === 404 || error.status === 410)) {
          setSummary(null);
          setError(error.message);
          const id = pack?.dictionaryId ?? fallback?.id;
          if (id) void updatePackInfo(id, observed, true).catch(() => {});
        } else if (!pack?.complete && !fallback) {
          setError(navigator.onLine ? errorMessage(error) : "Conéctate a internet para abrir este diccionario.");
        }
      });
    }
    const foreground = () => { if (!document.hidden && navigator.onLine) lookup(); };
    addEventListener("online", lookup);
    document.addEventListener("visibilitychange", foreground);
    lookup();
    return () => {
      active?.abort();
      removeEventListener("online", lookup);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [slug]);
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
