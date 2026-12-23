import { readFile } from "node:fs/promises";
import { defineConfig, transformWithEsbuild } from "vite";
import prefresh from "@prefresh/vite";

export default defineConfig({
  root: "src",
  publicDir: "static",
  esbuild: { jsx: "automatic", jsxImportSource: "preact" },
  optimizeDeps: { include: ["preact", "preact/jsx-runtime", "preact/jsx-dev-runtime"] },
  plugins: [
    prefresh(),
    {
      name: "kaugian-static-entry",
      transformIndexHtml(html) {
        return html.replace("<!-- theme bootstrap -->", '<script src="/theme-bootstrap.js"></script>');
      },
      configureServer(server) {
        server.middlewares.use(async (request, response, next) => {
          const path = request.url?.split("?")[0];
          if (path === "/dictionary.json") {
            response.setHeader("Content-Type", "application/json");
            response.end(await readFile("data/kogui-seed.json"));
          } else if (path === "/theme-bootstrap.js") {
            const source = "src/features/theme/bootstrap.ts";
            const { code } = await transformWithEsbuild(await readFile(source, "utf8"), source, {
              target: ["chrome90", "safari15"],
            });
            response.setHeader("Content-Type", "text/javascript");
            response.end(code);
          } else {
            next();
          }
        });
      },
    },
  ],
  build: {
    outDir: "../public",
    emptyOutDir: true,
    target: ["chrome90", "safari15"],
    cssTarget: ["chrome90", "safari15"],
  },
});
