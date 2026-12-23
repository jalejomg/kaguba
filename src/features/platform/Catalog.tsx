import { useState } from "preact/hooks";
import { platformApi } from "../../infrastructure/api";
import { normalizeSearch } from "../dictionary/core.mts";
import { Pagination } from "./Requests";
import { useResource } from "./resources";

export function Catalog() {
  const [offset,setOffset]=useState(0);
  const [search,setSearch]=useState("");
  const [query,setQuery]=useState("");
  const result=useResource(signal=>platformApi.catalog(offset,signal,query),[offset,query]);
  return <>
    <h1>Diccionarios</h1>
    <form class="platform-search" role="search" onSubmit={event=>{
      event.preventDefault();setOffset(0);setQuery(normalizeSearch(search.trim()));
    }}>
      <label>Buscar por idioma<input type="search" maxLength={50} value={search} onInput={event=>setSearch(event.currentTarget.value)}/></label>
      <button class="suggestion-button primary-action" type="submit">Buscar</button>
      {query && <button class="suggestion-button" type="button" onClick={()=>{setSearch("");setQuery("");setOffset(0);}}>Limpiar</button>}
    </form>
    {result.error && <p role="alert">{result.error}</p>}
    {!result.data && !result.error && <p role="status">Cargando diccionarios…</p>}
    {result.data && <>
      <div class="platform-grid">
        {!result.data.items.length && <p>No se encontraron diccionarios para esta búsqueda.</p>}
        {result.data.items.map(item=><article class="platform-card" key={item.id}>
          <h2>{item.primaryName} / {item.targetName}</h2>
          <a class="suggestion-button" href={"/"+item.slug}>Abrir diccionario</a>
        </article>)}
      </div>
      <Pagination offset={offset} next={result.data.nextOffset} onChange={setOffset}/>
    </>}
    <p><a href="/#solicitar">Solicitar otro par de idiomas</a></p>
  </>;
}
