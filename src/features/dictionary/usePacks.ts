import { useEffect, useState } from "preact/hooks";
import { DICTIONARY_ID } from "../../infrastructure/api";
import { legacyDictionary } from "./context";
import { listPacks, subscribeToPacks, type PackMetadata } from "./storage";

export function packSummary(pack: PackMetadata) {
  return pack.summary ?? (pack.dictionaryId === DICTIONARY_ID ? legacyDictionary : undefined);
}

export function usePacks() {
  const [state, setState] = useState<{ packs: PackMetadata[]; storageError: boolean }>({ packs: [], storageError: false });
  useEffect(() => {
    let active = true;
    let sequence = 0;
    function read() {
      const current = ++sequence;
      void listPacks().then(packs => {
        if (active && current === sequence) setState({ packs, storageError: false });
      }).catch(() => {
        if (active && current === sequence) setState(previous => ({ ...previous, storageError: true }));
      });
    }
    const unsubscribe = subscribeToPacks(read);
    window.addEventListener("pageshow", read);
    read();
    return () => { active = false; unsubscribe(); window.removeEventListener("pageshow", read); };
  }, []);
  return state;
}
