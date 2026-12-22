import { useEffect, useState } from "preact/hooks";
import { Header } from "../features/account/Header";
import { useAccount } from "../features/account/useAccount";
import { useContributions } from "../features/contributions/useContributions";
import { DictionarySearch } from "../features/dictionary/DictionarySearch";
import { useDictionary } from "../features/dictionary/useDictionary";

export function App() {
  const [notice, notify] = useState("");
  const session = useAccount();
  const dictionary = useDictionary();
  const contributions = useContributions({
    account: session.account,
    refreshAccount: session.refreshAccount,
    refreshDictionary: dictionary.refresh,
    notify,
  });

  useEffect(() => {
    if (new URL(location.href).searchParams.has("auth_error")) {
      notify("No se pudo iniciar sesión. Inténtalo de nuevo.");
      history.replaceState(null, "", location.pathname);
    }
  }, []);

  return (
    <>
      <Header session={session} hasDraft={contributions.hasDraft} openPanel={contributions.openPanel}
        restoreDraft={contributions.restoreDraft} notify={notify} />
      <main class="page-content">
        {notice && <p class="notice" id="app-notice" role="status">{notice}</p>}
        <DictionarySearch dictionary={dictionary} open={contributions.open} />
      </main>
      {contributions.dialogs}
      <footer class="site-footer"><p>Diccionario Kogui/Español · Disponible sin conexión después de la primera carga.</p></footer>
    </>
  );
}
