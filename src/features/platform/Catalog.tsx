import { useEffect, useState } from "preact/hooks";
import { platformApi } from "../../infrastructure/api";
import { ActionIcon } from "../../ui/ActionIcon";
import { normalizeSearch } from "../dictionary/core.mts";
import { removePack } from "../dictionary/storage";
import { usePackDownloads } from "../dictionary/usePackDownloads";
import { packSummary, usePacks } from "../dictionary/usePacks";
import { Pagination } from "./Requests";
import { useResource } from "./resources";

export function Catalog() {
  const [offset,setOffset] = useState(0);
  const [search,setSearch] = useState("");
  const [query,setQuery] = useState("");
  const [online,setOnline] = useState(navigator.onLine);
  const { jobs, report, download, cancel } = usePackDownloads();
  const {packs,storageError} = usePacks();
  const result = useResource(signal => online
    ? platformApi.catalog(offset,signal,query)
    : Promise.resolve({items:[],nextOffset:null}), [offset,query,online]);

  useEffect(() => {
    const connectivity = () => setOnline(navigator.onLine);
    addEventListener("online", connectivity);
    addEventListener("offline", connectivity);
    return () => {
      removeEventListener("online", connectivity);
      removeEventListener("offline", connectivity);
    };
  }, []);

  async function remove(id: string) {
    if (jobs[id]?.running) cancel(id);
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
              {pack.complete && !pack.unavailable && <a class="icon-button" href={"/"+item.slug} aria-label="Abrir sin conexión" title="Abrir sin conexión"><ActionIcon name="book"/></a>}
              {job?.running ? <button class="icon-button" type="button" onClick={() => cancel(item.id)}
                    aria-label="Pausar descarga" title="Pausar descarga"><ActionIcon name="pause"/></button> :
                !pack.complete && !pack.unavailable && online &&
                  <button class="icon-button" type="button" onClick={() => download(item)}
                    aria-label="Reanudar descarga" title="Reanudar descarga"><ActionIcon name="download"/></button>}
              <button class="icon-button" type="button" onClick={() => void remove(item.id)}
                aria-label="Quitar copia local" title="Quitar copia local"><ActionIcon name="remove"/></button>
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
          <button class="icon-button primary-action" type="submit" aria-label="Buscar" title="Buscar"><ActionIcon name="search"/></button>
          {query && <button class="icon-button" type="button" aria-label="Limpiar" title="Limpiar"
            onClick={() => {setSearch("");setQuery("");setOffset(0);}}><ActionIcon name="clear"/></button>}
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
                  <a class="icon-button" href={"/"+item.slug} aria-label="Abrir diccionario" title="Abrir diccionario"><ActionIcon name="book"/></a>
                  {!pack && (job?.running
                    ? <button class="icon-button" type="button" onClick={() => cancel(item.id)}
                    aria-label="Pausar descarga" title="Pausar descarga"><ActionIcon name="pause"/></button>
                    : <button class="icon-button" type="button" onClick={() => download(item)}
                      aria-label="Descargar" title="Descargar"><ActionIcon name="download"/></button>)}
                </div>
              </article>;
            })}
          </div>
          <Pagination offset={offset} next={result.data.nextOffset} onChange={setOffset} icons/>
        </>}
      </>}
    </section>
    <p><a href="/#solicitar">Solicitar otro par de idiomas</a></p>
  </>;
}
