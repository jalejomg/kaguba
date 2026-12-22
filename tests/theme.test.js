const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { observeTheme } = require("../src/features/theme/theme.mts");

function createTheme({ stored = null, dark = false, storageBlocked = false } = {}) {
  const events = {};
  const media = {
    matches: dark,
    addEventListener: (type, callback) => { events[`media:${type}`] = callback; },
    removeEventListener: type => { delete events[`media:${type}`]; },
  };
  const meta = { setAttribute(name, value) { this[name] = value; } };
  const document = { documentElement: { dataset: {} }, querySelector: () => meta };
  const localStorage = {
    getItem() { if (storageBlocked) throw Error(); return stored; },
    setItem(key, value) { if (storageBlocked) throw Error(); stored = value; },
  };
  const window = {
    matchMedia: () => media,
    addEventListener: (type, callback) => { events[type] = callback; },
    removeEventListener: type => { delete events[type]; },
  };
  Object.assign(globalThis, { window, document, localStorage });
  let switchChecked;
  const model = observeTheme(value => { switchChecked = value; });
  return { document, meta, model, media, events, getChecked: () => switchChecked,
    getStored: () => stored, setStored: value => { stored = value; } };
}

test("usa el tema del sistema y recuerda la elección del usuario", () => {
  const theme = createTheme({ dark: true });
  assert.equal(theme.document.documentElement.dataset.theme, "dark");
  assert.equal(theme.getChecked(), true);
  theme.model.toggle();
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
  theme.model.toggle();
  assert.equal(theme.document.documentElement.dataset.theme, "light");
});

test("actualiza metadatos y sincroniza el tema entre pestañas", () => {
  const theme = createTheme();
  theme.setStored("dark");
  theme.events.storage({ key: "kogui-theme" });
  assert.equal(theme.meta.content, "#18221c");
  assert.equal(theme.getChecked(), true);
  theme.setStored(null);
  theme.events.storage({ key: null });
  assert.equal(theme.meta.content, "#ffffff");
  assert.equal(theme.getChecked(), false);
  theme.model.dispose();
  assert.equal(theme.events.storage, undefined);
});

test("la página ejecuta el bootstrap exterior antes de cargar los estilos", () => {
  const html = fs.readFileSync("public/index.html", "utf8");
  const [scriptTag, path] = html.match(/<script src="(\/theme-bootstrap-[a-f0-9]+\.js)"><\/script>/);
  assert.ok(html.indexOf(scriptTag) < html.indexOf('rel="stylesheet"'));
  const document = { documentElement: { dataset: {} }, querySelector: () => null };
  vm.runInNewContext(fs.readFileSync("public" + path, "utf8"), {
    document,
    window: { matchMedia: () => ({ matches: false }) },
    localStorage: { getItem: () => "dark" },
  });
  assert.equal(document.documentElement.dataset.theme, "dark");
});
