"use strict";

(() => {
  const storageKey = "kogui-theme";
  const systemTheme = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  let toggle;

  function readPreference() {
    try {
      const value = localStorage.getItem(storageKey);
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  }

  let preference = readPreference();

  function applyTheme() {
    const theme = preference || (systemTheme?.matches ? "dark" : "light");
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#18221c" : "#ffffff");
    if (toggle) {
      toggle.setAttribute("aria-checked", String(theme === "dark"));
      toggle.title = theme === "dark" ? "Activar modo claro" : "Activar modo oscuro";
    }
  }

  // Aplicar antes de cargar los estilos evita un destello del tema incorrecto.
  applyTheme();
  document.addEventListener("DOMContentLoaded", () => {
    toggle = document.querySelector("#theme-toggle");
    if (!toggle) return;
    applyTheme();
    toggle.addEventListener("click", () => {
      preference = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(storageKey, preference); } catch { /* El tema sigue activo en esta sesión. */ }
      applyTheme();
    });
  });

  systemTheme?.addEventListener?.("change", () => {
    if (!preference) applyTheme();
  });
  window.addEventListener("storage", (event) => {
    if (event.key === storageKey || event.key === null) {
      preference = readPreference();
      applyTheme();
    }
  });
})();
