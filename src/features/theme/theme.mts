export type Theme = "light" | "dark";

const storageKey = "kogui-theme";

export function observeTheme(onChange: (dark: boolean) => void) {
  const system = window.matchMedia?.("(prefers-color-scheme: dark)");
  function readPreference(): Theme | null {
    try {
      const value = localStorage.getItem(storageKey);
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  }

  let preference = readPreference();
  let dark = false;
  function applyTheme() {
    dark = preference ? preference === "dark" : Boolean(system?.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#18221c" : "#ffffff");
    onChange(dark);
  }

  function toggle() {
    preference = dark ? "light" : "dark";
    try { localStorage.setItem(storageKey, preference); } catch { /* Keep the session preference. */ }
    applyTheme();
  }

  function systemChanged() {
    if (!preference) applyTheme();
  }

  function storageChanged(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      preference = readPreference();
      applyTheme();
    }
  }

  applyTheme();
  if (system?.addEventListener) system.addEventListener("change", systemChanged);
  else system?.addListener(systemChanged);
  window.addEventListener("storage", storageChanged);
  return {
    toggle,
    dispose() {
      if (system?.removeEventListener) system.removeEventListener("change", systemChanged);
      else system?.removeListener(systemChanged);
      window.removeEventListener("storage", storageChanged);
    },
  };
}
