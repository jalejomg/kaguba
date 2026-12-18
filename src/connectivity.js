"use strict";

// Verifica un recurso remoto conocido para detectar también redes Wi-Fi sin internet.
async function checkInternetConnection(resourceUrl, {
  online = navigator.onLine,
  fetchResource = fetch,
  timeoutMs = 5000,
} = {}) {
  if (online === false) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = new URL(resourceUrl);
    url.searchParams.set("_connection_check", String(Date.now()));
    const response = await fetchResource(url.toString(), {
      method: "HEAD",
      mode: "cors",
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

if (typeof module !== "undefined" && module.exports) module.exports = { checkInternetConnection };
