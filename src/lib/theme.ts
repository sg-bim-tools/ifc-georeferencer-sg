/**
 * Light / dark theme. The user's choice ("system" follows the OS) is kept in
 * localStorage as JSON (useStickyState's format). index.html has a tiny copy
 * of `parseThemePreference` + `resolveTheme` that sets the `dark` class on
 * <html> before first paint; a unit test keeps the two in step.
 */

import { z } from "zod";

export const THEME_STORAGE_KEY = "ifcgref:theme:v1";

export const ThemePreferenceSchema = z.enum(["system", "light", "dark"]);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;
export type ResolvedTheme = "light" | "dark";

export const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Raw localStorage value → preference; anything unreadable is "system". */
export function parseThemePreference(raw: string | null): ThemePreference {
  try {
    const result = ThemePreferenceSchema.safeParse(JSON.parse(raw ?? "null"));
    return result.success ? result.data : "system";
  } catch {
    return "system";
  }
}

export function resolveTheme(
  preference: ThemePreference,
  prefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") {
    return prefersDark ? "dark" : "light";
  }
  return preference;
}

/** The theme button flips what is on screen now. */
export function toggledTheme(onScreen: ResolvedTheme): ResolvedTheme {
  return onScreen === "dark" ? "light" : "dark";
}

/** On <html> for THEME_FADE_MS after a real flip: index.css cross-fades
 *  colours only under it, so first paint and hover/press stay instant. */
export const THEME_FADE_CLASS = "theme-fade";
export const THEME_FADE_MS = 200;

/** The part of DOMTokenList applyThemeClass needs (a fake in tests). */
export type ThemeClassList = Pick<
  DOMTokenList,
  "contains" | "add" | "remove" | "toggle"
>;

let fadeRun = 0;

/**
 * Puts the `dark` class on <html>. Cross-fades only when the class actually
 * flips; on first paint index.html has already set it, so nothing fades.
 * Returns true when a fade started.
 */
export function applyThemeClass(
  classList: ThemeClassList,
  theme: ResolvedTheme,
  schedule: (run: () => void, ms: number) => unknown = setTimeout,
): boolean {
  const dark = theme === "dark";
  if (classList.contains("dark") === dark) {
    return false;
  }
  fadeRun += 1;
  const run = fadeRun;
  classList.add(THEME_FADE_CLASS);
  classList.toggle("dark", dark);
  schedule(() => {
    // A later flip owns the class until its own fade ends.
    if (run === fadeRun) {
      classList.remove(THEME_FADE_CLASS);
    }
  }, THEME_FADE_MS);
  return true;
}
