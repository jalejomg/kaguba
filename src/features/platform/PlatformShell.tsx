import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { loginUrl } from "../../infrastructure/api";
import { ThemeToggle } from "../theme/ThemeToggle";
import { errorMessage } from "../contributions/model";
import type { usePlatformAccount } from "./resources";

export function PlatformShell({session,error,logout,children}:{children:ComponentChildren}&ReturnType<typeof usePlatformAccount>) {
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  return <>
    <header class="site-header platform-header">
      <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">K</span><span>Kaugian</span></a>
      <div class="header-actions">
        <a class="platform-link" href="/list">Diccionarios</a>
        <ThemeToggle/>
        {session?.user ? <details class="account-menu">
          <summary class="platform-link">Mi cuenta</summary>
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
        </details> : session?.loginConfigured && <a class="platform-link" href={loginUrl(location.pathname)}>Entrar con Google</a>}
      </div>
    </header>
    <main class="page-content platform-page">
      {(notice || error) && <p class="notice" role="status">{notice || error}</p>}
      {children}
    </main>
    <footer class="site-footer"><p>Kaugian · Diccionarios colaborativos</p></footer>
  </>;
}
