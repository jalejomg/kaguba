import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function qa(page:Page,account:string) {
  await page.goto("/qa");
  await page.getByRole("button",{name:account,exact:true}).click();
  await expect(page).toHaveURL(/\/kogui-es$/);
}
test("platform landing, private requests, approval, empty dictionary and lifecycle", async ({page,browser,baseURL,viewport,isMobile,deviceScaleFactor,hasTouch,userAgent})=>{
  test.setTimeout(45_000);
  const suffix=randomUUID().slice(0,8);
  const language="Lengua QA "+suffix;
  const slug="qa-"+suffix+"-kogui";
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Diccionarios que hacemos entre todos"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Instalar Kaugian"})).toBeVisible();
  await qa(page,"Lector de prueba");
  await page.goto("/#solicitar");
  const form=page.locator("#solicitar form");
  await form.getByRole("combobox",{name:"Idioma principal",exact:true}).selectOption("__proposed__");
  await form.getByLabel("Nombre del idioma").fill(language);
  await form.getByLabel("Información para identificarlo").fill("Identidad lingüística ficticia para pruebas.");
  await form.getByRole("combobox",{name:"Idioma de traducción",exact:true}).selectOption("kogui");
  await form.getByLabel(/Describe el motivo/).fill("Solicitud de verificación en QA "+suffix);
  await form.getByLabel("WhatsApp (opcional)").fill("qa-contacto");
  await form.getByRole("button",{name:"Enviar solicitud"}).click();
  await expect(page.getByText("Solicitud enviada.")).toBeVisible();
  await page.goto("/mis-solicitudes");
  const request=page.locator("article").filter({hasText:language});
  await expect(request.getByText("En revisión",{exact:false})).toBeVisible();
  await expect(request.getByText("qa-contacto")).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByRole("heading",{name:"Acceso restringido"})).toBeVisible();

  const isolated=await browser.newContext({baseURL,viewport,isMobile,deviceScaleFactor,hasTouch,userAgent});
  try {
    const admin=await isolated.newPage();
    await qa(admin,"Administración de plataforma en QA");
    await admin.goto("/admin");
    const review=admin.locator("article").filter({hasText:language});
    await expect(review.getByText("qa-contacto")).toBeVisible();
    await review.getByText("Preparar aprobación",{exact:true}).click();
    await review.getByRole("combobox",{name:"Resolución del idioma"}).selectOption("new");
    await review.getByLabel("Identificador estable").fill("qa-"+suffix);
    await review.getByLabel("Ruta permanente").fill(slug);
    await review.getByRole("button",{name:"Aprobar y crear diccionario"}).click();
    await expect(review).toHaveCount(0);
    await page.goto("/list");
    const account = page.getByLabel("Mi cuenta", { exact: true });
    await expect(account).toHaveAttribute("title", "Mi cuenta");
    await expect(account.locator("svg")).toBeVisible();
    await expect(account).toHaveText("");
    await page.getByLabel("Buscar por idioma").fill(language);
    await page.getByRole("button",{name:"Buscar",exact:true}).click();
    await page.locator("article").filter({hasText:language}).getByRole("link",{name:"Abrir diccionario"}).click();
    await expect(page.getByText("Este diccionario aún no tiene entradas.",{exact:false})).toBeVisible();
    await expect(page.locator("#data-status")).toContainText("revisión 0");
    await expect(page.locator("#account-status")).toContainText("administrador");
    await expect(page.getByText("Busca palabras en "+language+" o Kogui.",{exact:false})).toBeVisible();

    await admin.getByRole("button",{name:"Diccionarios",exact:true}).click();
    const dictionary=admin.locator("article").filter({hasText:language});
    await dictionary.getByText("Transferir administración",{exact:true}).click();
    await dictionary.getByLabel("Correo de la nueva cuenta administradora").fill("qa-editor-a@example.test");
    await dictionary.getByRole("button",{name:"Confirmar transferencia"}).click();
    await expect(dictionary.getByText("Activo · Editor A")).toBeVisible();
    await dictionary.getByText("Suspender diccionario",{exact:true}).click();
    await dictionary.getByRole("button",{name:"Confirmar suspensión"}).click();
    await expect(dictionary.getByText("Suspendido · Editor A")).toBeVisible();
    await page.reload();
    await expect(page.getByText("Este diccionario no está disponible temporalmente.")).toBeVisible();
    await dictionary.getByText("Restaurar diccionario",{exact:true}).click();
    await dictionary.getByRole("button",{name:"Confirmar restauración"}).click();
    await expect(dictionary.getByText("Activo · Editor A")).toBeVisible();
    await admin.getByRole("button",{name:"Historial",exact:true}).click();
    await expect(admin.getByRole("heading",{name:"Administración transferida"}).first()).toBeVisible();
    await expect(admin.getByRole("heading",{name:"Diccionario restaurado"}).first()).toBeVisible();
  } finally {await isolated.close();}
});
