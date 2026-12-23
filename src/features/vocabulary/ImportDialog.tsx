import { useEffect, useRef, useState } from "preact/hooks";
import type { VocabularyImport, VocabularySelection, VocabularySource, VocabularyWord } from "../../infrastructure/api";
import { Modal } from "../contributions/Modal";
import { errorMessage } from "../contributions/model";
import { useDictionaryContext } from "../dictionary/context";

type Props = { dismiss: () => void; refreshDictionary: () => Promise<void> };
type List<T> = { items: T[]; next: string | null };

export function ImportDialog({ dismiss, refreshDictionary }: Props) {
  const { api } = useDictionaryContext();
  const lifetime = useRef<AbortController>();
  const running = useRef(false);
  const listing = useRef(false);
  const pause = useRef(false);
  const [sources, setSources] = useState<List<VocabularySource>>();
  const [jobs, setJobs] = useState<List<VocabularyImport>>();
  const [recent, setRecent] = useState<VocabularyImport[]>([]);
  const [words, setWords] = useState<List<VocabularyWord>>();
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [selection, setSelection] = useState<VocabularySelection>();
  const [job, setJob] = useState<VocabularyImport>();
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [wordPage, setWordPage] = useState<string>();
  const [requestNumber, setRequestNumber] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  async function loadLists(kind: "sources" | "jobs" | "both") {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || listing.current) return;
    listing.current = true;
    setError("");
    const tasks = [];
    if (kind !== "jobs") tasks.push(api.vocabularySources(kind === "sources" ? sources?.next ?? undefined : undefined, signal)
      .then(page => { if (!signal.aborted) setSources(old => ({ ...page, items: kind === "sources" ? [...old?.items ?? [], ...page.items] : page.items })); }));
    if (kind !== "sources") tasks.push(api.vocabularyImports(kind === "jobs" ? jobs?.next ?? undefined : undefined, signal)
      .then(page => {
        if (signal.aborted) return;
        setJobs(old => ({ next: page.next, items: kind === "jobs" ? [...old?.items ?? [], ...page.items] : page.items }));
        if (kind === "both") setRecent(page.recent);
      }));
    try {
      await Promise.all(tasks);
    } catch (issue) {
      if (!signal.aborted) setError(errorMessage(issue));
    } finally {
      listing.current = false;
    }
  }

  useEffect(() => { void loadLists("both"); }, [api]);

  useEffect(() => {
    if (!source) return;
    const request = new AbortController();
    setLoading(true);
    setError("");
    void api.vocabularyWords(source, term, wordPage, request.signal).then(page => {
      if (!request.signal.aborted) setWords(old => ({ ...page, items: wordPage === undefined ? page.items : [...old?.items ?? [], ...page.items] }));
    }).catch(issue => {
      if (!request.signal.aborted) setError(errorMessage(issue));
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [api, source, term, wordPage, requestNumber]);

  function selectSource(id: string) {
    setSource(id);
    setSelected([]);
    setWords(undefined);
    setSearch("");
    setTerm("");
    setWordPage(undefined);
    setConfirming(false);
  }

  function choose(all: boolean) {
    const header = { id: crypto.randomUUID(), sourceId: source };
    const next: VocabularySelection = all ? { ...header, mode: "all" } : { ...header, mode: "selected", words: selected };
    setSelection(next);
    setConfirming(false);
    void run(undefined, next);
  }

  async function run(current?: VocabularyImport, pending?: VocabularySelection) {
    const signal = lifetime.current?.signal;
    if (!signal || signal.aborted || running.current || (!current && !pending)) return;
    running.current = true;
    pause.current = false;
    setWorking(true);
    setError("");
    let publishing = false;
    try {
      let next = current ?? await api.startVocabularyImport(pending!, signal);
      if (signal.aborted) return;
      setSelection(undefined);
      setJob(next);
      while (!next.complete && !pause.current && !signal.aborted && navigator.onLine && !document.hidden) {
        publishing = true;
        next = await api.advanceVocabularyImport(next.id, next.cursor, signal);
        if (!signal.aborted) setJob(next);
      }
    } catch (issue) {
      if (!signal.aborted) setError(errorMessage(issue));
    } finally {
      running.current = false;
      if (!signal.aborted) {
        setWorking(false);
        if (publishing) void refreshDictionary();
      }
    }
  }

  const canBrowse = !job && !selection;
  const sourceName = sources?.items.find(item => item.id === source)?.name;
  const title = "Importar vocabulario existente";

  return <Modal id="vocabulary-import-dialog" title={title} onDismiss={dismiss}>
    <div class="field-list">
      {error && <p role="alert">{error}</p>}
      {job && <>
        <p>{job.sourceName}</p>
        <p role="status" aria-live="polite">
          {job.complete ? "Importación completada." : working ? "Importando…" : "Importación pausada."}{" "}
          Incorporadas: {job.imported}. Ya existentes: {job.skipped}.
        </p>
        {!job.complete && (working
          ? <button class="suggestion-button" onClick={() => { pause.current = true; }}>Pausar después del lote</button>
          : <button class="suggestion-button" onClick={() => void run(job)}>Continuar importación</button>)}
        {!working && <button class="suggestion-button" onClick={() => {
          setJob(undefined);
          setSelected([]);
          void loadLists("both");
        }}>Volver a las importaciones</button>}
      </>}
      {selection && (working ? <p role="status">Preparando importación…</p> : <div class="dialog-actions">
        <button class="suggestion-button" onClick={() => void run(undefined, selection)}>Reintentar solicitud</button>
        <button class="suggestion-button" onClick={() => { setSelection(undefined); void loadLists("both"); }}>Volver</button>
      </div>)}
      {canBrowse && <>
        {jobs && jobs.items.length > 0 && <section aria-label="Importaciones pendientes" class="field-list">
          <h3>Importaciones pendientes</h3>
          {jobs.items.map(item => <div key={item.id} class="panel-item">
            <span>{item.sourceName} · {item.imported} incorporadas · {item.skipped} ya existentes</span>
            <button class="suggestion-button" onClick={() => setJob(item)}>Ver progreso</button>
          </div>)}
          {jobs.next && <button class="suggestion-button" onClick={() => void loadLists("jobs")}>Ver más importaciones</button>}
        </section>}
        {recent.length > 0 && <details>
          <summary>Importaciones completadas recientes</summary>
          <ul>{recent.map(item => <li key={item.id}>
            {item.sourceName} · {item.imported} incorporadas · {item.skipped} ya existentes
          </li>)}</ul>
        </details>}
        {!sources && (error ? <button class="suggestion-button" onClick={() => void loadLists("both")}>Reintentar</button>
          : <p role="status">Cargando diccionarios de origen…</p>)}
        {sources && sources.items.length === 0 && <p>No hay otros diccionarios activos con el mismo idioma principal.</p>}
        {sources && sources.items.length > 0 && <label>Diccionario de origen
          <select value={source} onChange={event => selectSource(event.currentTarget.value)}>
            <option value="">Selecciona un diccionario</option>
            {sources.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {sources?.next && <button class="suggestion-button" onClick={() => void loadLists("sources")}>Ver más diccionarios</button>}
        {source && <>
          <form onSubmit={event => {
            event.preventDefault();
            setTerm(search.trim());
            setWordPage(undefined);
            setRequestNumber(number => number + 1);
            setWords(undefined);
          }}>
            <label>Buscar por inicio de palabra (escritura exacta)
              <input type="search" value={search} maxLength={200} onInput={event => setSearch(event.currentTarget.value)}/>
            </label>
            <button class="suggestion-button" disabled={loading}>Buscar</button>
          </form>
          {loading && <p role="status">Cargando palabras…</p>}
          {words?.items.length === 0 && <p>No se encontraron palabras.</p>}
          {!!words?.items.length && <ul class="vocabulary-options" aria-label="Palabras publicadas">
            {words.items.map(item => <li key={item.id}><label>
              <input type="checkbox" checked={selected.includes(item.id)}
                disabled={selected.length >= 100 && !selected.includes(item.id)}
                onChange={event => setSelected(event.currentTarget.checked
                  ? [...selected, item.id] : selected.filter(id => id !== item.id))}/>
              <span>{item.word}</span>
            </label></li>)}
          </ul>}
          {words?.next && <button class="suggestion-button" disabled={loading}
            onClick={() => setWordPage(words.next ?? undefined)}>Ver más palabras</button>}
          <p>{selected.length} de 100 palabras seleccionadas.</p>
          {selected.length > 0 && <button class="suggestion-button" onClick={() => setSelected([])}>Limpiar selección</button>}
          <p>Las palabras se incorporan sin traducciones. Se omiten las que ya existen en este diccionario.</p>
          <div class="dialog-actions">
            <button class="suggestion-button" disabled={!selected.length} onClick={() => choose(false)}>Importar selección</button>
            <button class="suggestion-button" onClick={() => setConfirming(true)}>Importar todo el origen</button>
          </div>
          {confirming && <div class="panel-item">
            <p>¿Importar todo el vocabulario publicado de {sourceName}? Puedes pausar y continuar esta importación.</p>
            <div class="dialog-actions">
              <button class="suggestion-button" onClick={() => choose(true)}>Confirmar importación completa</button>
              <button class="suggestion-button" onClick={() => setConfirming(false)}>Cancelar</button>
            </div>
          </div>}
        </>}
      </>}
      <div class="dialog-actions"><button class="suggestion-button" onClick={dismiss}>Cerrar</button></div>
    </div>
  </Modal>;
}
