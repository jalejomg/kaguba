import { useEffect, useState, type Inputs } from "preact/hooks";
import { api, platformApi, type Language, type Page, type PlatformAccount } from "../../infrastructure/api";
import { errorMessage } from "../contributions/model";

export function useResource<T>(loader:(signal:AbortSignal)=>Promise<T>,inputs:Inputs) {
  const [version,setVersion] = useState(0);
  const [resource,setResource] = useState<{data:T|null;error:string}>({data:null,error:""});
  useEffect(()=>{
    const controller = new AbortController();
    setResource({data:null,error:""});
    void loader(controller.signal).then(data=>{
      if(!controller.signal.aborted)setResource({data,error:""});
    }).catch(error=>{
      if(!controller.signal.aborted)setResource({data:null,error:errorMessage(error)});
    });
    return ()=>controller.abort();
  },[version,...inputs]);
  return {...resource,reload:()=>setVersion(n=>n+1)};
}
export function usePlatformAccount() {
  const [session,setSession] = useState<PlatformAccount|null>(null);
  const [error,setError] = useState("");
  useEffect(()=>{
    let current:AbortController|undefined;
    function refresh() {
      current?.abort();
      if (!navigator.onLine) {setSession(null);setError("La cuenta requiere conexión.");return;}
      const controller=new AbortController();
      current=controller;
      void platformApi.session(controller.signal).then(data=>{
        if (!controller.signal.aborted) {setSession(data);setError("");}
      }).catch(error=>{
        if (!controller.signal.aborted) {setSession(null);setError(errorMessage(error,"La cuenta no está disponible."));}
      });
    }
    const onStorage=(event:StorageEvent)=>{if(event.key==="kaugian:logout"){setSession(null);refresh();}};
    const onVisibility=()=>{if(!document.hidden)refresh();};
    window.addEventListener("online",refresh);
    window.addEventListener("offline",refresh);
    window.addEventListener("storage",onStorage);
    document.addEventListener("visibilitychange",onVisibility);
    refresh();
    return ()=>{
      current?.abort();
      window.removeEventListener("online",refresh);
      window.removeEventListener("offline",refresh);
      window.removeEventListener("storage",onStorage);
      document.removeEventListener("visibilitychange",onVisibility);
    };
  },[]);
  return {session,error,async logout(){
    await api.logout();
    setSession(session=>session ? {...session,user:null,superAdmin:false} : null);
    try { localStorage.setItem("kaugian:logout",String(Date.now())); } catch { /* Local broadcast is optional. */ }
  }};
}
export async function readLanguages(signal:AbortSignal) {
  const items:Language[]=[];
  let offset:number|null=0;
  while(offset!==null && !signal.aborted) {
    const page:Page<Language>=await platformApi.languages(offset,signal);
    items.push(...page.items);
    offset=page.nextOffset;
  }
  return items;
}
