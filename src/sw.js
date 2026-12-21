"use strict";

const CACHE_NAME = "kogui-shell-__BUILD_ID__";
const SHELL = [
  "./", "./styles.css?v=__STYLE_VERSION__", "./theme.js", "./dictionary-core.js",
  "./storage.js", "./app.js", "./contributions.js?v=__BUILD_ID__", "./manifest.webmanifest",
  "./dictionary.json", "./icons/icon-192.png", "./icons/icon-512.png",
  "./icons/icon-512-maskable.png", "./icons/apple-touch-icon.png",
];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith("kogui-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    // OAuth callbacks and API requests always reach the server.
    event.respondWith(fetch(request).catch(() => caches.open(CACHE_NAME).then(cache => cache.match("./"))));
    return;
  }
  event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(request)) || fetch(request)));
});
