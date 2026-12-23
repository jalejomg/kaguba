const { createHash } = require("node:crypto");
const { copyFile, readFile, readdir, writeFile } = require("node:fs/promises");
const { join, relative, sep } = require("node:path");

async function listFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(path));
    else files.push(path);
  }
  return files;
}

async function buildSite() {
  const { build, transformWithEsbuild } = await import("vite");
  await build();

  const target = ["chrome90", "safari15"];
  const bootstrap = "src/features/theme/bootstrap.ts";
  const { code } = await transformWithEsbuild(await readFile(bootstrap, "utf8"), bootstrap, { target, minify: true });
  const bootstrapHash = createHash("sha256").update(code).digest("hex").slice(0, 12);
  const bootstrapName = `theme-bootstrap-${bootstrapHash}.js`;
  const page = (await readFile("public/index.html", "utf8")).replace("/theme-bootstrap.js", "/" + bootstrapName);
  await Promise.all([
    writeFile("public/" + bootstrapName, code),
    writeFile("public/index.html", page),
    copyFile("data/kogui-seed.json", "public/dictionary.json"),
    copyFile("src/styles.css", "public/styles.css"), // Stable URL used by the local QA Worker.
  ]);

  const shell = ["/"];
  const hash = createHash("sha256");
  const files = (await listFiles("public")).sort();
  for (const path of files) {
    const url = "/" + relative("public", path).split(sep).join("/");
    hash.update(url);
    hash.update(await readFile(path));
    if (!["/index.html", "/_headers", "/styles.css", "/dictionary.json"].includes(url)) shell.push(url);
  }
  const worker = "src/pwa/sw.ts";
  const source = await readFile(worker, "utf8");
  const version = hash.update(source).digest("hex").slice(0, 16);
  await writeFile("public/index.html", page.replace("</head>", `  <meta name="kaugian-build" content="${version}">\n</head>`));
  const { code: serviceWorker } = await transformWithEsbuild(source, worker, {
    target,
    format: "iife",
    minify: true,
    define: { SHELL_VERSION: JSON.stringify(version), SHELL_PATHS: JSON.stringify(shell) },
  });
  await writeFile("public/sw.js", serviceWorker);
}

buildSite().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
