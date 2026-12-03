/**
 * React side of the theme: the stored preference, the live OS setting, and
 * the `dark` class on <html> (Tailwind's `dark:` variant reads it). Call
 * `useTheme` once (the header's switch); anything else that needs to know
 * reads the class through `useIsDarkTheme`.
 */

import { useEffect, useSyncExternalStore } from "react";
import {
  applyThemeClass,
  DARK_QUERY,
  resolveTheme,
  THEME_STORAGE_KEY,
  ThemePreferenceSchema,
  type ResolvedTheme,
  type ThemePreference,
} from "./theme";
import { useStickyState } from "./use-sticky-state";

function subscribeToOsTheme(onChange: () => void): () => void {
  const query = globalThis.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

function osPrefersDark(): boolean {
  return globalThis.matchMedia(DARK_QUERY).matches;
}

export function useTheme() {
  const [preference, setPreference] = useStickyState<ThemePreference>(
    THEME_STORAGE_KEY,
    "system",
    { schema: ThemePreferenceSchema, syncFromOtherTabs: true },
  );
  const prefersDark = useSyncExternalStore(subscribeToOsTheme, osPrefersDark);
  const resolved = resolveTheme(preference, prefersDark);

  useEffect(
    function applyTheme() {
      applyThemeClass(document.documentElement.classList, resolved);
    },
    [resolved],
  );

  return { preference, setPreference, resolved };
}

function subscribeToHtmlClass(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => {
    observer.disconnect();
  };
}

function htmlTheme(): ResolvedTheme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/** The theme currently on screen (the `dark` class on <html>). */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribeToHtmlClass, htmlTheme);
}
