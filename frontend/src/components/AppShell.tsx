"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  ChevronDown,
  HelpCircle,
  History,
  Home,
  Languages,
  Library,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { getDisplayName, getInitial, useAccountId, useAccountProfile } from "./AccountNav";
import { BrandLogo } from "./BrandLogo";
import { WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { TopUtilityBar } from "./TopUtilityBar";
import { accountCopy } from "@/lib/account-copy";
import { groupsCopy } from "@/lib/groups-copy";
import {
  getRecentWorkspaceHref,
  removeRecentWorkspace,
  useRecentWorkspaces,
} from "@/lib/recent-workspaces";
import { browserAuth, clearSessionOnlyMarkers } from "@/lib/supabase/browser";

type TabTone = "yellow" | "sky" | "mint" | "pink";

const drawerToneStyles: Record<
  TabTone,
  { active: string; chip: string; hover: string }
> = {
  yellow: {
    active:
      "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-[2px_3px_10px_rgba(43,43,43,0.09)]",
    chip: "bg-hl-yellow/80 text-hl-yellow-ink",
    hover: "hover:border-hl-yellow-line/70 hover:bg-hl-yellow/45 hover:text-ink",
  },
  sky: {
    active:
      "border-hl-sky-line bg-hl-sky text-hl-sky-ink shadow-[2px_3px_10px_rgba(43,43,43,0.09)]",
    chip: "bg-hl-sky/80 text-hl-sky-ink",
    hover: "hover:border-hl-sky-line/70 hover:bg-hl-sky/45 hover:text-ink",
  },
  mint: {
    active:
      "border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-[2px_3px_10px_rgba(43,43,43,0.09)]",
    chip: "bg-hl-mint/80 text-hl-mint-ink",
    hover: "hover:border-hl-mint-line/70 hover:bg-hl-mint/45 hover:text-ink",
  },
  pink: {
    active:
      "border-hl-pink-line bg-hl-pink text-hl-pink-ink shadow-[2px_3px_10px_rgba(43,43,43,0.09)]",
    chip: "bg-hl-pink/80 text-hl-pink-ink",
    hover: "hover:border-hl-pink-line/70 hover:bg-hl-pink/45 hover:text-ink",
  },
};

const binderIconTone: Record<TabTone, string> = {
  yellow: "text-hl-yellow-ink",
  sky: "text-hl-sky-ink",
  pink: "text-hl-pink-ink",
  mint: "text-hl-mint-ink",
};

export interface AppShellProps {
  children: ReactNode;
  fullBleed?: boolean;
  mobileTitle?: string;
  /** Contextual left header slot (e.g., Workspace back button + document title) */
  headerLeft?: ReactNode;
  /** Contextual center header slot (e.g., Workspace 4 binder tabs) */
  headerCenter?: ReactNode;
  /** Contextual right header slot rendered beside TopUtilityBar & Avatar */
  headerRight?: ReactNode;
  /** Optional mobile secondary strip rendered directly below the mobile top bar (< 1024px) */
  mobileSubHeader?: ReactNode;
}

export function AppShell({
  children,
  fullBleed = false,
  mobileTitle,
  headerLeft,
  headerCenter,
  headerRight,
  mobileSubHeader,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const accountId = useAccountId();
  const profile = useAccountProfile();
  const { locale, theme, setLocale, setTheme, t } = usePreferences();
  const copy = accountCopy[locale];
  const groupNavCopy = groupsCopy[locale];

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [resumeMenuOpen, setResumeMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const resumeMenuRef = useRef<HTMLDivElement | null>(null);
  const recentWorkspaces = useRecentWorkspaces();
  const latestWorkspace = recentWorkspaces[0] ?? null;

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountMenuOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        accountMenuRef.current &&
        !accountMenuRef.current.contains(event.target as Node)
      ) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!resumeMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setResumeMenuOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        resumeMenuRef.current &&
        !resumeMenuRef.current.contains(event.target as Node)
      ) {
        setResumeMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [resumeMenuOpen]);

  const signOut = async () => {
    setDrawerOpen(false);
    setAccountMenuOpen(false);
    clearSessionOnlyMarkers();
    await browserAuth()?.auth.signOut({ scope: "local" });
    router.replace("/");
    router.refresh();
  };

  const displayName = getDisplayName(profile);
  const initial = getInitial(displayName, locale);
  const hasCustomWorkspaceHeader = Boolean(headerLeft || headerCenter);
  const isConstrainedHeader = !hasCustomWorkspaceHeader && !fullBleed;

  const navItems: Array<{
    href: string;
    label: string;
    icon: typeof Home;
    active: boolean;
    tone: TabTone;
  }> = accountId
    ? [
        { href: "/", label: t.home, icon: Home, active: pathname === "/", tone: "yellow" },
        {
          href: "/dashboard",
          label: copy.library,
          icon: Library,
          active: pathname === "/dashboard",
          tone: "sky",
        },
        {
          href: "/groups",
          label: groupNavCopy.navLabel,
          icon: Users,
          active: pathname === "/groups" || pathname.startsWith("/groups/"),
          tone: "pink",
        },
        {
          href: "/history",
          label: copy.history,
          icon: History,
          active: pathname === "/history",
          tone: "mint",
        },
      ]
    : [{ href: "/", label: t.home, icon: Home, active: pathname === "/", tone: "yellow" }];

  return (
    <div
      className={`flex flex-col bg-canvas text-ink ${
        fullBleed ? "h-screen overflow-hidden" : "min-h-screen"
      }`}
    >
      {/* Desktop Top Binder-Tab Bar (~52px) */}
      <header
        className={`binder-bar no-print hidden h-[52px] shrink-0 lg:block ${
          fullBleed ? "relative z-40" : "sticky top-0 z-40"
        }`}
      >
        <div
          className={`flex h-full w-full items-stretch justify-between ${
            isConstrainedHeader
              ? "mx-auto max-w-7xl gap-3 px-4 sm:px-6 lg:px-8"
              : "gap-3 px-4 xl:gap-5 xl:px-6"
          }`}
        >
        {/* Left: Workspace Context OR Brand + 4 Top Binder-Tabs */}
        {hasCustomWorkspaceHeader ? (
          <div className="flex min-w-0 flex-1 items-center gap-2 pr-1">
            {headerLeft}
          </div>
        ) : (
          <div className="flex min-w-0 items-stretch gap-3">
            <Link
              href="/"
              title="SylloKite"
              className="flex shrink-0 items-center gap-2 pr-1 text-ink transition hover:opacity-90"
            >
              <BrandLogo size={28} />
              <span className="font-display text-2xl leading-none tracking-wide">
                SylloKite
              </span>
            </Link>

            <nav
              aria-label={copy.studyNav}
              className="flex h-full items-end gap-1 pt-2"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={item.active ? "page" : undefined}
                    className={`binder-tab binder-tab-${item.tone} h-[42px] shrink-0 whitespace-nowrap px-3 text-xs font-medium xl:px-4 xl:text-[13px] ${
                      item.active ? "binder-tab-active" : ""
                    }`}
                  >
                    <Icon
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 shrink-0 ${
                        item.active ? binderIconTone[item.tone] : "opacity-80"
                      }`}
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}

              {/* 5th Binder Tab: Quick Resume ("Đang học") — hidden if no recent workspaces */}
              {accountId && latestWorkspace && (
                <div ref={resumeMenuRef} className="relative flex h-[42px] shrink-0 items-stretch">
                  <div
                    className={`binder-tab h-full overflow-hidden border-t-[3px] border-t-[var(--sk-tab-accent-yellow)] px-0 text-xs font-semibold xl:text-[13px] ${
                      resumeMenuOpen
                        ? "border-x-line bg-canvas text-ink shadow-[0_-1px_6px_rgba(43,43,43,0.05)]"
                        : "bg-hl-yellow/45 text-hl-yellow-ink hover:bg-hl-yellow/75"
                    }`}
                  >
                    <Link
                      href={getRecentWorkspaceHref(latestWorkspace)}
                      title={copy.resumeJumpLatest(latestWorkspace.title)}
                      className="inline-flex h-full items-center gap-1.5 whitespace-nowrap pl-3 pr-2 transition hover:opacity-90"
                    >
                      <BookOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-hl-yellow-ink" />
                      <span>{copy.resumeTab}</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => setResumeMenuOpen((open) => !open)}
                      aria-expanded={resumeMenuOpen}
                      aria-haspopup="menu"
                      aria-label={copy.resumeMenuLabel}
                      title={copy.resumeMenuLabel}
                      className="inline-flex h-full items-center justify-center border-l border-hl-yellow-line/50 px-1.5 text-hl-yellow-ink transition hover:bg-hl-yellow/90"
                    >
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 transition-transform ${resumeMenuOpen ? "rotate-180" : ""}`}
                      />
                    </button>
                  </div>

                  {resumeMenuOpen && (
                    <div
                      role="menu"
                      aria-label={copy.resumeMenuLabel}
                      className="absolute left-0 top-full z-50 mt-2 w-72 rounded-2xl border border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] p-2.5 text-ink shadow-[var(--sk-paper-shadow-lift)]"
                    >
                      <WashiTape variant="yellow" className="-top-2 left-8 -rotate-1" />
                      <p className="px-2 pb-1.5 pt-0.5 font-display text-base tracking-wide text-ink">
                        {copy.resumeMenuLabel}
                      </p>

                      <ul className="space-y-1">
                        {recentWorkspaces.map((entry) => (
                          <li
                            key={entry.folderId}
                            className="group flex items-center gap-1 rounded-xl border border-line/80 bg-surface/95 px-2.5 py-2 transition hover:border-line-strong hover:bg-surface"
                          >
                            <Link
                              href={getRecentWorkspaceHref(entry)}
                              role="menuitem"
                              onClick={() => setResumeMenuOpen(false)}
                              className="min-w-0 flex-1"
                            >
                              <p className="truncate text-xs font-semibold text-ink group-hover:text-accent">
                                {entry.title}
                              </p>
                              <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-subtle">
                                {entry.activeDocTitle
                                  ? copy.resumePageMeta(entry.activeDocTitle, entry.page)
                                  : copy.resumeEmptyDoc}
                              </p>
                            </Link>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeRecentWorkspace(entry.folderId);
                                if (recentWorkspaces.length <= 1) {
                                  setResumeMenuOpen(false);
                                }
                              }}
                              aria-label={copy.resumeRemoveItem(entry.title)}
                              title={copy.resumeRemoveItem(entry.title)}
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-subtle transition hover:bg-danger-soft hover:text-danger"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </nav>
          </div>
        )}

        {/* Center: Contextual Binder Tabs (Workspace modes) */}
        {headerCenter && (
          <div className="flex h-full shrink-0 items-end px-1 pt-2 xl:px-3">
            {headerCenter}
          </div>
        )}

        {/* Right: Contextual Actions + TopUtilityBar + Account Avatar Popover */}
        <div
          className={`flex shrink-0 items-center ${
            hasCustomWorkspaceHeader ? "gap-1.5 xl:gap-2" : "gap-2"
          }`}
        >
          {headerRight}

          {accountId ? (
            <>
              <TopUtilityBar compact />

              <div ref={accountMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((open) => !open)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label={copy.accountMenu}
                  title={displayName || copy.accountMenu}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-full border font-display text-sm font-bold shadow-[1px_2px_6px_rgba(43,43,43,0.08)] transition ${
                    accountMenuOpen || pathname === "/settings"
                      ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink ring-2 ring-hl-yellow-line/45"
                      : "border-hl-yellow-line/90 bg-hl-yellow text-hl-yellow-ink hover:brightness-95"
                  }`}
                >
                  {initial}
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    aria-label={copy.accountMenu}
                    className="absolute right-0 top-full z-50 mt-2.5 w-64 rounded-2xl border border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] p-3 text-ink shadow-[var(--sk-paper-shadow-lift)]"
                  >
                    <WashiTape variant="pink" className="-top-2 right-6 rotate-1" />

                    <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface/95 px-2.5 py-2">
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-hl-yellow-line bg-hl-yellow font-display text-base font-bold text-hl-yellow-ink"
                      >
                        {initial}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-ink">
                          {displayName || copy.myLibrary}
                        </p>
                        {profile?.email && (
                          <p className="truncate text-[11px] text-subtle">
                            {profile.email}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 space-y-1 border-t border-dashed border-line-strong/60 pt-2">
                      <Link
                        href="/settings"
                        role="menuitem"
                        onClick={() => setAccountMenuOpen(false)}
                        className={`flex min-h-9 w-full items-center gap-2 rounded-xl px-2.5 text-xs font-medium transition ${
                          pathname === "/settings"
                            ? "border border-hl-pink-line bg-hl-pink font-semibold text-hl-pink-ink"
                            : "text-ink hover:bg-surface/90"
                        }`}
                      >
                        <Settings aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                        <span>{copy.settings}</span>
                      </Link>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={signOut}
                        className="flex min-h-9 w-full items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-danger-soft hover:text-danger"
                      >
                        <LogOut aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                        <span>{copy.signOut}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLocale(locale === "en" ? "vi" : "en")}
                aria-label={t.language}
                title={locale === "en" ? "English" : "Tiếng Việt"}
                className="inline-flex h-8 items-center gap-1 rounded-full border border-line bg-surface px-2.5 font-mono text-[11px] font-semibold text-muted transition hover:border-line-strong hover:text-ink"
              >
                <Languages aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{locale.toUpperCase()}</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                aria-label={t.appearance}
                aria-pressed={theme === "dark"}
                title={theme === "dark" ? t.dark : t.light}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-muted transition hover:border-line-strong hover:text-ink"
              >
                {theme === "dark" ? (
                  <Sun aria-hidden="true" className="h-3.5 w-3.5 text-hl-yellow-ink" />
                ) : (
                  <Moon aria-hidden="true" className="h-3.5 w-3.5" />
                )}
              </button>
              <Link
                href="/guide"
                aria-label={copy.userGuide}
                title={copy.userGuide}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                  pathname === "/guide"
                    ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                    : "border-line bg-surface text-muted hover:border-hl-sky-line hover:bg-hl-sky/50 hover:text-hl-sky-ink"
                }`}
              >
                <HelpCircle aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/?auth=login"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-semibold text-primary-ink shadow-2xs transition hover:bg-primary-hover"
              >
                <LogIn aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{copy.login}</span>
              </Link>
            </div>
          )}
        </div>
        </div>
      </header>

      {/* Mobile Compact Top Bar (< 1024px) */}
      <header
        className={`binder-bar no-print flex h-[52px] shrink-0 items-center justify-between gap-2 lg:hidden ${
          isConstrainedHeader ? "px-4 sm:px-6" : "px-3"
        } ${
          fullBleed ? "relative z-40" : "sticky top-0 z-40"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={copy.openNavigation}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted transition hover:bg-hl-yellow/50 hover:text-ink"
          >
            <Menu className="h-4 w-4" />
          </button>

          {headerLeft ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">{headerLeft}</div>
          ) : (
            <Link href="/" className="flex min-w-0 items-center gap-2">
              <BrandLogo size={24} />
              <span
                className={`truncate text-ink ${
                  mobileTitle ? "text-sm font-bold" : "font-display text-xl leading-none"
                }`}
              >
                {mobileTitle || "SylloKite"}
              </span>
            </Link>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {headerRight}
          {accountId ? (
            <TopUtilityBar compact />
          ) : (
            <Link
              href="/?auth=login"
              className="inline-flex h-8 shrink-0 items-center rounded-full bg-primary px-3 text-xs font-semibold text-primary-ink"
            >
              {copy.login}
            </Link>
          )}
        </div>
      </header>

      {/* Optional Mobile Secondary Strip (e.g., 4 horizontally scrollable Workspace Binder-Tabs) */}
      {mobileSubHeader && (
        <div className="no-print shrink-0 lg:hidden">{mobileSubHeader}</div>
      )}

      {/* Mobile Slide-Over Navigation Drawer */}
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
            <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-3.5">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className="flex min-w-0 items-center gap-2.5 text-ink"
              >
                <BrandLogo size={28} />
                <span className="truncate font-display text-2xl leading-none tracking-wide">
                  SylloKite
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label={copy.closeNavigation}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-muted transition hover:border-line hover:bg-surface hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav aria-label={copy.studyNav} className="flex-1 overflow-y-auto px-2.5 py-4">
              <p className="mb-2 px-2 font-display text-base tracking-wide text-subtle">
                {copy.studyNav}
              </p>
              <ul className="space-y-1.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const palette = drawerToneStyles[item.tone];
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setDrawerOpen(false)}
                        aria-current={item.active ? "page" : undefined}
                        className={`index-tab flex min-h-10 items-center gap-2.5 rounded-r-xl rounded-l-md border px-2.5 text-sm font-medium ${
                          item.active
                            ? `${palette.active} font-semibold`
                            : `border-transparent bg-surface/65 text-muted ${palette.hover}`
                        }`}
                      >
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                            item.active ? "bg-surface/65" : palette.chip
                          }`}
                        >
                          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              {accountId && recentWorkspaces.length > 0 && (
                <div className="mt-5 border-t border-dashed border-line-strong/60 pt-4">
                  <p className="mb-2 px-2 font-display text-base tracking-wide text-subtle">
                    {copy.resumeTab}
                  </p>
                  <ul className="space-y-1.5">
                    {recentWorkspaces.map((entry) => (
                      <li
                        key={entry.folderId}
                        className="flex items-center gap-1 rounded-xl border border-hl-yellow-line/70 bg-hl-yellow/35 px-2.5 py-2"
                      >
                        <Link
                          href={getRecentWorkspaceHref(entry)}
                          onClick={() => setDrawerOpen(false)}
                          className="min-w-0 flex-1"
                        >
                          <p className="truncate text-xs font-semibold text-ink">
                            {entry.title}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-muted">
                            {entry.activeDocTitle
                              ? copy.resumePageMeta(entry.activeDocTitle, entry.page)
                              : copy.resumeEmptyDoc}
                          </p>
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeRecentWorkspace(entry.folderId)}
                          aria-label={copy.resumeRemoveItem(entry.title)}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted hover:bg-danger-soft hover:text-danger"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!accountId && (
                <div className="mt-6 border-t border-dashed border-line-strong/60 pt-4">
                  <p className="mb-2 px-2 font-display text-base tracking-wide text-subtle">
                    {copy.preferencesNav}
                  </p>
                  <div className="space-y-1">
                    <label className="flex min-h-9 items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-surface/80">
                      <Languages aria-hidden="true" className="h-4 w-4 shrink-0" />
                      <span className="sr-only">{t.language}</span>
                      <select
                        className="w-full cursor-pointer bg-transparent py-1 text-xs font-medium text-ink focus:outline-none"
                        value={locale}
                        onChange={(event) =>
                          setLocale(event.target.value === "en" ? "en" : "vi")
                        }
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
                      className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-surface/80 hover:text-ink"
                    >
                      {theme === "dark" ? (
                        <Moon aria-hidden="true" className="h-4 w-4 shrink-0" />
                      ) : (
                        <Sun aria-hidden="true" className="h-4 w-4 shrink-0" />
                      )}
                      <span>{theme === "dark" ? t.dark : t.light}</span>
                    </button>
                  </div>
                </div>
              )}
            </nav>

            <div className="border-t border-line p-2.5">
              {accountId ? (
                <div className="space-y-1.5">
                  <Link
                    href="/settings"
                    onClick={() => setDrawerOpen(false)}
                    aria-current={pathname === "/settings" ? "page" : undefined}
                    className={`index-tab flex min-h-9 items-center gap-2.5 rounded-r-xl rounded-l-md border px-2.5 text-xs font-medium ${
                      pathname === "/settings"
                        ? "border-hl-pink-line bg-hl-pink font-semibold text-hl-pink-ink"
                        : "border-transparent text-muted hover:bg-surface/80 hover:text-ink"
                    }`}
                  >
                    <Settings aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span className="truncate">{copy.settings}</span>
                  </Link>

                  <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 shadow-[1px_2px_6px_rgba(43,43,43,0.06)]">
                    <Link
                      href="/settings"
                      onClick={() => setDrawerOpen(false)}
                      className="flex min-w-0 items-center gap-2"
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-hl-yellow-line bg-hl-yellow font-display text-sm font-bold text-hl-yellow-ink"
                      >
                        {initial}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-ink">
                          {displayName || copy.myLibrary}
                        </span>
                        {profile?.email && (
                          <span className="block truncate text-[11px] text-subtle">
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
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Link
                    href="/?auth=login"
                    onClick={() => setDrawerOpen(false)}
                    className="flex min-h-9 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-ink shadow-[1px_2px_6px_rgba(43,43,43,0.12)] hover:bg-primary-hover"
                  >
                    <LogIn aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>{copy.login}</span>
                  </Link>
                  <Link
                    href="/?auth=signup"
                    onClick={() => setDrawerOpen(false)}
                    className="flex min-h-9 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition hover:bg-hl-yellow/40"
                  >
                    <UserPlus aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>{copy.signup}</span>
                  </Link>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Workspace / Page Canvas */}
      <div
        className={`min-w-0 flex-1 ${
          fullBleed
            ? "flex min-h-0 flex-col overflow-hidden lg:h-[calc(100vh-52px)]"
            : ""
        }`}
      >
        {children}
      </div>
    </div>
  );
}
