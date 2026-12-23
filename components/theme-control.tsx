"use client";

import { useSyncExternalStore } from "react";

type Theme = "system" | "light" | "dark";
const storageKey = "repograph-theme";
function readTheme(): Theme {
  const value = document.documentElement.dataset.theme;
  return value === "light" || value === "dark" ? value : "system";
}
function subscribe(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== storageKey && event.key !== null) return;
    const value = event.newValue;
    document.documentElement.dataset.theme = value === "light" || value === "dark" ? value : "system";
    onChange();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener("repograph-theme-change", onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("repograph-theme-change", onChange);
  };
}

export function ThemeControl() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system");
  return (
    <label className="theme-control"><span className="theme-label">Theme</span>
      <select aria-label="Theme" value={theme} onChange={(event) => {
        const value = event.target.value;
        document.documentElement.dataset.theme = value;
        try { localStorage.setItem(storageKey, value); } catch { /* Apply this visit's choice even if storage is blocked. */ }
        window.dispatchEvent(new Event("repograph-theme-change"));
      }}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
