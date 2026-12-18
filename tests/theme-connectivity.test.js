const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { checkInternetConnection } = require("../src/connectivity.js");

function createTheme({ stored = null, dark = false, storageBlocked = false } = {}) {
  const events = {};
  const media = { matches: dark, addEventListener: (type, callback) => { events[`media:${type}`] = callback; } };
  const toggle = {
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(type, callback) { events[`toggle:${type}`] = callback; },
  };
  const meta = { setAttribute() {} };
  const document = {
    documentElement: { dataset: {} },
    querySelector: (selector) => selector === "#theme-toggle" ? toggle : meta,
    addEventListener: (type, callback) => { events[type] = callback; },
  };
  const localStorage = {
    getItem() { if (storageBlocked) throw Error(); return stored; },
    setItem(key, value) { if (storageBlocked) throw Error(); stored = value; },
  };
  const window = {
    matchMedia: () => media,
    addEventListener: (type, callback) => { events[type] = callback; },
  };
  vm.runInNewContext(fs.readFileSync("src/theme.js", "utf8"), { window, document, localStorage });
  events.DOMContentLoaded();
  return { document, toggle, media, events, getStored: () => stored };
}

test("usa el tema del sistema y recuerda la elección del usuario", () => {
  const theme = createTheme({ dark: true });
  assert.equal(theme.document.documentElement.dataset.theme, "dark");
  assert.equal(theme.toggle.attributes["aria-checked"], "true");
  theme.events["toggle:click"]();
  assert.equal(theme.document.documentElement.dataset.theme, "light");
  assert.equal(theme.getStored(), "light");
  theme.media.matches = true;
  theme.events["media:change"]();
  assert.equal(theme.document.documentElement.dataset.theme, "light");
  assert.equal(createTheme({ stored: "dark" }).document.documentElement.dataset.theme, "dark");
});

test("cambia con el sistema sin preferencia y funciona sin almacenamiento", () => {
  const theme = createTheme({ storageBlocked: true });
  theme.media.matches = true;
  theme.events["media:change"]();
  assert.equal(theme.document.documentElement.dataset.theme, "dark");
  theme.events["toggle:click"]();
  assert.equal(theme.document.documentElement.dataset.theme, "light");
});

test("comprueba el recurso remoto sin caché ni credenciales", async () => {
  let request;
  const connected = await checkInternetConnection("https://example.com/file.csv", {
    online: true,
    fetchResource: async (url, options) => { request = { url: new URL(url), options }; return { ok: true }; },
  });
  assert.equal(connected, true);
  assert.ok(request.url.searchParams.has("_connection_check"));
  assert.equal(request.options.method, "HEAD");
  assert.equal(request.options.cache, "no-store");
  assert.equal(request.options.credentials, "omit");
});

test("detecta errores HTTP y cancela la comprobación al vencer el plazo", async () => {
  assert.equal(await checkInternetConnection("https://example.com", {
    online: true, fetchResource: async () => ({ ok: false }),
  }), false);
  assert.equal(await checkInternetConnection("https://example.com", {
    online: true, timeoutMs: 5,
    fetchResource: (_, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(Error("Tiempo agotado")));
    }),
  }), false);
});
