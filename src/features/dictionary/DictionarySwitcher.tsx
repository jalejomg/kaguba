import { useEffect, useRef, useState } from "preact/hooks";
import { platformApi, type CatalogDictionary } from "../../infrastructure/api";
import { ActionIcon } from "../../ui/ActionIcon";
import { errorMessage } from "../contributions/model";
import { useDictionaryContext } from "./context";
import { usePackDownloads } from "./usePackDownloads";
import { packSummary, usePacks } from "./usePacks";

const alphabetically = new Intl.Collator("es");

function pairName(item: CatalogDictionary) {
  return item.primaryName + "/" + item.targetName;
}

export function DictionarySwitcher({ online }: { online: boolean }) {
  const { summary } = useDictionaryContext();
  const { packs, storageError } = usePacks();
  const { jobs, download, cancel } = usePackDownloads();
  const panel = useRef<HTMLDetailsElement>(null);
  const button = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<CatalogDictionary[]>([]);
  const [load, setLoad] = useState({ pending: false, error: "" });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open || !online) return;
    const controller = new AbortController();
    setLoad({ pending: true, error: "" });
    async function browse() {
      const items: CatalogDictionary[] = [];
      let offset: number | null = 0;
      while (offset !== null && !controller.signal.aborted) {
        const page = await platformApi.catalog(offset, controller.signal);
        items.push(...page.items);
        offset = page.nextOffset;
      }
      if (!controller.signal.aborted) {
        setCatalog(items);
        setLoad({ pending: false, error: "" });
      }
    }
    void browse().catch(error => {
      if (!controller.signal.aborted) setLoad({ pending: false, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [open, online, retry]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (panel.current && event.target instanceof Node && !panel.current.contains(event.target)) panel.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !panel.current?.open) return;
      panel.current.open = false;
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    panel.current?.addEventListener("keydown", escape);
    const details = panel.current;
    return () => {
      document.removeEventListener("pointerdown", outside);
      details?.removeEventListener("keydown", escape);
    };
  }, [open]);

  const local = new Map(packs.map(pack => [pack.dictionaryId, pack]));
  const downloaded = new Map(packs.flatMap(pack => {
    const item = packSummary(pack);
    return pack.complete && !pack.unavailable && item ? [[item.id, item] as const] : [];
  }));
  const published = new Map(catalog.map(item => [item.id, item]));
  const entries = new Map([[summary.id, summary], ...published]);
  for (const [id, item] of downloaded) if (!entries.has(id)) entries.set(id, item);
  const items = [...entries.values()].filter(item => !local.get(item.id)?.unavailable || published.has(item.id))
    .sort((a, b) => Number(downloaded.has(b.id)) - Number(downloaded.has(a.id)) || alphabetically.compare(pairName(a), pairName(b)));

  return <details class="dictionary-switcher" ref={panel} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary ref={button} title="Cambiar diccionario">
      <span>{pairName(summary)}</span><ActionIcon name="chevron"/>
    </summary>
    <nav class="dictionary-switcher-panel" aria-label="Cambiar diccionario">
      {storageError && <p role="status">No se pudo consultar el almacenamiento local.</p>}
      <ul>
        {items.map(item => {
          const current = summary.id === item.id;
          const ready = downloaded.has(item.id);
          const job = jobs[item.id];
          const name = pairName(item);
          const downloadTitle = (local.get(item.id)?.complete === false ? "Reanudar descarga de " : "Descargar ") + name;
          return <li key={item.id}>
            <div class="dictionary-switcher-row">
              {online || ready ? <a href={"/" + item.slug} aria-current={current ? "page" : undefined}>{name}</a>
                : <span>{name}</span>}
              {ready ? <span class="downloaded-icon" role="img" aria-label="Disponible sin conexión" title="Disponible sin conexión">
                <ActionIcon name="downloaded"/>
              </span> : job?.running ? <button class="icon-button" type="button" onClick={() => cancel(item.id)}
                aria-label={"Pausar descarga de " + name} title={"Pausar descarga de " + name}><ActionIcon name="pause"/></button>
                : <button class="icon-button" type="button" disabled={!online || current} onClick={() => download(item)}
                  aria-label={downloadTitle} title={downloadTitle}><ActionIcon name="download"/></button>}
            </div>
            {job && <p role="status">{job.status}{job.progress && " · " + job.progress.revision + " de " + job.progress.head}</p>}
          </li>;
        })}
      </ul>
      {online && load.pending && <p role="status">Cargando diccionarios…</p>}
      {online && load.error && <p role="alert">{load.error} <button type="button" class="suggestion-button"
        onClick={() => setRetry(value => value + 1)}>Reintentar</button></p>}
      {!online && <p>Conéctate para consultar el catálogo y descargar diccionarios.</p>}
    </nav>
  </details>;
}
