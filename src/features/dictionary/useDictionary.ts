import { useDictionaryContext } from "./context";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { createDictionary, initialDictionaryState } from "./synchronization.ts";

export type { Snapshot } from "./core.mts";

export function useDictionary() {
  const {summary,api} = useDictionaryContext();
  const [state, setState] = useState(initialDictionaryState);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    const lifetime = new AbortController();
    const refresh = createDictionary(setState,lifetime.signal,summary.id,api);
    refreshRef.current = refresh;
    const onVisibility = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", refresh);
    void refresh();
    return () => {
      lifetime.abort();
      refreshRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", refresh);
    };
  }, [summary.id,api]);

  const refresh = useCallback(() => refreshRef.current?.() ?? Promise.resolve(), []);
  return { ...state, refresh };
}
