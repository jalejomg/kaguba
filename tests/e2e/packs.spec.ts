import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function actor(context: APIRequestContext, baseURL: string, account: string) {
  const response = await context.post("/qa/session", {
    form: { account }, maxRedirects: 0, headers: { Origin: baseURL },
  });
  expect(response.status()).toBe(303);
}
async function create(context: APIRequestContext, baseURL: string, suffix: string, target = "es") {
  const id = "qa-pack-" + suffix;
  const slug = id + "-" + target;
  const name = "Idioma pack " + suffix;
  const headers = { Origin: baseURL };
  const language = await context.post("/api/platform/admin/languages", { data: {id,name}, headers });
  expect(language.status()).toBe(201);
  const dictionary = await context.post("/api/platform/admin/dictionaries", {
    data: {slug,primaryId:id,targetId:target,adminEmail:"qa-admin@example.test"}, headers,
  });
  expect(dictionary.status()).toBe(201);
  return { id: (await dictionary.json()).id as string, slug, name };
}
async function write(context: APIRequestContext, baseURL: string, id: string, word: string) {
  const response = await context.post("/api/dictionaries/" + id + "/edits", {
    data: {operation:"create_entry",word}, headers: {Origin:baseURL},
  });
  expect(response.status()).toBe(201);
}
async function find(page: Page, word: string) {
  await page.getByRole("searchbox", { name: "Buscar una palabra" }).fill(word);
  await expect(page.locator("#results .result-word")).toHaveText(word);
}

test("standalone launch, selective packs, offline switching, removal and reconnection", async ({page,context,playwright,baseURL}) => {
  if (!baseURL) throw Error("Falta el origen de QA.");
  test.setTimeout(50_000);
  const operator = await playwright.request.newContext({baseURL});
  const administrator = await playwright.request.newContext({baseURL});
  const suffix=randomUUID().slice(0,5);
  try {
    await actor(operator,baseURL,"qa-platform");
    await actor(administrator,baseURL,"qa-admin");
    const first = await create(operator,baseURL,suffix+"a");
    const second = await create(operator,baseURL,suffix+"b");
    const third = await create(operator,baseURL,suffix+"c");
    const word="primera"+suffix;
    await write(administrator,baseURL,first.id,word);

    await context.addInitScript(() => Object.defineProperty(navigator,"standalone",{get:()=>true}));
    const paths:string[]=[];
    page.on("request",request=>paths.push(new URL(request.url()).pathname));
    await page.goto("/");
    await expect(page).toHaveURL(/\/list$/);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    const publicCards=page.getByRole("region",{name:"Catálogo en línea"});
    const localCards=page.getByRole("region",{name:"Descargas en este dispositivo"});
    await expect(publicCards.getByRole("heading",{name:new RegExp(first.name)})).toBeVisible();
    expect(paths).not.toContain("/dictionary.json");
    expect(paths.some(path=>path.endsWith("/changes"))).toBe(false);

    for (const item of [first,second]) {
      await publicCards.locator("article").filter({hasText:item.name}).getByRole("button",{name:"Descargar",exact:true}).click();
      await expect(localCards.locator("article").filter({hasText:item.name})).toContainText("Disponible sin conexión");
    }
    expect(paths).not.toContain("/dictionary.json");

    await localCards.locator("article").filter({hasText:first.name}).getByRole("link",{name:"Abrir sin conexión"}).click();
    await find(page,word);
    const switcher = page.getByLabel("Diccionario " + first.name + "/Español", { exact: true });
    await switcher.click();
    const dictionaryMenu = page.getByRole("navigation", { name: "Cambiar diccionario" });
    const rows = dictionaryMenu.getByRole("listitem");
    await expect(rows.nth(0)).toContainText(first.name);
    await expect(rows.nth(1)).toContainText(second.name);
    await expect(rows.nth(1).getByRole("img", { name: "Disponible sin conexión" })).toBeVisible();
    const thirdRow = rows.filter({ hasText: third.name });
    const download = thirdRow.getByRole("button", { name: "Descargar Diccionario " + third.name + "/Español" });
    await expect(download).toHaveAttribute("title", "Descargar Diccionario " + third.name + "/Español");
    await download.click();
    await expect(thirdRow.getByRole("img", { name: "Disponible sin conexión" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp("/" + first.slug + "$"));
    await switcher.click();
    await context.setOffline(true);
    await page.reload();
    await find(page,word);
    await switcher.click();
    await dictionaryMenu.getByRole("link", { name: "Diccionario " + second.name + "/Español" }).click();
    await expect(page).toHaveURL(new RegExp("/"+second.slug+"$"));
    await expect(page.getByText("Este diccionario aún no tiene entradas.",{exact:false})).toBeVisible();
    await page.getByRole("button",{name:"Agregar palabra"}).click();
    await page.getByRole("dialog").getByLabel("Palabra",{exact:true}).fill("Un borrador aislado");
    await page.getByRole("button",{name:"Guardar borrador"}).click();
    await expect(page.getByRole("dialog")).toBeHidden();

    const other = await context.newPage();
    await other.goto("/"+second.slug);
    await expect(other.locator("#data-status")).toContainText("sin conexión");
    await page.goto("/list");
    await localCards.locator("article").filter({hasText:second.name}).getByRole("button",{name:"Quitar copia local"}).click();
    await expect(other.locator("#data-status")).toContainText("Se quitó la copia");
    await expect(localCards.locator("article").filter({hasText:second.name})).toHaveCount(0);
    expect(await page.evaluate(id=>localStorage.getItem("kogui-draft:"+id+":guest"),second.id)).toContain("Un borrador aislado");

    await page.goto("/"+second.slug);
    await expect(page.getByRole("alert")).toContainText("Conéctate a internet");
    await page.goto("/sin-copia");
    await expect(page.getByRole("alert")).toContainText("Conéctate a internet");
    await page.goto("/"+first.slug);
    await find(page,word);
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp("/"+first.slug+"$"));

    const newWord = "segunda"+suffix;
    await write(administrator,baseURL,first.id,newWord);
    await context.setOffline(false);
    await expect(page.locator("#data-status")).toContainText("revisión 2");
    await find(page,newWord);
    await page.getByRole("link", { name: "Catálogo de diccionarios" }).click();
    await expect(page).toHaveURL(/\/list$/);
  } finally {
    await context.setOffline(false);
    await operator.dispose();
    await administrator.dispose();
  }
});

test.describe("interrupted first download", () => {
  test.use({ serviceWorkers:"block" });
  test("partial pages stay private to the pack until catch-up completes", async ({page,baseURL,playwright}) => {
    if(!baseURL) throw Error("Falta el origen de QA.");
    const actorContext=await playwright.request.newContext({baseURL});
    const suffix=randomUUID().slice(0,5);
    try {
      await actor(actorContext,baseURL,"qa-platform");
      const item=await create(actorContext,baseURL,suffix+"partial");
      const pattern=new RegExp("/api/dictionaries/"+item.id+"/changes\\?");
      let blocks=true;
      const entry={id:"e1",word:"parcial"+suffix,version:1,translations:[]};
      await page.route(pattern, async route=>{
        const since=Number(new URL(route.request().url()).searchParams.get("since"));
        if(since===0) return route.fulfill({json:{dictionaryId:item.id,from:0,head:2,revision:1,changes:[{revision:1,entry}]}});
        if(blocks) return route.fulfill({status:503,json:{error:"Temporalmente ocupado."}});
        return route.fulfill({json:{dictionaryId:item.id,from:1,head:2,revision:2,changes:[{revision:2,entry:{...entry,id:"e2",word:"completo"+suffix}}]}});
      });
      await page.goto("/list");
      await page.getByRole("region",{name:"Catálogo en línea"}).locator("article").filter({hasText:item.name})
        .getByRole("button",{name:"Descargar",exact:true}).click();
      const partial=page.getByRole("region",{name:"Descargas en este dispositivo"}).locator("article").filter({hasText:item.name});
      await expect(partial).toContainText("Servicio temporalmente no disponible");
      await expect(partial).toContainText("Descarga pendiente");
      await expect(partial.getByRole("link",{name:"Abrir sin conexión"})).toHaveCount(0);
      await page.goto("/"+item.slug);
      await expect(page.locator("#data-status")).toContainText("Servicio temporalmente no disponible");
      await page.getByRole("searchbox").fill(entry.word);
      await expect(page.locator("#results li")).toHaveCount(0);
      blocks=false;
      await page.getByRole("button",{name:"Actualizar diccionario"}).click();
      await expect(page.locator("#data-status")).toContainText("revisión 2");
      await find(page,"completo"+suffix);
    } finally {await actorContext.dispose();}
  });
});

test.describe("rapid navigation",()=>{
  test.use({serviceWorkers:"block"});
  test("rapidly switching dictionaries ignores an obsolete initial download response", async ({page,baseURL,playwright}) => {
    if (!baseURL) throw Error("Falta el origen de QA.");
    const operator=await playwright.request.newContext({baseURL});
    const suffix=randomUUID().slice(0,5);
    let started = () => {};
    let release = () => {};
    const requested = new Promise<void>(resolve => { started = resolve; });
    const blocked = new Promise<void>(resolve => { release = resolve; });
    try {
      await actor(operator,baseURL,"qa-platform");
      const old = await create(operator,baseURL,suffix+"old");
      const next = await create(operator,baseURL,suffix+"next");
      await page.route(new RegExp("/api/dictionaries/"+old.id+"/changes\\?"), async route => {
        started();
        await blocked;
        await route.fulfill({
          json:{dictionaryId:old.id,from:0,head:1,revision:1,
            changes:[{revision:1,entry:{id:"old-entry",version:1,word:"respuestaobsoleta",translations:[]}}]},
        }).catch(() => { /* The previous navigation canceled the delayed request. */ });
      });
      await page.goto("/"+old.slug);
      await requested;
      await page.goto("/"+next.slug);
      await expect(page.locator("#data-status")).toContainText("revisión 0");
      release();
      await page.getByRole("searchbox").fill("respuestaobsoleta");
      await expect(page.locator("#result-count")).toContainText("0 resultados");
      const stored = await page.evaluate(id => new Promise((resolve,reject) => {
        const db = indexedDB.open("kogui-dictionaries");
        db.onerror = () => reject(db.error);
        db.onsuccess = () => {
          const read = db.result.transaction("metadata").objectStore("metadata").get(id);
          read.onsuccess = () => { db.result.close(); resolve(read.result !== undefined); };
          read.onerror = () => reject(read.error);
        };
      }), old.id);
      expect(stored).toBe(false);
    } finally { release(); await operator.dispose(); }
  });
});
