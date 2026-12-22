import { useEffect, useRef, useState } from "preact/hooks";
import { observeTheme } from "./theme.mts";

export function ThemeToggle() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const toggle = useRef<() => void>();
  useEffect(() => {
    const theme = observeTheme(setDark);
    toggle.current = theme.toggle;
    return theme.dispose;
  }, []);

  return (
    <button id="theme-toggle" class="icon-button theme-toggle" type="button" role="switch"
      aria-label="Modo oscuro" aria-checked={dark} title={dark ? "Activar modo claro" : "Activar modo oscuro"}
      onClick={() => toggle.current?.()}>
      <svg class="theme-icon theme-icon-sun" aria-hidden="true" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" />
      </svg>
      <svg class="theme-icon theme-icon-moon" aria-hidden="true" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="1.8">
        <path d="M20.5 14.1A8.5 8.5 0 0 1 9.9 3.5a8.5 8.5 0 1 0 10.6 10.6Z" />
      </svg>
    </button>
  );
}
