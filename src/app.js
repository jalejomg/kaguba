"use strict";

(() => {
  const id = "kogui-es";
  const $ = selector => document.querySelector(selector);
  const search = $("#search-input"), results = $("#results"), status = $("#data-status");
  let snapshot = null, persistent = true, syncing = null;
  const el = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  function action(label, fn) {
    const button = el("button", label, "suggestion-button");
    button.type = "button";
    button.addEventListener("click", fn);
    return button;
  }
  function highlight(parent, value, query) {
    let normalized = "", offsets = [], offset = 0;
    for (const char of value) {
      const n = DictionaryCore.normalizeSearch(char);
      normalized += n;
      for (let i = 0; i < n.length; i++) offsets.push([offset, offset + char.length]);
      offset += char.length;
    }
    const start = normalized.indexOf(query);
    if (start < 0 || !query) { parent.textContent = value; return; }
    const a = offsets[start][0], b = offsets[start + query.length - 1][1];
    parent.append(document.createTextNode(value.slice(0, a)), el("mark", value.slice(a, b)), document.createTextNode(value.slice(b)));
  }
  function render() {
    const query = DictionaryCore.normalizeSearch(search.value.trim());
    $("#clear-search").hidden = !search.value;
    results.replaceChildren();
    if (!query) { $("#result-count").textContent = "Escribe para empezar a buscar."; return; }
    if (!snapshot) { $("#result-count").textContent = "El diccionario aún no está disponible."; return; }
    const matches = [];
    for (const entry of snapshot.entries) {
      const word = DictionaryCore.normalizeSearch(entry.word);
      const rank = word === query ? 0 : word.startsWith(query) ? 1 : word.includes(query) ? 2 :
        entry.translations.some(t => DictionaryCore.normalizeSearch(t.text).includes(query)) ? 3 : -1;
      if (rank >= 0) matches.push({ entry, rank });
    }
    matches.sort((a, b) => a.rank - b.rank || a.entry.word.localeCompare(b.entry.word, "es"));
    $("#result-count").textContent = matches.length + (matches.length === 1 ? " resultado" : " resultados") +
      (matches.length > 100 ? " · se muestran los primeros 100" : "");
    const fragment = document.createDocumentFragment();
    for (const { entry } of matches.slice(0, 100)) {
      const row = el("li", undefined, "result-row");
      const word = el("span", undefined, "result-word");
      highlight(word, entry.word, query);
      row.append(word);
      const translations = el("div", undefined, "translation-list");
      if (!entry.translations.length) translations.append(el("span", "Sin traducción todavía.", "is-missing"));
      for (const t of entry.translations) {
        const line = el("div", undefined, "translation-line");
        const label = el("span", undefined, "result-translation");
        highlight(label, t.text, query);
        line.append(label, action("Editar traducción", () => KoguiContributions.open("update_translation", entry, t)));
        translations.append(line);
      }
      const actions = el("div", undefined, "row-actions");
      actions.append(
        action("Editar palabra", () => KoguiContributions.open("update_word", entry)),
        action("Agregar traducción", () => KoguiContributions.open("add_translation", entry))
      );
      row.append(translations, actions);
      fragment.append(row);
    }
    results.append(fragment);
  }
  function showSnapshot(next) {
    snapshot = next;
    render();
  }
  async function fetchWithTimeout(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw Error("No se pudo conectar.");
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  async function synchronize() {
    if (syncing) return syncing;
    syncing = (async () => {
      if (!snapshot) return;
      let head;
      for (;;) {
        const page = await fetchWithTimeout("/api/dictionaries/" + id + "/changes?since=" + snapshot.revision +
          (head === undefined ? "" : "&until=" + head));
        if (head === undefined) head = page.head;
        if (!Number.isSafeInteger(head) || page.head !== head || page.revision > head)
          throw Error("Historial no válido.");
        const next = DictionaryCore.applyChanges(snapshot, page);
        if (page.revision !== page.from && persistent) {
          const committed = await DictionaryStorage.commitPage(id, page);
          if (!committed) {
            const latest = await DictionaryStorage.load(id);
            if (!latest) throw Error("No se pudo leer la copia local.");
            showSnapshot(latest);
            head = undefined;
            continue;
          }
        }
        if (page.revision !== page.from) showSnapshot(next);
        if (snapshot.revision === head) break;
        if (page.revision === page.from) throw Error("Faltan cambios en el historial.");
      }
      status.textContent = "Diccionario actualizado · revisión " + snapshot.revision +
        (persistent ? " · disponible sin conexión." : " · almacenamiento local no disponible.");
    })().catch(() => {
      if (snapshot) status.textContent = "Copia local disponible · revisión " + snapshot.revision + " · sin sincronizar.";
    }).finally(() => { syncing = null; });
    return syncing;
  }
  async function initialize() {
    try { showSnapshot(await DictionaryStorage.load(id)); }
    catch { persistent = false; }
    if (!snapshot) {
      try {
        // The service worker also keeps this seed available for the first offline launch.
        const response = await fetch("./dictionary.json");
        if (!response.ok) throw Error();
        const seed = await response.json();
        if (seed.dictionaryId !== id || !Array.isArray(seed.entries)) throw Error();
        if (persistent) {
          try {
            await DictionaryStorage.initialize(seed);
            showSnapshot(await DictionaryStorage.load(id));
          } catch { persistent = false; showSnapshot(seed); }
        } else showSnapshot(seed);
      } catch {
        status.textContent = "No se pudo cargar el diccionario. Conéctate e inténtalo de nuevo.";
        return;
      }
    }
    status.textContent = "Copia local · revisión " + snapshot.revision;
    await synchronize();
  }
  $("#search-form").addEventListener("submit", event => event.preventDefault());
  let timer;
  search.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(render, 80); });
  $("#clear-search").addEventListener("click", () => { search.value = ""; render(); search.focus(); });
  $("#new-word").addEventListener("click", () => KoguiContributions.open("create_entry", null, null, search.value.trim()));
  window.KoguiApp = { refresh: synchronize };
  $("#sync-dictionary").addEventListener("click", synchronize);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) synchronize(); });
  window.addEventListener("online", synchronize);
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  }
  initialize();
})();
