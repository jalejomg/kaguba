import { useDictionaryContext } from "../dictionary/context";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Entry, Operation, Translation } from "../../../backend/types";
import { highlightMatch, normalizeSearch, prepareSearch, searchDictionary } from "./search";
import type { useDictionary } from "./useDictionary";

type OpenContribution = (operation: Operation, entry?: Entry, translation?: Translation, initialWord?: string) => void;

function Highlight({ value, query }: { value: string; query: string }) {
  const match = highlightMatch(value, query);
  return match ? <>{match.before}<mark>{match.match}</mark>{match.after}</> : <>{value}</>;
}

function ResultRow({ entry, query, open }: { entry: Entry; query: string; open: OpenContribution }) {
  return (
    <li class="result-row">
      <span class="result-word"><Highlight value={entry.word} query={query} /></span>
      <div class="translation-list">
        {entry.translations.length === 0 && <span class="is-missing">Sin traducción todavía.</span>}
        {entry.translations.map(translation => (
          <div class="translation-line" key={translation.id}>
            <span class="result-translation"><Highlight value={translation.text} query={query} /></span>
            <button class="suggestion-button" type="button"
              onClick={() => open("update_translation", entry, translation)}>Editar traducción</button>
          </div>
        ))}
      </div>
      <div class="row-actions">
        <button class="suggestion-button" type="button" onClick={() => open("update_word", entry)}>Editar palabra</button>
        <button class="suggestion-button" type="button"
          onClick={() => open("add_translation", entry)}>Agregar traducción</button>
      </div>
    </li>
  );
}

export function DictionarySearch({ dictionary, open }: { dictionary: ReturnType<typeof useDictionary>; open: OpenContribution }) {
  const {summary} = useDictionaryContext();
  const { snapshot, status, refresh } = dictionary;
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const composing = useRef(false);
  const [hasText, setHasText] = useState(false);
  const [query, setQuery] = useState("");
  const entries = snapshot?.entries;
  const findMatches = useMemo(() => {
    let index: ReturnType<typeof prepareSearch> | undefined;
    return (normalizedQuery: string) => entries && normalizedQuery
      ? searchDictionary(index ??= prepareSearch(entries), normalizedQuery)
      : null;
  }, [entries]);
  const result = useMemo(() => findMatches(query), [findMatches, query]);
  const rows = useMemo(() => result?.entries.map(entry => <ResultRow key={entry.id} entry={entry} query={query} open={open} />),
    [result, query, open]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function updateQuery(value: string) {
    setHasText(Boolean(value));
    clearTimeout(timer.current);
    if (!composing.current) timer.current = setTimeout(() => setQuery(normalizeSearch(value.trim())), 80);
  }

  function clear() {
    clearTimeout(timer.current);
    setHasText(false);
    setQuery("");
    if (input.current) {
      input.current.value = "";
      input.current.focus();
    }
  }

  let resultCount = "Escribe para empezar a buscar.";
  if (entries?.length === 0 && !query) resultCount = "Este diccionario aún no tiene entradas. Puedes proponer la primera palabra.";
  if (query) {
    resultCount = result
      ? `${result.count} ${result.count === 1 ? "resultado" : "resultados"}${result.count > 100 ? " · se muestran los primeros 100" : ""}`
      : "El diccionario aún no está disponible.";
  }

  return (
    <>
      <section class="search-section" aria-labelledby="page-title">
        <h1 id="page-title">Busca en el diccionario</h1>
        <p class="intro">Busca palabras en {summary.primaryName} o {summary.targetName}. La búsqueda ignora mayúsculas y tildes.</p>
        <form id="search-form" class="search-form" role="search" autoComplete="off" onSubmit={event => event.preventDefault()}>
          <label class="visually-hidden" for="search-input">Buscar una palabra</label>
          <input ref={input} id="search-input" name="q" type="search" placeholder="Escribe una palabra…"
            aria-controls="results" aria-describedby="result-count"
            onCompositionStart={() => { composing.current = true; clearTimeout(timer.current); }}
            onCompositionEnd={event => { composing.current = false; updateQuery(event.currentTarget.value); }}
            onInput={event => updateQuery(event.currentTarget.value)} />
          <button id="clear-search" class="clear-search" type="button" aria-label="Limpiar búsqueda" hidden={!hasText}
            onClick={clear}>×</button>
        </form>
        <p id="result-count" class="result-count" aria-live="polite">{resultCount}</p>
        <p id="data-status" class="data-status" role="status">{status}</p>
        <button id="sync-dictionary" class="suggestion-button" type="button" onClick={() => void refresh()}>
          Actualizar diccionario
        </button>
        <div class="new-word-suggestion">
          <button id="new-word" class="suggestion-button" type="button"
            onClick={() => open("create_entry", undefined, undefined, input.current?.value.trim())}>Agregar palabra</button>
        </div>
      </section>
      <ul id="results" class="results" aria-label="Resultados de búsqueda">{rows}</ul>
    </>
  );
}
