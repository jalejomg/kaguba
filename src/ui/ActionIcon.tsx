const paths = {
  account: "M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 20v-1a7 7 0 0 1 14 0v1",
  login: "M14 5h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4M3 12h12m-4-4 4 4-4 4",
  home: "m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm6 11v-7h6v7",
  chevron: "m6 9 6 6 6-6",
  download: "M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3",
  downloaded: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-13 0 3 3 5-6",
  pause: "M9 5v14m6-14v14",
  remove: "M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5",
  book: "M12 6c-2-2-5-3-9-2v14c4-1 7 0 9 2 2-2 5-3 9-2V4c-4-1-7 0-9 2Zm0 0v14",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 4 6 6",
  clear: "m6 6 12 12M18 6 6 18",
  previous: "m15 6-6 6 6 6",
  next: "m9 6 6 6-6 6",
} as const;

export function ActionIcon({ name }: { name: keyof typeof paths }) {
  return <svg class="action-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d={paths[name]}/>
  </svg>;
}

export function CatalogLogo({ wordmark = false }: { wordmark?: boolean }) {
  return <a class="brand catalog-logo" href="/list" aria-label="Catálogo de diccionarios" title="Catálogo de diccionarios">
    <span class="brand-mark" aria-hidden="true">K</span>
    {wordmark && <span aria-hidden="true">Kaugian</span>}
  </a>;
}
