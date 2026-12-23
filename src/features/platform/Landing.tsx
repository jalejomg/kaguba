import { useEffect, useState } from "preact/hooks";
import type { PlatformAccount } from "../../infrastructure/api";
import { RequestForm } from "./Requests";

interface InstallEvent extends Event {
  prompt():Promise<{outcome:"accepted"|"dismissed"}>;
}
function InstallAction() {
  const [install,setInstall]=useState<InstallEvent>();
  const [guide,setGuide]=useState(false);
  const [installed,setInstalled]=useState(()=>matchMedia("(display-mode: standalone)").matches || !!(navigator as Navigator & {standalone?:boolean}).standalone);
  useEffect(()=>{
    const ready=(event:Event)=>{event.preventDefault();setInstall(event as InstallEvent);};
    const complete=()=>{setInstalled(true);setInstall(undefined);setGuide(false);};
    window.addEventListener("beforeinstallprompt",ready);
    window.addEventListener("appinstalled",complete);
    return ()=>{window.removeEventListener("beforeinstallprompt",ready);window.removeEventListener("appinstalled",complete);};
  },[]);
  if(installed) return null;
  return <div class="platform-install" id="instalar">
    <button class="suggestion-button" type="button" aria-expanded={guide} onClick={async()=>{
      if(!install){setGuide(!guide);return;}
      setInstall(undefined);
      try {await install.prompt();} catch {setGuide(true);}
    }}>Instalar Kaugian</button>
    {guide && <div class="platform-card install-steps">
      <h2>Instala desde tu navegador</h2>
      <p>En Safari para iPhone, toca Compartir y luego Agregar a pantalla de inicio. En Android o en tu computadora, abre el menú del navegador y busca Instalar aplicación o Agregar a pantalla de inicio.</p>
    </div>}
  </div>;
}
export function Landing({account}:{account:PlatformAccount|null}) {
  return <>
    <section class="platform-hero">
      <div>
        <h1>Diccionarios que hacemos entre todos</h1>
        <p>Busca palabras y traducciones, comparte lo que sabes y ayuda a mejorar cada diccionario.</p>
        <div class="platform-actions">
          <a class="suggestion-button primary-action" href="/list">Explorar diccionarios</a>
          <a class="suggestion-button" href="#solicitar">Solicitar un diccionario</a>
          <InstallAction/>
        </div>
      </div>
      <aside class="legacy-feature">
        <h2>Kogui / Español</h2>
        <p>Consulta el diccionario con el que empezó Kaugian. Después de abrirlo con conexión, puedes seguir buscando sin internet.</p>
        <a href="/kogui-es">Abrir diccionario Kogui / Español <span aria-hidden="true">→</span></a>
      </aside>
    </section>
    <RequestForm account={account}/>
  </>;
}
