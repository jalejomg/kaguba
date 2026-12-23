import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { loginUrl } from "../../infrastructure/api";
import { ActionIcon, CatalogLogo } from "../../ui/ActionIcon";
import { ThemeToggle } from "../theme/ThemeToggle";
import { errorMessage } from "../contributions/model";
import type { usePlatformAccount } from "./resources";

export function PlatformShell({session,error,logout,children}:{children:ComponentChildren}&ReturnType<typeof usePlatformAccount>) {
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  return <>
    <header class="site-header platform-header">
      <CatalogLogo wordmark/>
      <div class="header-actions">
        {location.pathname !== "/" && <a class="icon-button" href="/#inicio" aria-label="Inicio" title="Inicio"><ActionIcon name="home"/></a>}
        <ThemeToggle/>
        {session?.user ? <details class="account-menu">
          <summary class="icon-button" aria-label="Mi cuenta" title="Mi cuenta"><ActionIcon name="account"/></summary>
          <div class="menu-content">
            <p>{session.user.display_name}</p>
            <a class="suggestion-button" href="/mis-solicitudes">Mis solicitudes</a>
            {session.superAdmin && <a class="suggestion-button" href="/admin">Administración</a>}
            <button type="button" class="suggestion-button" disabled={busy} onClick={async()=>{
              setBusy(true);
              try {await logout();setNotice("Sesión cerrada.");}
              catch(error){setNotice(errorMessage(error));}
              finally{setBusy(false);}
            }}>Cerrar sesión</button>
          </div>
        </details> : session?.loginConfigured && <a class="icon-button" href={loginUrl(location.pathname)}
          aria-label="Entrar con Google" title="Entrar con Google"><ActionIcon name="login"/></a>}
      </div>
    </header>
    <main class="page-content platform-page">
      {(notice || error) && <p class="notice" role="status">{notice || error}</p>}
      {children}
    </main>
    <footer class="site-footer"><p>Kaugian · Diccionarios colaborativos</p></footer>
  </>;
}
