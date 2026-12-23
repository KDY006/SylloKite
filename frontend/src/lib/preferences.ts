export type Locale = "vi" | "en";
export type Theme = "light" | "dark";

export const LOCALE_COOKIE = "syllokite_locale";
export const THEME_COOKIE = "syllokite_theme";

export function resolveLocale(value?: string): Locale {
  return value === "vi" ? "vi" : "en";
}

export function resolveTheme(value?: string): Theme {
  return value === "dark" ? "dark" : "light";
}
