"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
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
import { usePreferences } from "./Preferences";
import { TopUtilityBar } from "./TopUtilityBar";
import { accountCopy } from "@/lib/account-copy";
import { groupsCopy } from "@/lib/groups-copy";
import { browserAuth, clearSessionOnlyMarkers } from "@/lib/supabase/browser";

type TabTone = "yellow" | "sky" | "mint" | "pink";

const tabToneStyles: Record<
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
  const groupNavCopy = groupsCopy[locale];

  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);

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
    clearSessionOnlyMarkers();
    await browserAuth()?.auth.signOut({ scope: "local" });
    router.replace("/");
    router.refresh();
  };

  const handleDesktopSidebarClick = (event: React.MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, select, input, label")) return;
    setCollapsed((c) => !c);
  };

  const displayName = getDisplayName(profile);
  const initial = getInitial(displayName, locale);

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

  const renderSidebarContent = (isCompact: boolean, closeDrawer?: () => void) => (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div
        className={`flex items-center border-b border-line px-3 py-3.5 ${
          isCompact ? "justify-center" : "justify-between gap-2"
        }`}
      >
        <Link
          href="/"
          onClick={closeDrawer}
          title="SylloKite"
          className="flex min-w-0 items-center gap-2.5 text-ink"
        >
          <BrandLogo size={30} />
          {!isCompact && (
            <span className="truncate font-display text-2xl leading-none tracking-wide">
              SylloKite
            </span>
          )}
        </Link>

        {closeDrawer && (
          <button
            type="button"
            onClick={closeDrawer}
            aria-label={copy.closeNavigation}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-muted transition hover:border-line hover:bg-surface hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Primary Study Navigation — Multicolor Notebook Index Tabs */}
      <nav aria-label={copy.studyNav} className="flex-1 overflow-y-auto px-2.5 py-4">
        {!isCompact && (
          <p className="mb-2 px-2 font-display text-base tracking-wide text-subtle">
            {copy.studyNav}
          </p>
        )}
        <ul className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const palette = tabToneStyles[item.tone];
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={closeDrawer}
                  aria-current={item.active ? "page" : undefined}
                  title={isCompact ? item.label : undefined}
                  className={`index-tab flex min-h-10 items-center border text-sm font-medium ${
                    isCompact
                      ? "justify-center rounded-xl px-2"
                      : "gap-2.5 rounded-r-xl rounded-l-md px-2.5"
                  } ${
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
                  {!isCompact && <span className="truncate">{item.label}</span>}
                </Link>
              </li>
            );
          })}
        </ul>

        {/* Preferences (guest-only; signed-in users manage preferences in /settings) */}
        {!accountId && (
          <div className="mt-6 border-t border-dashed border-line-strong/60 pt-4">
            {!isCompact && (
              <p className="mb-2 px-2 font-display text-base tracking-wide text-subtle">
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
                    className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-surface hover:text-ink"
                  >
                    <Languages className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                    aria-label={t.appearance}
                    title={theme === "dark" ? t.dark : t.light}
                    className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-surface hover:text-ink"
                  >
                    {theme === "dark" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
                  </button>
                </>
              ) : (
                <>
                  <label className="flex min-h-9 items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-surface/80">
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
                    className="flex min-h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-xs font-medium text-muted transition hover:bg-surface/80 hover:text-ink"
                  >
                    {theme === "dark" ? (
                      <Moon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    ) : (
                      <Sun aria-hidden="true" className="h-4 w-4 shrink-0" />
                    )}
                    <span>{theme === "dark" ? t.dark : t.light}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </nav>

      {/* Bottom Account Footer */}
      <div className="border-t border-line p-2.5">
        {accountId ? (
          <div className="space-y-1.5">
            <Link
              href="/settings"
              onClick={closeDrawer}
              aria-current={pathname === "/settings" ? "page" : undefined}
              title={isCompact ? copy.settings : undefined}
              className={`index-tab flex min-h-9 items-center border text-xs font-medium ${
                isCompact
                  ? "justify-center rounded-xl px-2"
                  : "gap-2.5 rounded-r-xl rounded-l-md px-2.5"
              } ${
                pathname === "/settings"
                  ? "border-hl-pink-line bg-hl-pink font-semibold text-hl-pink-ink"
                  : "border-transparent text-muted hover:bg-surface/80 hover:text-ink"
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
                className="flex h-9 w-full items-center justify-center rounded-xl text-muted transition hover:bg-surface hover:text-ink"
              >
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 shadow-[1px_2px_6px_rgba(43,43,43,0.06)]">
                <Link
                  href="/settings"
                  onClick={closeDrawer}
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
              href="/?auth=login"
              onClick={closeDrawer}
              title={isCompact ? copy.login : undefined}
              className={`flex min-h-9 items-center rounded-xl text-xs font-semibold transition ${
                isCompact ? "justify-center px-2" : "justify-center gap-2 px-3"
              } bg-primary text-primary-ink shadow-[1px_2px_6px_rgba(43,43,43,0.12)] hover:bg-primary-hover`}
            >
              <LogIn aria-hidden="true" className="h-4 w-4 shrink-0" />
              {!isCompact && <span>{copy.login}</span>}
            </Link>
            <Link
              href="/?auth=signup"
              onClick={closeDrawer}
              title={isCompact ? copy.signup : undefined}
              className={`flex min-h-9 items-center rounded-xl border border-line bg-surface text-xs font-semibold text-ink transition hover:bg-hl-yellow/40 ${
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
      className={`flex text-ink ${
        fullBleed ? "h-screen overflow-hidden" : "min-h-screen"
      }`}
    >
      {/* Desktop Study-Journal Sidebar — Click empty sidebar area to collapse/expand */}
      <aside
        onClick={handleDesktopSidebarClick}
        title={collapsed ? copy.expandSidebar : copy.collapseSidebar}
        className={`no-print hidden shrink-0 cursor-pointer border-r border-line bg-sidebar transition-[width] duration-200 lg:flex lg:flex-col ${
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
        <header className="no-print flex items-center justify-between gap-2 border-b border-line bg-surface/95 px-4 py-2.5 lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={copy.openNavigation}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-paper-alt text-muted transition hover:bg-hl-yellow/50 hover:text-ink"
            >
              <Menu className="h-4 w-4" />
            </button>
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
          </div>

          {accountId ? (
            <TopUtilityBar compact />
          ) : (
            <Link
              href="/?auth=login"
              className="inline-flex min-h-8 shrink-0 items-center rounded-xl bg-primary px-3 py-1 text-xs font-semibold text-primary-ink"
            >
              {copy.login}
            </Link>
          )}
        </header>

        {/* Desktop Top-Right Utility Bar (Clock/Pomodoro + Bell + Theme) */}
        {accountId && (
          <div
            className={`no-print hidden lg:flex lg:items-center lg:justify-end ${
              fullBleed
                ? "shrink-0 border-b border-line bg-surface/90 px-4 py-1.5"
                : "sticky top-0 z-30 border-b border-line/70 bg-canvas/85 px-6 py-2 backdrop-blur-xs"
            }`}
          >
            <TopUtilityBar />
          </div>
        )}

        <div className={`min-w-0 flex-1 ${fullBleed ? "flex flex-col overflow-hidden" : ""}`}>
          {children}
        </div>
      </div>
    </div>
  );
}
