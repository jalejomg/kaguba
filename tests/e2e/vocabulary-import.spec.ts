import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("an administrator can resume an interrupted vocabulary import and search the result offline", async ({ page, context, playwright, baseURL }) => {
  if (!baseURL) throw Error("Falta el origen de QA.");
  test.setTimeout(60_000);
  const operator = await playwright.request.newContext({ baseURL });
  const headers = { Origin: baseURL };
  const suffix = randomUUID().slice(0, 8);
  const primaryId = "import-" + suffix;
  const targetId = primaryId + "-destino";
  const sourceSlug = primaryId + "-es";
  const targetSlug = primaryId + "-destino-par";
  const post = (client: APIRequestContext, path: string, data: object) => client.post(path, { headers, data });
  try {
    const login = await operator.post("/qa/session", { form: { account: "qa-platform" }, headers, maxRedirects: 0 });
    expect(login.status()).toBe(303);
    for (const id of [primaryId, targetId]) {
      expect((await post(operator, "/api/platform/admin/languages", { id, name: id })).status()).toBe(201);
    }
    async function create(slug: string, target: string) {
      const response = await post(operator, "/api/platform/admin/dictionaries", {
        slug, primaryId, targetId: target, adminEmail: "qa-admin@example.test",
      });
      expect(response.status()).toBe(201);
      return (await response.json()).id as string;
    }
    const source = await create(sourceSlug, "es");
    const target = await create(targetSlug, targetId);
    const loginAdmin = await context.request.post("/qa/session", { form: { account: "qa-admin" }, headers, maxRedirects: 0 });
    expect(loginAdmin.status()).toBe(303);
    const word = "Palabra-" + suffix;
    for (let offset = 0; offset < 55; offset += 10) {
      const count = Math.min(10, 55 - offset);
      await Promise.all(Array.from({ length: count }, async (_, index) => {
        const response = await post(operator, "/api/dictionaries/" + source + "/edits", {
          operation: "create_entry", word: word + "-" + String(offset + index).padStart(2, "0"),
          translations: ["Traducción que queda en el origen"],
        });
        expect(response.status()).toBe(201);
      }));
    }

    await page.goto("/" + targetSlug);
    await expect(page.locator("#data-status")).toContainText("revisión 0");
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const dialog = page.getByRole("dialog", { name: "Importar vocabulario existente" });
    async function open() {
      const menu = page.locator("#account-menu");
      await menu.getByLabel("Menú de cuenta").click();
      await menu.getByRole("button", { name: "Importar vocabulario existente", exact: true }).click();
    }
    await open();
    await dialog.getByLabel("Diccionario de origen").selectOption(source);
    const search = dialog.getByRole("searchbox");
    await search.fill(word + "-00");
    await dialog.getByRole("button", { name: "Buscar", exact: true }).click();
    await dialog.getByRole("checkbox", { name: word + "-00", exact: true }).check();
    await dialog.getByRole("button", { name: "Importar selección" }).click();
    await expect(dialog.getByRole("status")).toContainText("Incorporadas: 1. Ya existentes: 0.");
    await dialog.getByRole("button", { name: "Volver a las importaciones" }).click();

    await page.evaluate(prefix => {
      const fetchFromWorker = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const response = await fetchFromWorker(input, init);
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (response.ok && url.pathname.startsWith(prefix)) {
          window.fetch = fetchFromWorker;
          return Response.json({ error: "Respuesta de lote interrumpida." }, { status: 503 });
        }
        return response;
      };
    }, "/api/dictionaries/" + target + "/vocabulary/imports/");
    await dialog.getByRole("button", { name: "Importar todo el origen" }).click();
    await dialog.getByRole("button", { name: "Confirmar importación completa" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Respuesta de lote interrumpida");
    await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
    await page.reload();
    await open();
    await dialog.getByRole("button", { name: "Ver progreso" }).click();
    await expect(dialog.getByRole("status")).toContainText("Incorporadas: 49. Ya existentes: 1.");
    await dialog.getByRole("button", { name: "Continuar importación" }).click();
    await expect(dialog.getByRole("status")).toContainText("Incorporadas: 54. Ya existentes: 1.");
    await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(page.locator("#data-status")).toContainText("revisión 55");
    await context.setOffline(true);
    await page.reload();
    await page.getByRole("searchbox", { name: "Buscar una palabra" }).fill(word + "-54");
    const result = page.getByRole("list", { name: "Resultados de búsqueda" }).getByRole("listitem");
    await expect(result).toContainText(word + "-54");
    await expect(result).not.toContainText("Traducción que queda en el origen");
  } finally {
    await context.setOffline(false);
    await operator.dispose();
  }
});
