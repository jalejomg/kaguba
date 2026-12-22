import { expect, test as base, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const identities = {
  visitor: "Visitante sin sesión",
  reader: "Lector de prueba",
  editorA: "Editor A",
  editorB: "Editor B",
  admin: "Administrador de prueba",
} as const;

type Identity = keyof typeof identities;

const test = base.extend<{ actor: (identity: Identity) => Promise<Page> }>({
  actor: async ({ browser, baseURL, viewport, isMobile, deviceScaleFactor, hasTouch, userAgent }, use) => {
    const contexts = new Set<Awaited<ReturnType<typeof browser.newContext>>>();
    await use(async identity => {
      const context = await browser.newContext({ baseURL, viewport, isMobile, deviceScaleFactor, hasTouch, userAgent, serviceWorkers: "block" });
      contexts.add(context);
      const page = await context.newPage();
      await signIn(page, identity);
      return page;
    });
    await Promise.all([...contexts].map(context => context.close()));
  },
});

test.use({ serviceWorkers: "block" });

async function signIn(page: Page, identity: Identity) {
  await page.goto("/qa");
  await expect(page.getByRole("heading", { name: "Pruebas locales" })).toBeVisible();
  await expect(page.locator('link[href="/styles.css"]')).toHaveCount(1);
  await page.getByRole("button", { name: identities[identity], exact: true }).click();
  await expect(page.locator("#data-status")).toContainText("revisión");
  await expect(page.locator("#account-status")).toContainText(identity === "visitor" ? "Inicio de sesión aún no configurado" : identities[identity]);
}

function uniqueWord(prefix: string) {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

function dialog(page: Page) {
  return page.getByRole("dialog");
}

function notice(page: Page) {
  return page.locator("#app-notice");
}

async function accountAction(page: Page, action: string) {
  const menu = page.locator("#account-menu");
  if ((await menu.getAttribute("open")) === null) await menu.getByLabel("Menú de cuenta").click();
  await menu.getByRole("button", { name: action, exact: true }).click();
}

async function beginNewWord(page: Page, word: string, translations = "") {
  await page.getByRole("button", { name: "Agregar palabra", exact: true }).click();
  await dialog(page).getByLabel("Palabra", { exact: true }).fill(word);
  if (translations) await dialog(page).getByLabel("Traducciones, una por línea (opcional)").fill(translations);
}

async function openProposal(page: Page, word: string, mode: "mine" | "review") {
  if (!(await page.getByRole("dialog").isVisible())) {
    if (mode === "mine") await accountAction(page, "Mis propuestas");
    else await page.locator("#notifications").click();
  }
  const row = dialog(page).locator(".panel-item").filter({ hasText: word });
  await row.getByRole("button", { name: "Ver propuesta" }).click();
  await expect(dialog(page).getByText("Cambio propuesto", { exact: true })).toBeVisible();
}

async function searchWord(page: Page, word: string) {
  await expect(dialog(page)).toBeHidden();
  await page.getByRole("searchbox", { name: "Buscar una palabra" }).fill(word);
  const result = page.getByRole("list", { name: "Resultados de búsqueda" }).getByRole("listitem");
  await expect(result).toHaveCount(1);
  await expect(result).toContainText(word);
  return result;
}

test("guest drafts become reader proposals and two editors approve the same revised version", async ({ page, actor }) => {
  const original = uniqueWord("qa-borrador");
  const revised = uniqueWord("qa-version");

  await signIn(page, "visitor");
  await beginNewWord(page, original, "casa\nhogar");
  await dialog(page).getByRole("button", { name: "Guardar borrador" }).click();
  await expect(notice(page)).toHaveText("Borrador guardado en este dispositivo.");
  expect(await page.evaluate(() => localStorage.getItem("kogui-draft:kogui-es:guest"))).toContain(original);

  await signIn(page, "reader");
  await accountAction(page, "Restaurar borrador");
  await expect(dialog(page).getByLabel("Palabra", { exact: true })).toHaveValue(original);
  await expect(dialog(page).getByLabel("Traducciones, una por línea (opcional)")).toHaveValue("casa\nhogar");
  await expect(dialog(page).getByLabel("Publicación")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Enviar propuesta" }).click();
  await expect(notice(page)).toHaveText("Propuesta enviada.");
  expect(await page.evaluate(() => localStorage.getItem("kogui-draft:kogui-es:guest"))).toBeNull();
  await expect(page.locator("#notifications")).toBeHidden();

  const editorA = await actor("editorA");
  await expect(editorA.locator("#notifications")).toHaveAttribute("aria-label", /[1-9].*propuesta/);
  await openProposal(editorA, original, "review");
  await dialog(editorA).getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(notice(editorA)).toHaveText("Revisión guardada. La propuesta sigue abierta.");

  await openProposal(page, original, "mine");
  await expect(dialog(page).getByText("1 aprobación(es) de editores", { exact: true })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Aprobar", exact: true })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Editar propuesta" }).click();
  await dialog(page).getByLabel("Palabra", { exact: true }).fill(revised);
  await dialog(page).getByRole("button", { name: "Guardar nueva versión" }).click();
  await expect(notice(page)).toHaveText("Nueva versión guardada. Las revisiones anteriores ya no cuentan.");

  await editorA.reload();
  await openProposal(editorA, revised, "review");
  await expect(dialog(editorA).getByText("0 aprobación(es) de editores", { exact: true })).toBeVisible();
  await dialog(editorA).getByLabel("Motivo de denegación (opcional)").fill("Verificar escritura");
  await dialog(editorA).getByLabel("Corrección sugerida (opcional)").fill("Confirmar traducción");
  await dialog(editorA).getByRole("button", { name: "Denegar", exact: true }).click();
  await expect(notice(editorA)).toHaveText("Revisión guardada. La propuesta sigue abierta.");

  const editorB = await actor("editorB");
  await openProposal(editorB, revised, "review");
  await expect(dialog(editorB).getByText("Motivo: Verificar escritura")).toBeVisible();
  await expect(dialog(editorB).getByText("Sugerencia: Confirmar traducción")).toBeVisible();
  await dialog(editorB).getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(notice(editorB)).toHaveText("Revisión guardada. La propuesta sigue abierta.");

  await openProposal(editorA, revised, "review");
  await dialog(editorA).getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(notice(editorA)).toHaveText("Propuesta aplicada.");

  await page.getByRole("button", { name: "Actualizar diccionario" }).click();
  const result = await searchWord(page, revised);
  await expect(result.getByText("casa", { exact: true })).toBeVisible();
  await expect(result.getByText("hogar", { exact: true })).toBeVisible();
});

test("editors publish all four operations and retain input while refreshing a conflicting entry", async ({ actor }) => {
  const editor = await actor("editorA");
  const word = uniqueWord("qa-edicion");
  await beginNewWord(editor, word);
  await dialog(editor).getByRole("button", { name: "Aplicar cambio" }).click();
  await expect(notice(editor)).toHaveText("Cambio publicado.");

  const result = await searchWord(editor, word);
  await expect(result.getByText("Sin traducción todavía.")).toBeVisible();
  await result.getByRole("button", { name: "Agregar traducción" }).click();
  await dialog(editor).getByRole("textbox", { name: "Traducción", exact: true }).fill("versión inicial");
  await dialog(editor).getByRole("button", { name: "Aplicar cambio" }).click();
  await expect(result.getByText("versión inicial", { exact: true })).toBeVisible();

  await result.getByRole("button", { name: "Editar traducción" }).click();
  const translation = dialog(editor).getByRole("textbox", { name: "Traducción", exact: true });
  await expect(translation).toHaveValue("versión inicial");
  await translation.fill("versión corregida");
  await dialog(editor).getByRole("button", { name: "Aplicar cambio" }).click();
  await expect(result.getByText("versión corregida", { exact: true })).toBeVisible();

  const intermediate = uniqueWord("qa-version-intermedia");
  const final = uniqueWord("qa-version-final");
  await result.getByRole("button", { name: "Editar palabra" }).click();
  await dialog(editor).getByLabel("Palabra", { exact: true }).fill(final);
  const other = await actor("editorB");
  await (await searchWord(other, word)).getByRole("button", { name: "Editar palabra" }).click();
  await dialog(other).getByLabel("Palabra", { exact: true }).fill(intermediate);
  await dialog(other).getByRole("button", { name: "Aplicar cambio" }).click();
  await expect(notice(other)).toHaveText("Cambio publicado.");

  await dialog(editor).getByRole("button", { name: "Aplicar cambio" }).click();
  await expect(dialog(editor).getByRole("alert")).toContainText("La entrada cambió");
  await dialog(editor).getByRole("button", { name: "Actualizar entrada de referencia" }).click();
  await expect(dialog(editor).locator("#entry-reference")).toContainText(intermediate);
  await expect(dialog(editor).getByLabel("Palabra", { exact: true })).toHaveValue(final);
  await dialog(editor).getByRole("button", { name: "Aplicar cambio" }).click();
  await expect(notice(editor)).toHaveText("Cambio publicado.");
  await expect((await searchWord(editor, final)).getByText("versión corregida", { exact: true })).toBeVisible();
});

test("administrator grants and revokes permissions, applies proposals and closes without publishing", async ({ actor }) => {
  const reader = await actor("reader");
  const admin = await actor("admin");
  const wordToApply = uniqueWord("qa-aplicar");
  const wordToClose = uniqueWord("qa-cerrar");
  const apiPath = "/api/dictionaries/kogui-es";
  await beginNewWord(reader, wordToApply);
  await dialog(reader).getByRole("button", { name: "Enviar propuesta" }).click();
  await expect(notice(reader)).toHaveText("Propuesta enviada.");
  await beginNewWord(reader, wordToClose);
  await dialog(reader).getByRole("button", { name: "Enviar propuesta" }).click();
  await expect(notice(reader)).toHaveText("Propuesta enviada.");

  await openProposal(admin, wordToApply, "review");
  await dialog(admin).getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(notice(admin)).toHaveText("Propuesta aplicada.");
  await openProposal(admin, wordToClose, "review");
  await dialog(admin).getByLabel("Motivo de cierre (opcional)").fill("Duplicada");
  await dialog(admin).getByRole("button", { name: "Cerrar sin aplicar" }).click();
  await expect(notice(admin)).toHaveText("Propuesta cerrada.");
  await dialog(admin).getByRole("button", { name: "Cerrar", exact: true }).click();
  await searchWord(admin, wordToApply);
  await admin.getByRole("searchbox", { name: "Buscar una palabra" }).fill(wordToClose);
  await expect(admin.locator("#result-count")).toHaveText("0 resultados");

  await openProposal(reader, wordToClose, "mine");
  await expect(dialog(reader).getByText("Motivo de cierre: Duplicada")).toBeVisible();
  await expect(dialog(reader).getByRole("button", { name: "Editar propuesta" })).toHaveCount(0);
  await dialog(reader).getByRole("button", { name: "Volver" }).click();
  await dialog(reader).getByRole("button", { name: "Cerrar", exact: true }).click();

  const visitor = await actor("visitor");
  const tryEdit = (page: Page) => page.evaluate(async path => (await fetch(`${path}/edits`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operation: "create_entry", word: "" }),
  })).status, apiPath);
  expect(await tryEdit(reader)).toBe(403);
  expect(await tryEdit(visitor)).toBe(401);

  await accountAction(admin, "Administrar usuarios");
  const members = dialog(admin).locator(".panel-item");
  await expect(members.filter({ hasText: identities.admin }).getByRole("button")).toHaveCount(0);
  const readerRow = members.filter({ hasText: identities.reader });
  await readerRow.getByRole("button", { name: "Dar permiso de editor" }).click();
  await expect(readerRow.getByRole("button", { name: "Quitar permiso de editor" })).toBeVisible();
  await reader.reload();
  await expect(reader.locator("#account-status")).toHaveText("Lector de prueba · editor");
  expect(await tryEdit(reader)).toBe(400);
  await readerRow.getByRole("button", { name: "Quitar permiso de editor" }).click();
  await expect(readerRow.getByRole("button", { name: "Dar permiso de editor" })).toBeVisible();
  await reader.reload();
  await expect(reader.locator("#account-status")).toHaveText("Lector de prueba · lector");
  expect(await tryEdit(reader)).toBe(403);
  await accountAction(reader, "Cerrar sesión");
  await expect(notice(reader)).toHaveText("Sesión cerrada.");
  await expect(reader.locator("#my-proposals")).toBeHidden();
});

test("account initialization, notification badges and panel pagination retain their original behavior", async ({ page }) => {
  await signIn(page, "admin");
  const { joined, ...account } = await page.evaluate(async () => {
    const response = await fetch("/api/dictionaries/kogui-es/me");
    return response.json();
  });
  expect(joined).toBe(true);
  const api = "/api/dictionaries/kogui-es";

  await page.route(`**${api}/me`, async route => {
    await route.fulfill({ json: { ...account, joined: false } });
  }, { times: 1 });
  await page.route(`**${api}/proposals/count`, route => route.fulfill({ json: { count: 109 } }));
  const join = page.waitForResponse(response => response.url().endsWith(`${api}/join`));
  await page.reload();
  expect((await join).ok()).toBe(true);
  await expect(page.locator("#notifications")).toHaveAttribute("aria-label", "109 propuestas pendientes");
  await expect(page.locator("#notification-count")).toHaveText("99+");

  const proposal = {
    id: "qa-paginacion", operation: "create_entry", status: "open", version: 1, entry_id: null, base_version: null,
    base: null, author_id: "qa-reader", author_name: "Lector de prueba", created_at: "2026-12-01T00:00:00Z",
    resolved_at: null, closure_reason: null, approvals: 0, reviews: [], payload: { word: "<palabra>", translations: [] },
  };
  const proposalsUrl = /\/api\/dictionaries\/kogui-es\/proposals\?offset=/;
  await page.route(proposalsUrl, route => {
    const offset = new URL(route.request().url()).searchParams.get("offset");
    return route.fulfill({ json: offset === "0" ? { items: [proposal], nextOffset: 50 } : { items: [], nextOffset: null } });
  });

  await page.locator("#notifications").click();
  await expect(dialog(page).getByText("Nueva palabra · <palabra>")).toBeVisible();
  await expect(dialog(page).locator("palabra")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Siguiente" }).click();
  await expect(dialog(page).getByText("No hay elementos disponibles.")).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Siguiente" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Anterior" }).click();
  await expect(dialog(page).getByText("Nueva palabra · <palabra>")).toBeVisible();
  await page.unroute(proposalsUrl);
  await page.route(proposalsUrl, route => route.fulfill({ status: 429, json: { error: "Demasiadas solicitudes. Inténtalo más tarde." } }));
  await dialog(page).getByRole("button", { name: "Siguiente" }).click();
  await expect(dialog(page).getByText("Demasiadas solicitudes. Inténtalo más tarde.")).toBeVisible();
});
