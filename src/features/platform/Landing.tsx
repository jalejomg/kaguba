import { useEffect, useState } from "preact/hooks";
import { standalone } from "../../pwa/launch";
import type { PlatformAccount } from "../../infrastructure/api";
import { RequestForm } from "./Requests";

interface InstallEvent extends Event {
  prompt():Promise<{outcome:"accepted"|"dismissed"}>;
}
function InstallAction() {
  const [install,setInstall]=useState<InstallEvent>();
  const [guide,setGuide]=useState(false);
  const [installed,setInstalled]=useState(standalone);
  useEffect(()=>{
    const ready=(event:Event)=>{event.preventDefault();setInstall(event as InstallEvent);};
    const complete=()=>{setInstalled(true);setInstall(undefined);setGuide(false);};
    window.addEventListener("beforeinstallprompt",ready);
    window.addEventListener("appinstalled",complete);
    return ()=>{window.removeEventListener("beforeinstallprompt",ready);window.removeEventListener("appinstalled",complete);};
  },[]);
  if(installed) return null;
  const native = navigator as Navigator & { install?: () => Promise<unknown> };
  return <div class="platform-install" id="instalar">
    <button class="suggestion-button" type="button" aria-expanded={guide} aria-controls="install-guide" onClick={async()=>{
      try {
        if (install) {
          setInstall(undefined);
          await install.prompt();
        } else if (native.install) {
          await native.install();
        } else setGuide(!guide);
      } catch { setGuide(true); }
    }}>Instalar Kaugian</button>
    <div class="platform-card install-steps" id="install-guide" hidden={!guide}>
      <h2>Instala desde tu navegador</h2>
      <h3>Safari en iPhone o iPad</h3>
      <ol class="install-illustrations">
        <li><span class="install-symbol" aria-hidden="true">↑</span><span>Toca <strong>Compartir</strong>. Si no ves el botón, abre el menú de la página.</span></li>
        <li><span class="install-symbol" aria-hidden="true">+</span><span>Elige <strong>Agregar a pantalla de inicio</strong>.</span></li>
        <li><span class="install-symbol install-app-icon" aria-hidden="true">K</span><span>Activa <strong>Abrir como app web</strong> si aparece y toca <strong>Agregar</strong>. Abre Kaugian desde su icono.</span></li>
      </ol>
      <h3>Android y computadora</h3>
      <p><span class="install-symbol" aria-hidden="true">⋮</span> Abre el menú del navegador. Elige <strong>Instalar aplicación</strong> o <strong>Agregar a pantalla de inicio</strong> y confirma.</p>
    </div>
  </div>;
}
export function Landing({account}:{account:PlatformAccount|null}) {
  return <>
    <section class="platform-hero" id="inicio">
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
