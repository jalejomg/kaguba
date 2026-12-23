import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { originalSite, staticSite } from "./static-site";

async function loaded(page: Page) {
  await expect(page.locator("#data-status")).toContainText("revisión");
}

async function controlled(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15_000 });
}

async function search(page: Page, query: string) {
  await page.getByRole("searchbox").fill(query);
  await expect(page.locator("#result-count")).toContainText("resultado");
}

test("fresh install, local results, offline restart and sync after reconnecting", async ({ page, context }) => {
  const site = await staticSite();
  try {
    await page.goto(site.origin+"/kogui-es");
    await loaded(page);
    await controlled(page);
    await expect(page.locator("#data-status")).toContainText("Diccionario actualizado");
    const beforeSearch = site.requests.length;
    await search(page, "MÁDRE");
    await expect(page.locator("#results mark").first()).toHaveText(/madre/i);
    await search(page, "a");
    await expect(page.locator("#results > li")).toHaveCount(100);
    expect(site.requests.slice(beforeSearch).filter(path => path.startsWith("/api/"))).toEqual([]);
    await page.getByRole("button", { name: "Limpiar búsqueda" }).click();
    await expect(page.getByRole("searchbox")).toBeFocused();
    await expect(page.locator("#results > li")).toHaveCount(0);

    await page.goto(site.origin + "/qa");
    await expect(page.locator("body")).toHaveText("QA");
    await page.goto(site.origin+"/kogui-es");
    await loaded(page);
    await context.setOffline(true);
    await page.reload();
    await loaded(page);
    await search(page, "MÁDRE");
    await expect(page.locator("#results mark").first()).toHaveText(/madre/i);
    const privateResponse = await page.evaluate(() => fetch("/api/dictionaries/kogui-es/me").then(() => "cached", () => "offline"));
    expect(privateResponse).toBe("offline");

    const paths = await page.evaluate(async () => {
      const cacheNames = await caches.keys();
      const entries = await Promise.all(cacheNames.map(async name => (await caches.open(name)).keys()));
      return entries.flat().map(entry => new URL(entry.url).pathname);
    });
    expect(paths).not.toContain("/dictionary.json");
    expect(paths.some(path => /^\/(api|qa)(\/|$)/.test(path))).toBe(false);

    site.releaseChange();
    await context.setOffline(false);
    await expect(page.locator("#data-status")).toContainText("Diccionario actualizado · revisión 1");
    await search(page, "PWA de prueba");
    await expect(page.locator("#results .result-word").filter({ hasText: "PWA de prueba" })).toHaveCount(1);
  } finally {
    await context.setOffline(false);
    await site.close();
  }
});

test("legacy upgrade preserves drafts, a live form, existing IndexedDB and unrelated caches", async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  const old = await originalSite();
  const site = await staticSite(old.publicDirectory);
  try {
    await page.goto(site.origin);
    await loaded(page);
    await controlled(page);
    await page.getByRole("switch", { name: "Modo oscuro" }).click();
    await page.getByRole("button", { name: "Agregar palabra" }).click();
    await page.getByRole("textbox", { name: "Palabra", exact: true }).fill("Borrador anterior");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await page.evaluate(() => caches.open("unrelated-e2e-cache"));

    const other = await context.newPage();
    await other.goto(site.origin);
    await loaded(other);
    await page.getByRole("button", { name: "Agregar palabra" }).click();
    await page.getByRole("textbox", { name: "Palabra", exact: true }).fill("Formulario abierto");

    site.switchTo("public");
    const newHTML = await readFile("public/index.html", "utf8");
    const missingAsset = newHTML.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    expect(missingAsset).toBeDefined();
    site.block(missingAsset!);
    const failed = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return new Promise<string>((resolve, reject) => {
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "redundant") resolve(worker.state);
          });
        }, { once: true });
        void registration.update().catch(reject);
      });
    });
    expect(failed).toBe("redundant");
    await expect(page.getByRole("textbox", { name: "Palabra", exact: true })).toHaveValue("Formulario abierto");
    await context.setOffline(true);
    await other.reload();
    await loaded(other);
    await search(other, "madre");
    await expect(other.locator("#results mark").first()).toHaveText(/madre/i);
    await context.setOffline(false);

    site.block("");
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
    await page.waitForFunction(async () => (await navigator.serviceWorker.ready).waiting?.state === "installed");
    await expect(page.getByRole("textbox", { name: "Palabra", exact: true })).toHaveValue("Formulario abierto");
    await search(other, "madre");
    await expect(other.locator("#results mark").first()).toHaveText(/madre/i);

    await Promise.all([other.close(), page.close()]);
    const upgraded = await context.newPage();
    await upgraded.goto(site.origin);
    await expect(upgraded).toHaveURL(/\/kogui-es$/);
    await loaded(upgraded);
    await controlled(upgraded);
    await expect(upgraded.locator("#app")).toBeAttached();
    await expect(upgraded.getByRole("switch", { name: "Modo oscuro" })).toHaveAttribute("aria-checked", "true");
    await upgraded.locator("#account-menu summary").click();
    await upgraded.getByRole("button", { name: "Restaurar borrador" }).click();
    await expect(upgraded.getByRole("textbox", { name: "Palabra", exact: true })).toHaveValue("Borrador anterior");
    await upgraded.getByRole("button", { name: "Cancelar" }).click();

    const cacheNames = await upgraded.evaluate(() => caches.keys());
    expect(cacheNames).toContain("unrelated-e2e-cache");
    expect(cacheNames.filter(name => name.startsWith("kogui-shell-"))).toHaveLength(1);
    await context.setOffline(true);
    await upgraded.reload();
    await loaded(upgraded);
    await search(upgraded, "madre");
    await expect(upgraded.locator("#results mark").first()).toHaveText(/madre/i);
  } finally {
    await context.setOffline(false);
    await site.close();
    await old.close();
  }
});
