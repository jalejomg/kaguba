import { useDictionaryContext } from "../dictionary/context";
import { useRef, useState } from "preact/hooks";
import { packSummary, usePacks } from "../dictionary/usePacks";
import { ThemeToggle } from "../theme/ThemeToggle";
import type { useAccount } from "./useAccount";

type HeaderProps = {
  session: ReturnType<typeof useAccount>;
  hasDraft: boolean;
  openPanel: (mode: "mine" | "review" | "members") => void;
  restoreDraft: () => void;
  notify: (message: string) => void;
  openImport?: () => void;
};

export function Header({ session, hasDraft, openPanel, restoreDraft, notify, openImport }: HeaderProps) {
  const {summary,login} = useDictionaryContext();
  const {packs}=usePacks();
  const alternatives=packs.filter(pack=>pack.complete && !pack.unavailable && pack.dictionaryId!==summary.id)
    .flatMap(pack=>{const item=packSummary(pack);return item?[item]:[];});
  const { account, status, showLogin, count, logout } = session;
  const canReview = account.role === "editor" || account.role === "admin";
  const notificationLabel = count === 1 ? "1 propuesta pendiente" : `${count} propuestas pendientes`;
  const signingOut = useRef(false);
  const [logoutPending, setLogoutPending] = useState(false);

  async function signOut() {
    if (signingOut.current) return;
    signingOut.current = true;
    setLogoutPending(true);
    try {
      await logout();
      notify("Sesión cerrada.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo completar la solicitud.");
    } finally {
      signingOut.current = false;
      setLogoutPending(false);
    }
  }

  return (
    <header class="site-header">
      <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">K</span><span>{summary.name}</span></a>
      <div class="header-actions">
        {alternatives.length > 0 && <select class="dictionary-selector" aria-label="Cambiar diccionario"
          value={summary.slug} onChange={event => location.assign("/" + event.currentTarget.value)}>
          <option value={summary.slug}>{summary.primaryName} / {summary.targetName}</option>
          {alternatives.map(item => <option key={item.id} value={item.slug}>{item.primaryName} / {item.targetName}</option>)}
        </select>}
        <a class="platform-link" href="/list">Diccionarios</a>
        <button id="notifications" class="icon-button notification-button" type="button" hidden={!canReview}
          aria-label={notificationLabel} title={notificationLabel} onClick={() => openPanel("review")}>
          <svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
            <path d="M10 20a2 2 0 0 0 4 0" />
          </svg>
          <span id="notification-count" class="notification-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>
        </button>
        <ThemeToggle />
        <details id="account-menu" class="account-menu">
          <summary class="icon-button" aria-label="Menú de cuenta" title="Menú de cuenta">
            <svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="8" r="3.5" />
              <path d="M5 20v-1a7 7 0 0 1 14 0v1" />
            </svg>
          </summary>
          <div class="menu-content">
            <p id="account-status">{status}</p>
            {account.user && <a class="suggestion-button" href="/mis-solicitudes">Mis solicitudes de diccionario</a>}
            <a id="login-link" class="suggestion-button" href={login} hidden={!showLogin}
              onClick={event => {
                if (!navigator.onLine) {
                  event.preventDefault();
                  notify("Necesitas conexión para iniciar sesión.");
                }
              }}>Entrar con Google</a>
            <button id="my-proposals" class="suggestion-button" type="button" hidden={!account.user}
              onClick={() => openPanel("mine")}>Mis propuestas</button>
            <button id="manage-users" class="suggestion-button" type="button" hidden={account.role !== "admin"}
              onClick={() => openPanel("members")}>Administrar usuarios</button>
            {openImport && <button class="suggestion-button" type="button" onClick={openImport}>
              Importar vocabulario existente</button>}
            <button id="saved-draft" class="suggestion-button" type="button" hidden={!hasDraft}
              onClick={restoreDraft}>Restaurar borrador</button>
            <button id="logout" class="suggestion-button" type="button" hidden={!account.user} disabled={logoutPending}
              onClick={signOut}>Cerrar sesión</button>
          </div>
        </details>
      </div>
    </header>
  );
}
