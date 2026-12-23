import { useEffect, useRef, useState } from "preact/hooks";
import type { CatalogDictionary } from "../../infrastructure/api";
import { createDictionary, type DictionaryState } from "./synchronization";

export function usePackDownloads() {
  const [jobs, setJobs] = useState<Record<string, DictionaryState & { running?: boolean }>>({});
  const controllers = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const running = controllers.current;
    return () => {
      for (const controller of running.values()) controller.abort();
      running.clear();
    };
  }, []);

  function report(id: string, result: DictionaryState & { running?: boolean }) {
    setJobs(previous => ({ ...previous, [id]: result }));
  }

  function download(item: CatalogDictionary) {
    if (controllers.current.has(item.id) || !navigator.onLine) return;
    const controller = new AbortController();
    controllers.current.set(item.id, controller);
    let state: DictionaryState = { snapshot: null, status: "Preparando la descarga…" };
    report(item.id, { ...state, running: true });
    const run = createDictionary(next => {
      state = next;
      report(item.id, { ...next, running: true });
    }, controller.signal, item.id, undefined, { summary: item, requireStorage: true });
    void run().finally(() => {
      if (controllers.current.get(item.id) !== controller) return;
      controllers.current.delete(item.id);
      if (!controller.signal.aborted) report(item.id, { ...state, running: false });
    });
  }

  function cancel(id: string) {
    controllers.current.get(id)?.abort();
    controllers.current.delete(id);
    report(id, { snapshot: null, status: "Descarga pausada." });
  }

  return { jobs, report, download, cancel };
}
