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
  dispatch(type) { this.listeners[type]?.(); }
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
  close() { this.open = false; }
  focus() {}
}

function createApp(formTemplate = template) {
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
  const context = vm.createContext({
    document, URL, navigator: {},
    window: {
      KOGUI_SUGGESTION_FORM_TEMPLATE: formTemplate,
      KOGUI_SUGGESTION_FORM_URL: "https://forms.gle/dgWjuBaRTQfq8dzC7",
    },
    localStorage: { getItem: () => null },
    fetch: () => new Promise(() => {}),
    console: { warn() {}, error() {} },
  });
  for (const file of ["src/suggestions.js", "src/app.js"]) {
    vm.runInContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  }
  vm.runInContext('dictionaryEntries = [{word:"ána", translation:"madre"}, {word:"bena", translation:""}];', context);
  const search = (value) => {
    select("#search-input").value = value;
    select("#search-input").dispatch("input");
  };
  return { select, search };
}

test("ofrece añadir palabras sin coincidencia exacta y prellena el formulario", () => {
  const { select, search } = createApp();
  search("palabra nueva");
  assert.equal(select("#new-word-suggestion").hidden, false);
  select("#suggest-new-word").dispatch("click");
  assert.equal(select("#suggestion-dialog").open, true);
  assert.equal(new URL(select("#continue-suggestion").href).searchParams.get("entry.1"), "palabra nueva");
  select("#cancel-suggestion").dispatch("click");
  assert.equal(select("#suggestion-dialog").open, false);
  search("an");
  assert.equal(select("#new-word-suggestion").hidden, false);
});

test("redirige al formulario público cuando no hay enlace prellenado", () => {
  const { select, search } = createApp("");
  search("palabra nueva");
  select("#suggest-new-word").dispatch("click");
  assert.equal(select("#continue-suggestion").href, "https://forms.gle/dgWjuBaRTQfq8dzC7");
  assert.equal(select("#suggestion-prefill-note").hidden, false);
  assert.equal(select("#suggestion-unavailable").hidden, true);
  for (const word of ["ana", "bena"]) {
    select("#cancel-suggestion").dispatch("click");
    search(word);
    select("#results").children[0].children[2].dispatch("click");
    assert.equal(select("#continue-suggestion").href, "https://forms.gle/dgWjuBaRTQfq8dzC7");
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

test("ofrece traducción o corrección según la entrada", () => {
  const { select, search } = createApp();
  search("ana");
  assert.equal(select("#new-word-suggestion").hidden, true);
  const edit = select("#results").children[0].children[2];
  assert.equal(edit.textContent, "Sugerir cambio de traducción");
  edit.dispatch("click");
  const editUrl = new URL(select("#continue-suggestion").href);
  assert.equal(editUrl.searchParams.get("entry.1"), "ána");
  assert.equal(editUrl.searchParams.get("entry.2"), "madre");
  assert.match(editUrl.searchParams.get("entry.3"), /madre/);
  search("MADRE");
  assert.equal(select("#new-word-suggestion").hidden, true);
  search("bena");
  const add = select("#results").children[0].children[2];
  assert.equal(add.textContent, "Sugerir traducción");
  add.dispatch("click");
  const addUrl = new URL(select("#continue-suggestion").href);
  assert.equal(addUrl.searchParams.get("entry.1"), "bena");
  assert.equal(addUrl.searchParams.has("entry.2"), false);
});
