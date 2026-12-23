import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const dictionaryId = "kogui-es";
const entry = { id: "legacy-entry", word: "archivoanterior", version: 1, translations: [] };
const changesPath = /\/api\/dictionaries\/kogui-es\/changes\?/;

async function writeLegacyCopy(page: Page, revision: number) {
  // The fixture writes the original v1 record format independently of the migrated code.
  const fixturePath = "**/__storage-fixture__";
  await page.route(fixturePath, route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto("/__storage-fixture__");
  await page.evaluate(({ dictionaryId, entry, revision }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("kogui-dictionaries", 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      const database = request.result;
      const entries = database.createObjectStore("entries", { keyPath: ["dictionaryId", "id"] });
      entries.createIndex("dictionary", "dictionaryId");
      entries.put({ ...entry, dictionaryId });
      const metadata = database.createObjectStore("metadata", { keyPath: "dictionaryId" });
      metadata.put({ dictionaryId, revision });
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  }), { dictionaryId, entry, revision });
  await page.unroute(fixturePath);
}

function unchanged(revision: number) {
  return { dictionaryId, from: revision, revision, head: revision, changes: [] };
}

function update(from: number, word: string) {
  const revision = from + 1;
  const changed = { ...entry, word, version: 2 };
  return { ...unchanged(revision), from, changes: [{ revision, entry: changed }] };
}

test("reads a v1 snapshot without requesting a new seed", async ({ page }) => {
  await writeLegacyCopy(page, 39);
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  await page.route(changesPath, route => {
    expect(new URL(route.request().url()).search).toBe("?since=39");
    return route.fulfill({ json: unchanged(39) });
  });

  await page.goto("/kogui-es");
  await expect(page.locator("#data-status")).toHaveText("Diccionario actualizado · revisión 39 · disponible sin conexión.");
  await page.locator("#search-input").fill(entry.word);
  await expect(page.locator("#results .result-word")).toHaveText(entry.word);
  expect(requests).not.toContain("/dictionary.json");
});

test("two tabs committing one page keep the newer atomic snapshot", async ({ context, page }) => {
  await writeLegacyCopy(page, 0);
  const other = await context.newPage();
  const word = "actualizacioncompartida";
  let initialRequests = 0;
  let resumedFromLatest = 0;
  let bothStarted = () => {};
  const startGate = new Promise<void>(resolve => { bothStarted = resolve; });
  await context.route(changesPath, async route => {
    const since = new URL(route.request().url()).searchParams.get("since");
    if (since === "0") {
      initialRequests++;
      if (initialRequests === 2) bothStarted();
      await startGate;
      await route.fulfill({ json: update(0, word) });
    } else {
      expect(since).toBe("1");
      resumedFromLatest++;
      await route.fulfill({ json: unchanged(1) });
    }
  });

  await Promise.all([page.goto("/kogui-es"), other.goto("/kogui-es")]);
  for (const tab of [page, other]) {
    await expect(tab.locator("#data-status")).toContainText("Diccionario actualizado · revisión 1");
    await tab.locator("#search-input").fill(word);
    await expect(tab.locator("#results .result-word")).toHaveText(word);
  }
  expect(initialRequests).toBe(2);
  expect(resumedFromLatest).toBeGreaterThanOrEqual(1);
});

test("an interrupted transaction leaves the previous entries and revision intact", async ({ page }) => {
  await writeLegacyCopy(page, 0);
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      const request = key === undefined ? put.call(this, value) : put.call(this, value, key);
      if (this.name === "metadata") this.transaction.abort();
      return request;
    };
  });
  await page.route(changesPath, route => route.fulfill({ json: update(0, "actualizacioninterrumpida") }));
  await page.goto("/kogui-es");
  await expect(page.locator("#data-status")).toHaveText("Copia local disponible · revisión 0 · sin sincronizar.");
  await page.locator("#search-input").fill(entry.word);
  await expect(page.locator("#results .result-word")).toHaveText(entry.word);
  // A fresh runtime re-reads the persisted copy after the failed write.
  await page.reload();
  await expect(page.locator("#data-status")).toHaveText("Copia local disponible · revisión 0 · sin sincronizar.");
  await page.locator("#search-input").fill(entry.word);
  await expect(page.locator("#results .result-word")).toHaveText(entry.word);
});

test("search can continue with an in-memory seed when IndexedDB is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { get() { throw new DOMException("Unavailable", "SecurityError"); } });
  });
  await page.route("**/dictionary.json", route => route.fulfill({ json: { dictionaryId, revision: 0, entries: [entry] } }));
  await page.route(changesPath, route => route.fulfill({ json: unchanged(0) }));

  await page.goto("/kogui-es");
  await expect(page.locator("#data-status")).toHaveText("Diccionario actualizado · revisión 0 · almacenamiento local no disponible.");
  await page.locator("#search-input").fill(entry.word);
  await expect(page.locator("#results .result-word")).toHaveText(entry.word);
});
