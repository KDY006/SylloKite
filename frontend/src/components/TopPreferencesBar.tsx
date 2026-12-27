"use client";

import { Moon, Sun } from "lucide-react";
import { usePreferences } from "./Preferences";

export function TopPreferencesBar() {
  const { locale, theme, setLocale, setTheme, t } = usePreferences();

  return (
    <div className="no-print flex shrink-0 items-center gap-1.5 sm:gap-2">
      <div
        role="group"
        aria-label={t.language}
        className="inline-flex items-center rounded-xl border border-line bg-paper-alt p-0.5 shadow-[1px_2px_6px_rgba(43,43,43,0.05)]"
      >
        <button
          type="button"
          lang="vi"
          aria-label="Tiếng Việt"
          aria-pressed={locale === "vi"}
          title="Tiếng Việt"
          onClick={() => setLocale("vi")}
          className={`inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-[10px] border px-2.5 text-xs font-semibold tracking-wide transition ${
            locale === "vi"
              ? "border-hl-yellow-line/70 bg-hl-yellow text-hl-yellow-ink shadow-2xs"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          VI
        </button>
        <button
          type="button"
          lang="en"
          aria-label="English"
          aria-pressed={locale === "en"}
          title="English"
          onClick={() => setLocale("en")}
          className={`inline-flex min-h-8 items-center justify-center whitespace-nowrap rounded-[10px] border px-2.5 text-xs font-semibold tracking-wide transition ${
            locale === "en"
              ? "border-hl-yellow-line/70 bg-hl-yellow text-hl-yellow-ink shadow-2xs"
              : "border-transparent text-muted hover:text-ink"
          }`}
        >
          EN
        </button>
      </div>

      <button
        type="button"
        aria-label={t.appearance}
        aria-pressed={theme === "dark"}
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink shadow-[1px_2px_6px_rgba(43,43,43,0.05)] transition hover:border-hl-sky-line/70 hover:bg-hl-sky/40 sm:px-3"
      >
        {theme === "dark" ? (
          <Moon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Sun aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{theme === "dark" ? t.dark : t.light}</span>
      </button>
    </div>
  );
}
