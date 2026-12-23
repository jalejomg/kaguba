export {};

declare const self: ServiceWorkerGlobalScope;
declare const SHELL_VERSION: string;
declare const SHELL_PATHS: string[];

const cachePrefix = "kogui-shell-";
const cacheName = cachePrefix + SHELL_VERSION;
const shell = new Set(SHELL_PATHS);
const appRoutes = new Set(["/", "/index.html", "/list", "/admin", "/mis-solicitudes"]);
const reserved = new Set(["api", "qa", "assets", "guides", "icons", "solicitudes"]);

function appNavigation(path: string) {
  return appRoutes.has(path) || path.length <= 81 && /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) &&
    !reserved.has(path.slice(1));
}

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
    const old = keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName);
    // Previous installations sometimes kept the seed only in their shell cache.
    // Carry that copy forward before retiring the old shell.
    try {
      for (const key of old) {
        const seed = await (await caches.open(key)).match("/dictionary.json");
        if (seed) {
          await (await caches.open("kaugian-legacy-seed")).put("/dictionary.json", seed);
          break;
        }
      }
    } catch { /* Keep the old cache when a pending migration cannot save the seed. */ await self.clients.claim(); return; }
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (["/api", "/qa"].some(path => url.pathname === path || url.pathname.startsWith(path + "/"))) return;

  if (request.mode === "navigate") {
    if (!appNavigation(url.pathname)) return;
    event.respondWith((async () => {
      try {
        const cached = await (await caches.open(cacheName)).match("/");
        if (cached) return cached;
      } catch { /* Network navigation is still available. */ }
      return fetch(request);
    })());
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
