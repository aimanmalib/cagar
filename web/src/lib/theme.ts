/**
 * Light or dark (ADR 0038). With no choice the page follows the system (prefers-color-scheme); a press on the theme switch
 * keeps the choice in the `cagar-theme` cookie, and the server writes it as <html data-tema> so the first paint is right
 * without an inline script. The attribute values are the ones token.css selects on. The server layout reads the names here;
 * the hook that follows the theme in components is in use-theme.ts (client only).
 */
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = "cagar-theme";
export const THEME_ATTR: Record<Theme, string> = { light: "terang", dark: "gelap" };
export const DARK_QUERY = "(prefers-color-scheme: dark)";
export const THEME_CHANGED = "cagar-theme-change";
const YEAR_SECONDS = 365 * 24 * 3600;

export function isTheme(v: string | null | undefined): v is Theme {
  return (THEMES as readonly string[]).includes(v ?? "");
}

/** The theme in force: the visitor's choice on <html>, else the system's. */
export function currentTheme(): Theme {
  const chosen = document.documentElement.dataset.tema;
  if (chosen === THEME_ATTR.dark) return "dark";
  if (chosen === THEME_ATTR.light) return "light";
  return matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

/** Apply and keep a theme choice. */
export function chooseTheme(theme: Theme): void {
  document.documentElement.dataset.tema = THEME_ATTR[theme];
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
  window.dispatchEvent(new Event(THEME_CHANGED));
}
