import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";

const baselineCommit = "5b5b58f07f59efa3095087f0af3b8af1febaf271";
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
};

export async function originalSite() {
  const directory = await mkdtemp(join(tmpdir(), "kaugian-baseline-"));
  try {
    const archive = execFileSync("git", ["archive", baselineCommit, "src", "scripts/build-site.cjs"]);
    execFileSync("tar", ["-x"], { input: archive, cwd: directory });
    const seed = join(directory, "data/kogui-seed.json");
    await mkdir(dirname(seed));
    await copyFile("data/kogui-seed.json", seed);
    execFileSync(process.execPath, ["scripts/build-site.cjs"], { cwd: directory });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return { publicDirectory: join(directory, "public"), close: () => rm(directory, { recursive: true, force: true }) };
}

export async function staticSite(initialRoot = "public") {
  const headersFile = await readFile("src/static/_headers", "utf8");
  const sharedHeaders = Object.fromEntries(headersFile.split("\n").filter(line => /^  \S/.test(line))
    .map(line => line.trim().split(/:\s+/, 2)).filter(([name]) => name !== "Cache-Control"));
  let root = resolve(initialRoot);
  let failAsset = "";
  let updated = false;
  const requests: string[] = [];

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    requests.push(url.pathname);
    if (url.pathname === "/api/platform/catalog/kogui-es") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({id:"kogui-es",slug:"kogui-es",name:"Diccionario Kogui/Español",
        primaryId:"kogui",primaryName:"Kogui",targetId:"es",targetName:"Español"}));
      return;
    }
    if (url.pathname === "/api/dictionaries/kogui-es/me") {
      response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ user: null, role: "anonymous", joined: false, loginConfigured: true }));
      return;
    }
    if (url.pathname === "/api/dictionaries/kogui-es/changes") {
      const from = Number(url.searchParams.get("since"));
      const head = updated ? 1 : 0;
      const changes = from === 0 && head === 1
        ? [{ revision: 1, entry: { id: "e2e-change", word: "PWA de prueba", translations: [], version: 1 } }]
        : [];
      response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify({ dictionaryId: "kogui-es", from, revision: head, head, changes }));
      return;
    }
    if (url.pathname === "/qa") {
      response.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
      response.end("QA");
      return;
    }
    try {
      const file = ["/","/kogui-es"].includes(url.pathname) ? "index.html" : decodeURIComponent(url.pathname.slice(1));
      if (request.method !== "GET" || url.pathname === failAsset || file.split("/").some(segment => segment === ".." || segment.startsWith("."))) {
        throw Error("Asset unavailable");
      }
      const data = await readFile(join(root, file));
      response.writeHead(200, {
        ...sharedHeaders,
        "Content-Type": mime[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      response.end(data);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });

  await new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No local test address");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    releaseChange() { updated = true; },
    switchTo(directory: string) { root = resolve(directory); },
    block(path: string) { failAsset = path; },
    close: () => new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done())),
  };
}
