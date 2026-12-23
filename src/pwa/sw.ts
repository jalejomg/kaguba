export {};

declare const self: ServiceWorkerGlobalScope;
declare const SHELL_VERSION: string;
declare const SHELL_PATHS: string[];

const cachePrefix = "kogui-shell-";
const cacheName = cachePrefix + SHELL_VERSION;
const shell = new Set(SHELL_PATHS);

self.addEventListener("install", event => {
  // Let existing tabs finish before this worker takes over their origin.
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll(SHELL_PATHS.map(path => new Request(new URL(path, self.location.origin), { cache: "reload" })));
      const page = await (await cache.match("/"))?.text();
      if (!page?.includes(`<meta name="kaugian-build" content="${SHELL_VERSION}">`)) {
        throw Error("El sitio y sus recursos corresponden a versiones distintas.");
      }
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (["/api", "/qa"].some(path => url.pathname === path || url.pathname.startsWith(path + "/"))) return;

  if (request.mode === "navigate") {
    if (!["/","/index.html","/list","/kogui-es"].includes(url.pathname)) return;
    event.respondWith(fetch(request).catch(async error => {
      const cached = await (await caches.open(cacheName)).match("/");
      if (!cached) throw error;
      return cached;
    }));
  } else if (shell.has(url.pathname) && url.pathname !== "/" && !url.search) {
    event.respondWith((async () => {
      try {
        const cached = await (await caches.open(cacheName)).match(request);
        if (cached) return cached;
      } catch { /* Cache Storage can be unavailable while online. */ }
      return fetch(request);
    })());
  }
});
