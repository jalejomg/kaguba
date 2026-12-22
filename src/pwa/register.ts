export function registerServiceWorker() {
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    const register = () => {
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        // Search remains usable when the browser denies service worker storage.
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }
}
