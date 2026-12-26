"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  History,
  Home,
  KeyRound,
  Languages,
  Layers,
  Library,
  LogIn,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import { getDisplayName, getInitial, useAccountId, useAccountProfile } from "./AccountNav";
import { BrandLogo } from "./BrandLogo";
import { ByokModal } from "./ByokModal";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { browserAuth } from "@/lib/supabase/browser";

export const SAMPLE_DOC_ID = "00000000-0000-4000-8000-000000000101";
export const SAMPLE_PACK_ID = "00000000-0000-4000-8000-000000000201";

interface AppShellProps {
  children: ReactNode;
  defaultCollapsed?: boolean;
  fullBleed?: boolean;
  mobileTitle?: string;
}

export function AppShell({
  children,
  defaultCollapsed = false,
  fullBleed = false,
  mobileTitle,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const accountId = useAccountId();
  const profile = useAccountProfile();
  const { locale, theme, setLocale, setTheme, t } = usePreferences();
  const copy = accountCopy[locale];

  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  const signOut = async () => {
    setDrawerOpen(false);
    await browserAuth()?.auth.signOut({ scope: "local" });
    router.replace("/");
    router.refresh();
  };

  const displayName = getDisplayName(profile);
  const initial = getInitial(displayName, locale);

  const navItems = accountId
    ? [
        { href: "/", label: t.home, icon: Home, active: pathname === "/" },
        {
          href: "/dashboard",
          label: copy.library,
          icon: Library,
          active: pathname === "/dashboard",
        },
        {
          href: "/history",
          label: copy.history,
          icon: History,
          active: pathname === "/history",
        },
        {
          href: `/workspace/${SAMPLE_DOC_ID}`,
          label: t.sample,
          icon: BookOpen,
          active: pathname === `/workspace/${SAMPLE_DOC_ID}`,
        },
      ]
    : [
        { href: "/", label: t.home, icon: Home, active: pathname === "/" },
        {
          href: `/workspace/${SAMPLE_DOC_ID}`,
          label: t.sample,
          icon: BookOpen,
          active: pathname === `/workspace/${SAMPLE_DOC_ID}`,
        },
        {
          href: `/pack/${SAMPLE_PACK_ID}`,
          label: copy.samplePack,
          icon: Layers,
          active: pathname === `/pack/${SAMPLE_PACK_ID}`,
        },
      ];

  const renderSidebarContent = (isCompact: boolean, closeDrawer?: () => void) => (
    <div className="flex h-full flex-col">
      {/* Brand + Collapse Toggle */}
      <div
        className={`flex items-center border-b border-line px-3 py-3.5 ${
          isCompact ? "flex-col gap-2.5" : "justify-between gap-2"
        }`}
      >
        <Link
          href="/"
          onClick={closeDrawer}
          title="SylloKite"
          className="flex min-w-0 items-center gap-2.5 text-sm font-bold tracking-tight text-ink"
        >
          <BrandLogo size={28} />
          {!isCompact && <span className="truncate text-base">SylloKite</span>}
        </Link>

        {closeDrawer ? (
          <button
            type="button"
            onClick={closeDrawer}
            aria-label={copy.closeNavigation}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-inset hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={isCompact ? copy.expandSidebar : copy.collapseSidebar}
            title={isCompact ? copy.expandSidebar : copy.collapseSidebar}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-inset hover:text-ink"
          >
            {isCompact ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* Primary Study Navigation */}
      <nav aria-label={copy.studyNav} className="flex-1 overflow-y-auto px-2.5 py-4">
        {!isCompact && (
          <p className="mb-2 px-2.5 text-xs font-semibold uppercase tracking-wider text-subtle">
            {copy.studyNav}
          </p>
        )}
        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={closeDrawer}
                  aria-current={item.active ? "page" : undefined}
                  title={isCompact ? item.label : undefined}
                  className={`flex min-h-9 items-center rounded-xl text-sm font-medium transition ${
                    isCompact ? "justify-center px-2" : "gap-2.5 px-2.5"
                  } ${
                    item.active
                      ? "bg-accent-soft text-accent ring-1 ring-accent-line"
                      : "text-muted hover:bg-inset hover:text-ink"
                  }`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                  {!isCompact && <span className="truncate">{item.label}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        {/* Preferences & API Key Utilities */}
        <div className="mt-6 border-t border-line pt-4">
          {!isCompact && (
            <p className="mb-2 px-2.5 text-xs font-semibold uppercase tracking-wider text-subtle">
              {copy.preferencesNav}
            </p>
          )}
          <div className="space-y-1">
            {isCompact ? (
              <>
                <button
                  type="button"
                  onClick={() => setLocale(locale === "en" ? "vi" : "en")}
                  aria-label={t.language}
                  title={`${t.language}: ${locale === "en" ? "English" : "Tiếng Việt"}`}
                  className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-inset hover:text-ink"
                >
                  <Languages className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                  aria-label={t.appearance}
                  title={theme === "dark" ? t.dark : t.light}
                  className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-inset hover:text-ink"
                >
                  {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeDrawer?.();
                    setSettingsModalOpen(true);
                  }}
                  aria-label={t.apiSettings}
                  title={t.settings}
                  className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-inset hover:text-ink"
                >
                  <KeyRound className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <label className="flex min-h-9 items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-inset">
                  <Languages aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="sr-only">{t.language}</span>
                  <select
                    className="w-full cursor-pointer bg-transparent py-1 text-xs font-medium text-ink focus:outline-none"
                    value={locale}
                    onChange={(event) => setLocale(event.target.value === "en" ? "en" : "vi")}
                  >
                    <option value="en" lang="en" className="bg-surface text-ink">
                      English
                    </option>
                    <option value="vi" lang="vi" className="bg-surface text-ink">
                      Tiếng Việt
                    </option>
                  </select>
                </label>

                <button
                  type="button"
                  aria-label={t.appearance}
                  aria-pressed={theme === "dark"}
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                  className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  {theme === "dark" ? (
                    <Moon aria-hidden="true" className="h-4 w-4 shrink-0" />
                  ) : (
                    <Sun aria-hidden="true" className="h-4 w-4 shrink-0" />
                  )}
                  <span>{theme === "dark" ? t.dark : t.light}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeDrawer?.();
                    setSettingsModalOpen(true);
                  }}
                  className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{t.settings}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* Bottom Account Footer */}
      <div className="border-t border-line p-2.5">
        {accountId ? (
          <div className="space-y-1">
            <Link
              href="/settings"
              onClick={closeDrawer}
              aria-current={pathname === "/settings" ? "page" : undefined}
              title={isCompact ? copy.settings : undefined}
              className={`flex min-h-9 items-center rounded-xl text-xs font-medium transition ${
                isCompact ? "justify-center px-2" : "gap-2.5 px-2.5"
              } ${
                pathname === "/settings"
                  ? "bg-accent-soft text-accent ring-1 ring-accent-line"
                  : "text-muted hover:bg-inset hover:text-ink"
              }`}
            >
              <Settings aria-hidden="true" className="h-4 w-4 shrink-0" />
              {!isCompact && <span className="truncate">{copy.settings}</span>}
            </Link>

            {isCompact ? (
              <button
                type="button"
                onClick={signOut}
                aria-label={copy.signOut}
                title={displayName ? `${displayName} · ${copy.signOut}` : copy.signOut}
                className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-inset hover:text-ink"
              >
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl bg-surface px-2.5 py-2 ring-1 ring-line">
                <Link
                  href="/settings"
                  onClick={closeDrawer}
                  className="flex min-w-0 items-center gap-2"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-ink"
                  >
                    {initial}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-ink">
                      {displayName || copy.myLibrary}
                    </span>
                    {profile?.email && (
                      <span className="block truncate text-xs text-subtle">
                        {profile.email}
                      </span>
                    )}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={signOut}
                  aria-label={copy.signOut}
                  title={copy.signOut}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-inset hover:text-ink"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <Link
              href="/login"
              onClick={closeDrawer}
              title={isCompact ? copy.login : undefined}
              className={`flex min-h-9 items-center rounded-xl text-xs font-semibold transition ${
                isCompact ? "justify-center px-2" : "justify-center gap-2 px-3"
              } bg-primary text-primary-ink hover:bg-primary-hover`}
            >
              <LogIn aria-hidden="true" className="h-4 w-4 shrink-0" />
              {!isCompact && <span>{copy.login}</span>}
            </Link>
            <Link
              href="/signup"
              onClick={closeDrawer}
              title={isCompact ? copy.signup : undefined}
              className={`flex min-h-9 items-center rounded-xl border border-line bg-surface text-xs font-semibold text-ink transition hover:bg-inset ${
                isCompact ? "justify-center px-2" : "justify-center gap-2 px-3"
              }`}
            >
              <UserPlus aria-hidden="true" className="h-4 w-4 shrink-0" />
              {!isCompact && <span>{copy.signup}</span>}
            </Link>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`flex bg-canvas text-ink ${
        fullBleed ? "h-screen overflow-hidden" : "min-h-screen"
      }`}
    >
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden shrink-0 border-r border-line bg-sidebar transition-[width] duration-200 lg:flex lg:flex-col ${
          fullBleed ? "h-screen" : "sticky top-0 h-screen"
        } ${collapsed ? "w-16" : "w-60"}`}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      {/* Mobile Slide-over Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={copy.studyNav}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
          className="no-print fixed inset-0 z-50 flex bg-scrim/60 backdrop-blur-xs lg:hidden"
        >
          <aside className="flex h-full w-64 max-w-[82vw] flex-col border-r border-line bg-sidebar shadow-2xl">
            {renderSidebarContent(false, () => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Mobile Top Bar */}
        <header className="no-print flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={copy.openNavigation}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-inset hover:text-ink"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link href="/" className="flex min-w-0 items-center gap-2">
              <BrandLogo size={24} />
              <span className="truncate text-sm font-bold text-ink">
                {mobileTitle || "SylloKite"}
              </span>
            </Link>
          </div>

          {accountId ? (
            <Link
              href="/settings"
              aria-label={copy.settings}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-ink"
            >
              {initial}
            </Link>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-8 shrink-0 items-center rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-ink"
            >
              {copy.login}
            </Link>
          )}
        </header>

        <div className={`min-w-0 flex-1 ${fullBleed ? "flex flex-col overflow-hidden" : ""}`}>
          {children}
        </div>
      </div>

      <ByokModal open={settingsModalOpen} onClose={() => setSettingsModalOpen(false)} />
    </div>
  );
}
