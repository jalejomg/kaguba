// This classic external script runs before the styles are evaluated.
(function () {
  let stored: string | null = null;
  try { stored = localStorage.getItem("kogui-theme"); } catch { /* Use the system preference. */ }
  const dark = stored === "dark" || (stored !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#18221c" : "#ffffff");
})();
