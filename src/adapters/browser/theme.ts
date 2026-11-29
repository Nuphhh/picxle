// Theme mode: "light" | "dark" | "system". Persisted in localStorage under
// "picxle-theme". "system" (or a missing/legacy value) follows the OS via
// prefers-color-scheme. The actual colours are CSS variables keyed on the
// data-theme attribute on <html>; these helpers just decide light vs dark.
const KEY = "picxle-theme";

export type ThemeMode = "light" | "dark" | "system";

export function getThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
    return "system"; // default, and for the legacy absent value
  } catch {
    return "system";
  }
}

export function systemPrefersDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/** The effective light/dark for a given mode. */
export function resolveDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return systemPrefersDark();
}

// The page background (--ink) for each theme, and for each theme during a
// season (Snow day at Christmas). The pre-paint script in app/layout.tsx is
// BUILT from these values, so it paints exactly these colours on <html> before
// the CSS loads. globals.css has the same colours as --ink: keep the two in
// step if the palette changes.
export const THEME_BG = { light: "#e8ebff", dark: "#0a0f3d" } as const;
export const SEASON_BG = { christmas: { light: "#f2f6fb", dark: "#0d1b2e" } } as const;

/** The page background for light/dark, during a season if one is on. */
export function backgroundFor(dark: boolean, season?: string | null): string {
  const bg = season === "christmas" ? SEASON_BG.christmas : THEME_BG;
  return dark ? bg.dark : bg.light;
}

/** Point <html> at light or dark. Sets data-theme (which drives every CSS
 *  token) AND the inline background the pre-paint script left on <html>.
 *  Without the second part, that inline colour stayed stuck on the theme the
 *  page loaded in, and showed through when you over-scrolled past the edge. */
export function paintTheme(dark: boolean): void {
  try {
    const root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    // Snow day may be on (data-season): keep its background, not Cabinet's.
    root.style.backgroundColor = backgroundFor(dark, root.dataset.season);
  } catch {}
}

/** Persist the mode and paint <html data-theme> accordingly. */
export function applyThemeMode(mode: ThemeMode): boolean {
  try {
    localStorage.setItem(KEY, mode);
  } catch {}
  const dark = resolveDark(mode);
  paintTheme(dark);
  return dark;
}

/** Single-button cycle order: light -> dark -> system -> light. */
export const nextThemeMode = (mode: ThemeMode): ThemeMode =>
  mode === "light" ? "dark" : mode === "dark" ? "system" : "light";

/** Icon + label per mode, for the toggle button. */
export const themeGlyph = (mode: ThemeMode): string => (mode === "light" ? "☀" : mode === "dark" ? "☾" : "◐");
export const themeLabel = (mode: ThemeMode): string =>
  mode === "light" ? "Light" : mode === "dark" ? "Dark" : "System";
