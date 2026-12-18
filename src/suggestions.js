"use strict";

// Los marcadores se incluyen en el enlace prellenado generado por Google Apps Script.
const SuggestionLinks = (() => {
  const markers = {
    word: "__KOGUI_WORD__",
    meaning: "__KOGUI_MEANING__",
    comments: "__KOGUI_COMMENTS__",
  };

  function getFormUrl(value) {
    if (!value) return null;
    try {
      const url = new URL(value);
      const shortForm = url.origin === "https://forms.gle" && /^\/[A-Za-z0-9_-]+$/.test(url.pathname);
      const fullForm = url.origin === "https://docs.google.com" && /^\/forms\/d\/(?:e\/)?[^/]+\/viewform$/.test(url.pathname);
      return shortForm || fullForm ? url.toString() : null;
    } catch {
      return null;
    }
  }

  function buildUrl(template, values = {}) {
    if (!template) return null;

    try {
      const url = new URL(template);
      if (url.origin !== "https://docs.google.com" || !/^\/forms\/d\/(?:e\/)?[^/]+\/viewform$/.test(url.pathname)) {
        return null;
      }

      const fields = Object.entries(markers).map(([field, marker]) => {
        const keys = [...url.searchParams.entries()]
          .filter(([key, value]) => /^entry\.\d+$/.test(key) && value === marker)
          .map(([key]) => key);
        return { field, keys };
      });
      if (fields.some(({ keys }) => keys.length !== 1)) return null;
      if (new Set(fields.map(({ keys }) => keys[0])).size !== fields.length) return null;

      for (const { field, keys: [key] } of fields) {
        const value = String(values[field] ?? "");
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      }
      return url.toString();
    } catch {
      return null;
    }
  }

  return { buildUrl, getFormUrl };
})();

if (typeof module !== "undefined" && module.exports) module.exports = SuggestionLinks;
