import { DICTIONARY_ID } from "../infrastructure/api.ts";
import { listPacks } from "../features/dictionary/storage.ts";
import { recoverLegacySeed } from "../features/dictionary/synchronization.ts";

const eraKey = "kaugian:app-era";
const lastKey = "kaugian:last-dictionary";
export const standalone = () => window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Storage can be unavailable. */ }
}
export function rememberDictionary(slug: string) {
  if (standalone()) {
    write(eraKey, "launched");
    write(lastKey, slug);
  }
}
export function recordNewInstall() {
  write(eraKey, "new");
  write(lastKey, "");
}

export async function prepareLaunch() {
  const installed = standalone();
  const root = location.pathname === "/" && !location.search && !location.hash;
  const era = read(eraKey);
  if (!installed && era || installed && !root) return;

  const packs = await listPacks().catch(() => []);
  const legacy = packs.find(pack => pack.dictionaryId === DICTIONARY_ID);
  const legacyCopy = !!legacy?.complete && !legacy.unavailable;
  // A browser visit to an existing profile preserves upgrade evidence for its installed app.
  const legacyEvidence = era === "legacy" || !era && (legacyCopy && legacy.generation === null || !!await recoverLegacySeed());
  if (!installed) {
    if (!read(eraKey)) write(eraKey, legacyEvidence ? "legacy" : "new");
    return;
  }

  if (!era || era === "legacy" || era === "new") {
    write(eraKey, "launched");
    history.replaceState(null, "", legacyEvidence && !legacy?.unavailable ? "/kogui-es" : "/list");
    return;
  }
  const last = read(lastKey);
  const available = packs.some(pack => pack.complete && !pack.unavailable &&
    (pack.summary?.slug ?? (pack.dictionaryId === DICTIONARY_ID ? DICTIONARY_ID : null)) === last);
  history.replaceState(null, "", available ? "/" + last : "/list");
}
