const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const files = ["index.html","styles.css","theme.js","dictionary-core.js","storage.js","app.js","contributions.js","sw.js","manifest.webmanifest","_headers"];
fs.rmSync("public", { recursive: true, force: true });
fs.mkdirSync("public", { recursive: true });
for (const file of files) fs.copyFileSync(path.join("src", file), path.join("public", file));
fs.cpSync("src/icons", "public/icons", { recursive: true });
fs.copyFileSync("data/kogui-seed.json", "public/dictionary.json");
const hash = crypto.createHash("sha256");
for (const file of files) hash.update(fs.readFileSync(path.join("public", file)));
hash.update(fs.readFileSync("public/dictionary.json"));
for (const file of fs.readdirSync("public/icons").sort()) hash.update(fs.readFileSync(path.join("public/icons", file)));
const styleVersion = crypto.createHash("sha256").update(fs.readFileSync("public/styles.css")).digest("hex").slice(0, 12);
const buildVersion = hash.digest("hex").slice(0, 16);
const html = fs.readFileSync("public/index.html", "utf8").replaceAll("__STYLE_VERSION__", styleVersion)
  .replaceAll("__BUILD_ID__", buildVersion);
fs.writeFileSync("public/index.html", html);
const sw = fs.readFileSync("public/sw.js", "utf8").replaceAll("__STYLE_VERSION__", styleVersion)
  .replaceAll("__BUILD_ID__", buildVersion);
fs.writeFileSync("public/sw.js", sw);
