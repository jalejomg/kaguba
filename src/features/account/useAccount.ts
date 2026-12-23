import { useDictionaryContext } from "../dictionary/context";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { type Account } from "../../infrastructure/api.ts";

const anonymous: Account = { user: null, role: "anonymous", joined: false, loginConfigured: false };
const roleLabels = { anonymous: "", reader: "lector", editor: "editor", admin: "administrador" };

type AccountState =
  | { kind: "loading" | "offline" | "error" }
  | { kind: "available"; account: Account };

function accountLabel(state: AccountState): string {
  if (state.kind === "loading") return "Sin sesión";
  if (state.kind !== "available") return "Cuenta no disponible sin conexión";
  const { account } = state;
  if (account.user) return `${account.user.display_name} · ${roleLabels[account.role]}`;
  return account.loginConfigured ? "Sin sesión" : "Inicio de sesión aún no configurado";
}

function canReview(account: Account) {
  return account.role === "editor" || account.role === "admin";
}

export function useAccount() {
  const {api} = useDictionaryContext();
  const [state, setState] = useState<AccountState>({ kind: "loading" });
  const [online, setOnline] = useState(() => navigator.onLine);
  const [count, setCount] = useState(0);
  const current = useRef(anonymous);
  const mounted = useRef(false);
  const accountRequest = useRef<AbortController>();
  const countRequest = useRef<AbortController>();
  const logoutRequest = useRef<AbortController>();

  const cancelCount = useCallback(() => {
    countRequest.current?.abort();
    countRequest.current = undefined;
  }, []);

  const refreshCount = useCallback(async () => {
    if (!mounted.current || !canReview(current.current) || document.hidden || !navigator.onLine
      || countRequest.current || logoutRequest.current) return;
    const request = new AbortController();
    countRequest.current = request;
    try {
      const next = await api.getPendingCount(request.signal);
      if (!request.signal.aborted) setCount(next);
    } catch {
      // Keep the last count until the next refresh.
    } finally {
      if (countRequest.current === request) countRequest.current = undefined;
    }
  }, [api]);

  const refreshAccount = useCallback(async () => {
    if (!mounted.current) return;
    accountRequest.current?.abort();
    if (!navigator.onLine) {
      cancelCount();
      current.current = anonymous;
      setCount(0);
      setState({ kind: "offline" });
      return;
    }
    if (logoutRequest.current) return;
    const request = new AbortController();
    accountRequest.current = request;
    try {
      let account = await api.getAccount(request.signal);
      if (request.signal.aborted) return;
      if (account.user && !account.joined) {
        await api.join(request.signal);
        account = await api.getAccount(request.signal);
      }
      if (request.signal.aborted) return;
      cancelCount();
      if (current.current.user?.id !== account.user?.id || !canReview(account)) setCount(0);
      current.current = account;
      setState({ kind: "available", account });
      await refreshCount();
    } catch {
      if (request.signal.aborted) return;
      cancelCount();
      current.current = anonymous;
      setCount(0);
      setState({ kind: navigator.onLine ? "error" : "offline" });
    } finally {
      if (accountRequest.current === request) accountRequest.current = undefined;
    }
  }, [api,cancelCount, refreshCount]);

  const logout = useCallback(async () => {
    if (!mounted.current || logoutRequest.current) return;
    accountRequest.current?.abort();
    cancelCount();
    const request = new AbortController();
    logoutRequest.current = request;
    try {
      await api.logout(request.signal);
    } finally {
      if (logoutRequest.current === request) logoutRequest.current = undefined;
    }
    if (!request.signal.aborted) {
      try { localStorage.setItem("kaugian:logout",String(Date.now())); } catch { /* Session remains closed. */ }
      await refreshAccount();
    }
  }, [api,cancelCount, refreshAccount]);

  useEffect(() => {
    mounted.current = true;
    const handleConnectivity = () => {
      setOnline(navigator.onLine);
      void refreshAccount();
    };
    const handleVisibility = () => {
      if (document.hidden) cancelCount();
      else void refreshAccount();
    };
    const onStorage = (event:StorageEvent) => { if (event.key === "kaugian:logout") void refreshAccount(); };
    addEventListener("storage",onStorage);
    addEventListener("online", handleConnectivity);
    addEventListener("offline", handleConnectivity);
    document.addEventListener("visibilitychange", handleVisibility);
    const timer = setInterval(refreshCount, 90_000);
    void refreshAccount();
    return () => {
      mounted.current = false;
      accountRequest.current?.abort();
      logoutRequest.current?.abort();
      cancelCount();
      removeEventListener("storage",onStorage);
      removeEventListener("online", handleConnectivity);
      removeEventListener("offline", handleConnectivity);
      document.removeEventListener("visibilitychange", handleVisibility);
      clearInterval(timer);
    };
  }, [cancelCount, refreshAccount, refreshCount]);

  return {
    account: state.kind === "available" ? state.account : anonymous,
    status: accountLabel(state),
    showLogin: state.kind === "available" ? !state.account.user && state.account.loginConfigured : true,
    online,
    count,
    refreshAccount,
    logout,
  };
}
