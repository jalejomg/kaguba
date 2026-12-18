"use strict";

const CACHE_NAME = "kogui-dictionary-v5";
const APP_SHELL = [
  "./index.html",
  "./styles.css",
  "./app.js",
  "./theme.js",
  "./connectivity.js",
  "./suggestion-form-config.js",
  "./suggestions.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-512-maskable.png",
  "./icons/apple-touch-icon.png",
  "../dictionary/diccionario_kogui.csv",
];
const DICTIONARY_PATH = "/dictionary/diccionario_kogui.csv";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith("kogui-dictionary-") && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const requestUrl = new URL(request.url);
  if (request.method !== "GET" || requestUrl.origin !== self.location.origin) return;

  if (requestUrl.pathname.endsWith("/suggestion-form-config.js")) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error("No se pudo actualizar la configuración.");
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
          return response;
        })
        .catch(async () => (await caches.match(request)) || Response.error()),
    );
    return;
  }

  if (requestUrl.pathname.endsWith(DICTIONARY_PATH)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const responseCopy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, responseCopy));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) || caches.match("../dictionary/diccionario_kogui.csv")),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html").then((cachedResponse) => cachedResponse || fetch(request)),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => cachedResponse || fetch(request)),
  );
});
