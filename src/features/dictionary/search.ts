import type { Entry } from "../../../backend/types";
import { normalizeSearch } from "./core.mts";

export { normalizeSearch } from "./core.mts";

interface SearchEntry {
  entry: Entry;
  word: string;
  translations: string[];
}

export function prepareSearch(entries: Entry[]): SearchEntry[] {
  return entries.map(entry => ({
    entry,
    word: normalizeSearch(entry.word),
    translations: entry.translations.map(translation => normalizeSearch(translation.text)),
  }));
}

const spanishOrder = new Intl.Collator("es");
const resultLimit = 100;

export function searchDictionary(index: SearchEntry[], normalizedQuery: string): { count: number; entries: Entry[] } {
  if (!normalizedQuery) return { count: 0, entries: [] };
  const matches: { entry: Entry; rank: number }[] = [];
  for (const { entry, word, translations } of index) {
    const rank = word === normalizedQuery ? 0 : word.startsWith(normalizedQuery) ? 1 :
      word.includes(normalizedQuery) ? 2 : translations.some(text => text.includes(normalizedQuery)) ? 3 : -1;
    if (rank >= 0) matches.push({ entry, rank });
  }
  matches.sort((a, b) => a.rank - b.rank || spanishOrder.compare(a.entry.word, b.entry.word));
  return { count: matches.length, entries: matches.slice(0, resultLimit).map(match => match.entry) };
}

export function highlightMatch(value: string, normalizedQuery: string): { before: string; match: string; after: string } | null {
  if (!normalizedQuery) return null;
  const start = normalizeSearch(value).indexOf(normalizedQuery);
  if (start < 0) return null;
  const offsets: { start: number; end: number }[] = [];
  let offset = 0;
  for (const character of value) {
    const end = offset + character.length;
    const width = normalizeSearch(character).length;
    for (let i = 0; i < width; i++) offsets.push({ start: offset, end });
    // Keep a decomposed accent in the same element as its letter.
    const previous = offsets[offsets.length - 1];
    if (width === 0 && previous) previous.end = end;
    offset = end;
  }
  const first = offsets[start];
  const last = offsets[start + normalizedQuery.length - 1];
  if (!first || !last) return null;
  return { before: value.slice(0, first.start), match: value.slice(first.start, last.end), after: value.slice(last.end) };
}
