"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Languages, Moon, Sun } from "lucide-react";
import { messages } from "@/lib/messages";
import { updateProfilePreferences } from "@/lib/api";
import {
  LOCALE_COOKIE,
  THEME_COOKIE,
  type Locale,
  type Theme,
} from "@/lib/preferences";

interface Preferences {
  locale: Locale;
  theme: Theme;
  setLocale: (locale: Locale) => void;
  setTheme: (theme: Theme) => void;
}

const PreferencesContext = createContext<Preferences | null>(null);

function savePreference(name: string, value: Locale | Theme) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function PreferencesProvider({
  children,
  initialLocale,
  initialTheme,
  accountId,
}: {
  children: ReactNode;
  initialLocale: Locale;
  initialTheme: Theme;
  accountId?: string;
}) {
  const router = useRouter();
  const [locale, updateLocale] = useState(initialLocale);
  const [theme, updateTheme] = useState(initialTheme);

  const setLocale = (value: Locale) => {
    savePreference(LOCALE_COOKIE, value);
    document.documentElement.lang = value;
    updateLocale(value);
    if (accountId) void updateProfilePreferences({ preferred_locale: value }).catch(() => {});
    router.refresh();
  };

  const setTheme = (value: Theme) => {
    savePreference(LOCALE_COOKIE, locale);
    savePreference(THEME_COOKIE, value);
    document.documentElement.dataset.theme = value;
    updateTheme(value);
    if (accountId) void updateProfilePreferences({ preferred_theme: value }).catch(() => {});
  };

  return (
    <PreferencesContext.Provider value={{ locale, theme, setLocale, setTheme }}>
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const preferences = useContext(PreferencesContext);
  if (!preferences) throw new Error("PreferencesProvider is missing.");
  return { ...preferences, t: messages[preferences.locale] };
}

export function PreferenceControls() {
  const { locale, theme, setLocale, setTheme, t } = usePreferences();

  return (
    <div className="no-print flex shrink-0 items-center gap-1.5 text-xs">
      <label className="flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-surface pl-2.5 pr-1 text-muted transition hover:border-line-strong">
        <Languages aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span className="sr-only">{t.language}</span>
        <select
          className="cursor-pointer bg-transparent py-1 pr-1 font-medium text-ink focus:outline-none"
          value={locale}
          onChange={(event) => setLocale(event.target.value === "en" ? "en" : "vi")}
        >
          <option value="vi" lang="vi" className="bg-surface text-ink">
            Tiếng Việt
          </option>
          <option value="en" lang="en" className="bg-surface text-ink">
            English
          </option>
        </select>
      </label>
      <button
        type="button"
        aria-label={t.appearance}
        aria-pressed={theme === "dark"}
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 font-medium text-muted transition hover:border-line-strong hover:bg-inset hover:text-ink"
      >
        {theme === "dark" ? (
          <Moon aria-hidden="true" className="h-3.5 w-3.5" />
        ) : (
          <Sun aria-hidden="true" className="h-3.5 w-3.5" />
        )}
        <span>{theme === "dark" ? t.dark : t.light}</span>
      </button>
    </div>
  );
}
