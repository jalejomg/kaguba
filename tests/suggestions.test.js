const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const SuggestionLinks = require("../src/suggestions.js");

const template = "https://docs.google.com/forms/d/e/example/viewform?usp=pp_url" +
  "&entry.1=__KOGUI_WORD__&entry.2=__KOGUI_MEANING__&entry.3=__KOGUI_COMMENTS__";

test("genera enlaces prellenados y conserva caracteres especiales", () => {
  const url = new URL(SuggestionLinks.buildUrl(template, {
    word: "á & ñ", meaning: "árbol", comments: "Anterior: árbol",
  }));
  assert.equal(url.searchParams.get("entry.1"), "á & ñ");
  assert.equal(url.searchParams.get("entry.2"), "árbol");
  assert.equal(url.searchParams.get("entry.3"), "Anterior: árbol");
  const wordOnly = new URL(SuggestionLinks.buildUrl(template, { word: "casa" }));
  assert.equal(wordOnly.searchParams.has("entry.2"), false);
});

test("rechaza configuraciones incompletas o de otro sitio", () => {
  assert.equal(SuggestionLinks.buildUrl("", {}), null);
  assert.equal(SuggestionLinks.buildUrl(template.replace("docs.google.com", "example.com"), {}), null);
  assert.equal(SuggestionLinks.buildUrl(template.replace("__KOGUI_COMMENTS__", ""), {}), null);
});

test("acepta el enlace público de Google y rechaza otros sitios", () => {
  assert.equal(SuggestionLinks.getFormUrl("https://forms.gle/dgWjuBaRTQfq8dzC7"), "https://forms.gle/dgWjuBaRTQfq8dzC7");
  assert.equal(SuggestionLinks.getFormUrl("https://example.com/form"), null);
  assert.equal(SuggestionLinks.getFormUrl("https://forms.gle.evil.example/form"), null);
});

class Element {
  constructor(tag = "") {
    this.tag = tag;
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this.classList = { add() {} };
    this.value = "";
    this.hidden = false;
  }
  addEventListener(type, callback) { this.listeners[type] = callback; }
  dispatch(type) { return this.listeners[type]?.(); }
  append(...children) {
    for (const child of children) {
      if (child.tag === "fragment") this.children.push(...child.children);
      else this.children.push(child);
    }
  }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatch("close"); }
  focus() {}
}

function createApp(formTemplate = template, { online = true, probe = async () => ({ ok: true }) } = {}) {
  const elements = new Map();
  const select = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new Element(selector));
    return elements.get(selector);
  };
  const document = {
    querySelector: select,
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => ({ textContent: text }),
    createDocumentFragment: () => new Element("fragment"),
  };
  const navigations = [];
  const navigator = { onLine: online };
  const context = vm.createContext({
    document, URL, navigator, AbortController, setTimeout, clearTimeout,
    window: {
      KOGUI_SUGGESTION_FORM_TEMPLATE: formTemplate,
      KOGUI_SUGGESTION_FORM_URL: "https://forms.gle/dgWjuBaRTQfq8dzC7",
      location: { assign: (url) => navigations.push(url) },
    },
    localStorage: { getItem: () => null },
    fetch: (url, options) => options?.method === "HEAD" ? probe(url, options) : new Promise(() => {}),
    console: { warn() {}, error() {} },
  });
  for (const file of ["src/suggestions.js", "src/connectivity.js", "src/app.js"]) {
    vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  }
  vm.runInContext('dictionaryEntries = [{word:"ána", translation:"madre"}, {word:"bena", translation:""}];', context);
  const search = (value) => {
    select("#search-input").value = value;
    select("#search-input").dispatch("input");
  };
  return { select, search, navigations, navigator };
}

test("ofrece añadir palabras sin coincidencia exacta y prellena el formulario", async () => {
  const { select, search, navigations } = createApp();
  search("palabra nueva");
  assert.equal(select("#new-word-suggestion").hidden, false);
  select("#suggest-new-word").dispatch("click");
  assert.equal(select("#suggestion-dialog").open, true);
  await select("#continue-suggestion").dispatch("click");
  assert.equal(new URL(navigations[0]).searchParams.get("entry.1"), "palabra nueva");
  select("#cancel-suggestion").dispatch("click");
  assert.equal(select("#suggestion-dialog").open, false);
  search("an");
  assert.equal(select("#new-word-suggestion").hidden, false);
});

test("redirige al formulario público cuando no hay enlace prellenado", async () => {
  const { select, search, navigations } = createApp("");
  search("palabra nueva");
  select("#suggest-new-word").dispatch("click");
  await select("#continue-suggestion").dispatch("click");
  assert.equal(navigations[0], "https://forms.gle/dgWjuBaRTQfq8dzC7");
  assert.equal(select("#suggestion-prefill-note").hidden, false);
  assert.equal(select("#suggestion-unavailable").hidden, true);
  for (const word of ["ana", "bena"]) {
    select("#cancel-suggestion").dispatch("click");
    search(word);
    select("#results").children[0].children[2].dispatch("click");
    await select("#continue-suggestion").dispatch("click");
    assert.equal(navigations.at(-1), "https://forms.gle/dgWjuBaRTQfq8dzC7");
  }
});

test("la configuración local contiene un enlace válido", () => {
  const window = {};
  vm.runInNewContext(fs.readFileSync("src/suggestion-form-config.js", "utf8"), { window });
  assert.ok(SuggestionLinks.getFormUrl(window.KOGUI_SUGGESTION_FORM_URL));
  const url = new URL(SuggestionLinks.buildUrl(window.KOGUI_SUGGESTION_FORM_TEMPLATE, {
    word: "ána", meaning: "madre", comments: "Traducción anterior: madre",
  }));
  assert.equal(url.searchParams.get("entry.110539076"), "ána");
  assert.equal(url.searchParams.get("entry.1815224200"), "madre");
  assert.equal(url.searchParams.get("entry.24688299"), "Traducción anterior: madre");
});

test("ofrece traducción o corrección según la entrada", async () => {
  const { select, search, navigations } = createApp();
  search("ana");
  assert.equal(select("#new-word-suggestion").hidden, true);
  const edit = select("#results").children[0].children[2];
  assert.equal(edit.textContent, "Sugerir cambio de traducción");
  edit.dispatch("click");
  await select("#continue-suggestion").dispatch("click");
  const editUrl = new URL(navigations[0]);
  assert.equal(editUrl.searchParams.get("entry.1"), "ána");
  assert.equal(editUrl.searchParams.get("entry.2"), "madre");
  assert.match(editUrl.searchParams.get("entry.3"), /madre/);
  search("MADRE");
  assert.equal(select("#new-word-suggestion").hidden, true);
  select("#cancel-suggestion").dispatch("click");
  search("bena");
  const add = select("#results").children[0].children[2];
  assert.equal(add.textContent, "Sugerir traducción");
  add.dispatch("click");
  await select("#continue-suggestion").dispatch("click");
  const addUrl = new URL(navigations[1]);
  assert.equal(addUrl.searchParams.get("entry.1"), "bena");
  assert.equal(addUrl.searchParams.has("entry.2"), false);
});

test("avisa sin conexión y permite reintentar antes de redirigir", async () => {
  let probes = 0;
  const { select, search, navigations, navigator } = createApp(template, {
    online: false,
    probe: async () => { probes += 1; return { ok: true }; },
  });
  search("nueva");
  select("#suggest-new-word").dispatch("click");
  assert.equal(select("#connection-error").hidden, false);
  await select("#continue-suggestion").dispatch("click");
  assert.equal(probes, 0);
  assert.equal(navigations.length, 0);
  navigator.onLine = true;
  await select("#continue-suggestion").dispatch("click");
  assert.equal(probes, 1);
  assert.equal(navigations.length, 1);
});

test("bloquea la redirección si la red falla aunque el dispositivo esté conectado a Wi-Fi", async () => {
  const { select, search, navigations } = createApp(template, { probe: async () => { throw new Error("Sin internet"); } });
  search("nueva");
  select("#suggest-new-word").dispatch("click");
  await select("#continue-suggestion").dispatch("click");
  assert.equal(navigations.length, 0);
  assert.equal(select("#connection-error").hidden, false);
  assert.equal(select("#continue-suggestion").textContent, "Reintentar");
});

test("cancelar durante la comprobación evita una redirección tardía", async () => {
  let finish;
  const { select, search, navigations } = createApp(template, { probe: () => new Promise((resolve) => { finish = resolve; }) });
  search("nueva");
  select("#suggest-new-word").dispatch("click");
  const checking = select("#continue-suggestion").dispatch("click");
  select("#cancel-suggestion").dispatch("click");
  finish({ ok: true });
  await checking;
  assert.equal(navigations.length, 0);
});
