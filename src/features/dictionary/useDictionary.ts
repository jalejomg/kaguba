import { useDictionaryContext } from "./context";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { subscribeToPacks } from "./storage";
import { createDictionary, initialDictionaryState } from "./synchronization.ts";

export type { Snapshot } from "./core.mts";

export function useDictionary() {
  const {summary,api} = useDictionaryContext();
  const [state, setState] = useState(initialDictionaryState);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    let lifetime: AbortController | null = null;
    let refresh: (() => Promise<void>) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function run() {
      clearTimeout(timer);
      if (!refresh) {
        const controller = new AbortController();
        lifetime = controller;
        refresh = createDictionary(next => {
          setState(next);
          clearTimeout(timer);
          if (next.retry && !document.hidden && navigator.onLine) timer = setTimeout(run, next.retry);
        }, controller.signal, summary.id, api, { summary });
      }
      return refresh();
    }
    function stop() {
      clearTimeout(timer);
      lifetime?.abort();
      refresh = null;
    }
    function visible() {
      if (document.hidden) clearTimeout(timer);
      else synchronize();
    }
    function synchronize() { if (refresh) void run(); }

    const unsubscribe = subscribeToPacks(update => {
      if (update.id !== summary.id || !update.removed) return;
      stop();
      setState({ snapshot: null, status: "Se quitó la copia de este dispositivo." });
    });
    refreshRef.current = run;
    document.addEventListener("visibilitychange", visible);
    addEventListener("online", synchronize);
    addEventListener("offline", synchronize);
    void run();
    return () => {
      unsubscribe();
      stop();
      refreshRef.current = null;
      document.removeEventListener("visibilitychange", visible);
      removeEventListener("online", synchronize);
      removeEventListener("offline", synchronize);
    };
  }, [summary, api]);

  const refresh = useCallback(() => refreshRef.current?.() ?? Promise.resolve(), []);
  return { ...state, refresh };
}
