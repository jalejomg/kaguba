import { useEffect, useRef, useState } from "preact/hooks";
import { platformApi, type CatalogDictionary } from "../../infrastructure/api";
import { normalizeSearch } from "../dictionary/core.mts";
import { removePack } from "../dictionary/storage";
import { createDictionary, type DictionaryState } from "../dictionary/synchronization";
import { packSummary, usePacks } from "../dictionary/usePacks";
import { Pagination } from "./Requests";
import { useResource } from "./resources";

export function Catalog() {
  const [offset,setOffset] = useState(0);
  const [search,setSearch] = useState("");
  const [query,setQuery] = useState("");
  const [online,setOnline] = useState(navigator.onLine);
  const [jobs,setJobs] = useState<Record<string,DictionaryState & {running?:boolean}>>({});
  const controllers = useRef(new Map<string,AbortController>());
  const {packs,storageError} = usePacks();
  const result = useResource(signal => online
    ? platformApi.catalog(offset,signal,query)
    : Promise.resolve({items:[],nextOffset:null}), [offset,query,online]);

  useEffect(() => {
    const connectivity = () => setOnline(navigator.onLine);
    const running = controllers.current;
    addEventListener("online", connectivity);
    addEventListener("offline", connectivity);
    return () => {
      removeEventListener("online", connectivity);
      removeEventListener("offline", connectivity);
      for (const controller of running.values()) controller.abort();
      running.clear();
    };
  }, []);

  function report(id: string, result: DictionaryState & {running?:boolean}) {
    setJobs(previous => ({...previous, [id]:result}));
  }
  function download(item: CatalogDictionary) {
    if (controllers.current.has(item.id) || !navigator.onLine) return;
    const controller = new AbortController();
    controllers.current.set(item.id, controller);
    let state: DictionaryState = { snapshot:null, status:"Preparando la descarga…" };
    report(item.id,{...state,running:true});
    const run = createDictionary(next => {
      state = next;
      report(item.id,{...next,running:true});
    },controller.signal,item.id,undefined,{summary:item,requireStorage:true});
    void run().finally(() => {
      if (controllers.current.get(item.id) !== controller) return;
      controllers.current.delete(item.id);
      if (!controller.signal.aborted) report(item.id,{...state,running:false});
    });
  }
  function cancel(id: string) {
    controllers.current.get(id)?.abort();
    controllers.current.delete(id);
    report(id,{snapshot:null,status:"Descarga pausada."});
  }
  async function remove(id: string) {
    if (controllers.current.has(id)) cancel(id);
    try {
      await removePack(id);
      report(id,{snapshot:null,status:"Copia local eliminada."});
    } catch {
      report(id,{snapshot:null,status:"No se pudo eliminar la copia local."});
    }
  }

  const downloads = packs.flatMap(pack => {
    const item = packSummary(pack);
    return item ? [{ pack,item }] : [];
  });

  return <>
    <h1>Diccionarios</h1>
    <section aria-labelledby="downloaded-dictionaries">
      <h2 id="downloaded-dictionaries">Descargas en este dispositivo</h2>
      {storageError && <p role="status">No se pudo consultar el almacenamiento local.</p>}
      {!downloads.length && !storageError && <p>Aún no hay copias locales.</p>}
      <div class="platform-grid">
        {downloads.map(({pack,item}) => {
          const job = jobs[item.id];
          return <article class="platform-card" key={item.id}>
            <h3>{item.primaryName} / {item.targetName}</h3>
            <p>{pack.unavailable ? "No disponible temporalmente." :
              pack.complete ? "Disponible sin conexión · revisión " + pack.revision : "Descarga pendiente · revisión " + pack.revision}</p>
            {job && <p role="status">{job.status}{job.progress && " · " + job.progress.revision + " de " + job.progress.head}</p>}
            <div class="platform-actions">
              {pack.complete && !pack.unavailable && <a class="suggestion-button" href={"/"+item.slug}>Abrir sin conexión</a>}
              {job?.running ? <button class="suggestion-button" type="button" onClick={() => cancel(item.id)}>Pausar descarga</button> :
                !pack.complete && !pack.unavailable && online &&
                  <button class="suggestion-button" type="button" onClick={() => download(item)}>Reanudar descarga</button>}
              <button class="suggestion-button" type="button" onClick={() => void remove(item.id)}>Quitar copia local</button>
            </div>
          </article>;
        })}
      </div>
    </section>
    <section aria-labelledby="catalog-title">
      <h2 id="catalog-title">Catálogo en línea</h2>
      {!online && <p role="status">Conéctate a internet para consultar el catálogo o descargar otros diccionarios.</p>}
      {online && <>
        <form class="platform-search" role="search" onSubmit={event => {
          event.preventDefault(); setOffset(0); setQuery(normalizeSearch(search.trim()));
        }}>
          <label>Buscar por idioma<input type="search" maxLength={50} value={search} onInput={event => setSearch(event.currentTarget.value)}/></label>
          <button class="suggestion-button primary-action" type="submit">Buscar</button>
          {query && <button class="suggestion-button" type="button" onClick={() => {setSearch("");setQuery("");setOffset(0);}}>Limpiar</button>}
        </form>
        {result.error && <p role="alert">{result.error} <button class="suggestion-button" type="button" onClick={result.reload}>Reintentar</button></p>}
        {!result.data && !result.error && <p role="status">Cargando diccionarios…</p>}
        {result.data && <>
          <div class="platform-grid">
            {!result.data.items.length && <p>No se encontraron diccionarios para esta búsqueda.</p>}
            {result.data.items.map(item => {
              const job = jobs[item.id];
              const pack = packs.find(pack => pack.dictionaryId === item.id);
              return <article class="platform-card" key={item.id}>
                <h3>{item.primaryName} / {item.targetName}</h3>
                {pack?.complete && <p>Descargado en este dispositivo</p>}
                {job && !pack && <p role="status">{job.status}{job.progress && " · " + job.progress.revision + " de " + job.progress.head}</p>}
                <div class="platform-actions">
                  <a class="suggestion-button" href={"/"+item.slug}>Abrir diccionario</a>
                  {!pack && (job?.running
                    ? <button class="suggestion-button" type="button" onClick={() => cancel(item.id)}>Pausar descarga</button>
                    : <button class="suggestion-button" type="button" onClick={() => download(item)}>Descargar</button>)}
                </div>
              </article>;
            })}
          </div>
          <Pagination offset={offset} next={result.data.nextOffset} onChange={setOffset}/>
        </>}
      </>}
    </section>
    <p><a href="/#solicitar">Solicitar otro par de idiomas</a></p>
  </>;
}
