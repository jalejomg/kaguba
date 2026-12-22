const assert = require("node:assert/strict");
const { test } = require("node:test");
const { clearDraftOnSuccess, draftKey, findDraft, parseDraft, saveDraft } = require("../src/features/contributions/drafts.ts");
const { changePayload, formDefaults, formValues } = require("../src/features/contributions/model.ts");

const translation = { id: "old-translation", text: "abuela" };
const entry = { id: "seed-entry", word: "Áb", version: 3, translations: [translation] };
const guestDraft = {
  context: { operation: "create_entry", entry: null, translation: null, proposal: null },
  values: { word: "Núgkala", translations: "madre\nabuela" },
};
const userDraft = {
  context: { operation: "update_translation", entry, translation, proposal: null },
  values: { text: "abuela mayor", mode: "proposal" },
};

function installStorage(t, storage) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
}

test("existing guest and signed-in drafts retain their keys and saved values", t => {
  const values = new Map();
  installStorage(t, {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  });
  const guestKey = "kogui-draft:kogui-es:guest";
  const readerKey = "kogui-draft:kogui-es:reader";
  assert.equal(draftKey(), guestKey);
  assert.equal(draftKey("reader"), readerKey);
  values.set(guestKey, JSON.stringify(guestDraft));
  assert.deepEqual(findDraft("reader"), { key: guestKey, draft: guestDraft });
  assert.equal(saveDraft(userDraft, "reader"), true);
  assert.deepEqual(JSON.parse(values.get(readerKey)), userDraft);
  assert.deepEqual(findDraft("reader"), { key: readerKey, draft: userDraft });
  assert.deepEqual(findDraft("other"), { key: guestKey, draft: guestDraft });
  clearDraftOnSuccess("reader", guestKey)();
  assert.equal(findDraft("reader"), null);
  saveDraft(userDraft, "reader");
  const afterSubmit = clearDraftOnSuccess("reader");
  const newerDraft = { ...userDraft, values: { text: "Guardado en otra pestaña" } };
  saveDraft(newerDraft, "reader");
  afterSubmit();
  assert.deepEqual(findDraft("reader"), { key: readerKey, draft: newerDraft });
});

test("unavailable draft storage preserves form usability and invalid records do not open forms", t => {
  function unavailable() { throw Error("Storage disabled"); }
  installStorage(t, { getItem: unavailable, setItem: unavailable, removeItem: unavailable });
  assert.equal(findDraft("reader"), null);
  assert.equal(saveDraft(userDraft, "reader"), false);
  assert.doesNotThrow(() => clearDraftOnSuccess("reader")());
  assert.equal(parseDraft("{"), null);
  assert.equal(parseDraft(JSON.stringify({ context: { operation: "unknown" } })), null);
  assert.equal(parseDraft(JSON.stringify({ context: { operation: "update_translation", entry } })), null);
});

test("form payloads preserve operation fields, references and trimmed multiline translations", () => {
  const form = new FormData();
  form.set("word", "  Núgkala ");
  form.set("translations", "  madre  \r\n\r\n abuela ");
  form.set("mode", "direct");
  const values = formValues(form);
  assert.deepEqual(values, { word: "Núgkala", translations: "madre  \r\n\r\n abuela", mode: "direct" });
  assert.deepEqual(changePayload(guestDraft.context, values), {
    operation: "create_entry", word: "Núgkala", translations: ["madre", "abuela"],
  });
  const context = { ...userDraft.context, translation: null };
  assert.deepEqual(changePayload({ ...context, operation: "update_word" }, values), {
    operation: "update_word", entryId: "seed-entry", baseVersion: 3, word: "Núgkala",
  });
  assert.deepEqual(changePayload({ ...context, operation: "add_translation" }, userDraft.values), {
    operation: "add_translation", entryId: "seed-entry", baseVersion: 3, text: "abuela mayor",
  });
  assert.deepEqual(changePayload(userDraft.context, userDraft.values), {
    operation: "update_translation", entryId: "seed-entry", baseVersion: 3, translationId: "old-translation", text: "abuela mayor",
  });
});

test("stored proposal drafts preserve proposed translations and prefer the author's form edits", () => {
  const proposal = {
    id: "proposal", author_id: "reader", author_name: "Lector", version: 2, status: "open",
    created_at: "2026-04-01", resolved_at: null, closure_reason: null, approvals: 0, reviews: [],
    operation: "add_translation", entry_id: entry.id, base_version: entry.version, base: entry,
    payload: { translation: { id: "proposed", text: "abuela mayor", normalized: "abuela mayor" } },
  };
  const context = { operation: "add_translation", entry, translation: null, proposal };
  const values = { text: "nuevo texto" };
  assert.deepEqual(parseDraft(JSON.stringify({ context, values })), { context, values });
  assert.equal(formDefaults(context, {}).text, "abuela mayor");
  assert.equal(formDefaults(context, values).text, "nuevo texto");
});
