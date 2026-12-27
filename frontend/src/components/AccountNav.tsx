"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { fetchProfile } from "@/lib/api";
import {
  browserAuth,
  clearSessionOnlyMarkers,
  shouldExpireUnrememberedSession,
} from "@/lib/supabase/browser";
import type { Profile } from "@/lib/types";

interface AccountContextValue {
  accountId: string | null;
  profile: Profile | null;
  setProfile: (profile: Profile) => void;
}

const AccountContext = createContext<AccountContextValue>({
  accountId: null,
  profile: null,
  setProfile: () => {},
});

export function AccountProvider({
  accountId,
  children,
}: {
  accountId: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<{ accountId: string; profile: Profile } | null>(null);

  useEffect(() => {
    if (!accountId) return;
    if (shouldExpireUnrememberedSession()) {
      clearSessionOnlyMarkers();
      void browserAuth()
        ?.auth.signOut({ scope: "local" })
        .finally(() => {
          router.replace("/");
          router.refresh();
        });
      return;
    }
    let active = true;
    fetchProfile()
      .then((profile) => {
        if (active) setLoaded({ accountId, profile });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [accountId, router]);

  const setProfile = useCallback(
    (profile: Profile) => {
      if (!accountId) return;
      setLoaded({ accountId, profile });
    },
    [accountId]
  );

  const profile = accountId && loaded?.accountId === accountId ? loaded.profile : null;

  return (
    <AccountContext.Provider value={{ accountId, profile, setProfile }}>
      {children}
    </AccountContext.Provider>
  );
}

export function useAccountId() {
  return useContext(AccountContext).accountId ?? undefined;
}

export function useAccountProfile() {
  return useContext(AccountContext).profile;
}

export function useSetAccountProfile() {
  return useContext(AccountContext).setProfile;
}

export function NavigationHint({ label }: { label: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <LoaderCircle
      aria-label={label}
      className="ml-1.5 inline h-3.5 w-3.5 animate-spin align-text-bottom text-subtle"
    />
  );
}

export function getDisplayName(profile: Profile | null): string {
  const rawName = (profile?.display_name || "").trim();
  const emailFallback = profile?.email?.split("@")[0]?.trim() || "";
  return rawName || emailFallback;
}

export function getInitial(name: string, locale: string): string {
  return name ? Array.from(name)[0].toLocaleUpperCase(locale) : "U";
}

export function AccountNav() {
  const { accountId: id, profile } = useContext(AccountContext);
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = usePreferences();
  const t = accountCopy[locale];
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [menuOpen]);

  const navLinkClass = (href: string) =>
    `inline-flex min-h-8 items-center rounded-lg px-2.5 py-1 text-xs font-medium transition ${
      pathname === href
        ? "bg-accent-soft text-accent ring-1 ring-accent-line"
        : "text-muted hover:bg-inset hover:text-ink"
    }`;

  if (!id) {
    return (
      <nav aria-label="Account" className="no-print flex flex-wrap items-center gap-1.5">
        <Link
          className="inline-flex min-h-8 items-center rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
          href="/?auth=login"
        >
          {t.login}
        </Link>
        <Link
          className="inline-flex min-h-8 items-center rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-inset"
          href="/?auth=signup"
        >
          {t.signup}
        </Link>
      </nav>
    );
  }

  async function signOut() {
    setMenuOpen(false);
    clearSessionOnlyMarkers();
    await browserAuth()?.auth.signOut({ scope: "local" });
    router.replace("/");
    router.refresh();
  }

  const displayName = getDisplayName(profile);
  const initial = getInitial(displayName, locale);

  return (
    <nav aria-label="Workspace navigation" className="no-print flex items-center gap-1.5">
      <div className="hidden items-center gap-1.5 sm:flex">
        <Link
          className={navLinkClass("/dashboard")}
          href="/dashboard"
          aria-current={pathname === "/dashboard" ? "page" : undefined}
        >
          {t.library}
        </Link>
        <Link
          className={navLinkClass("/history")}
          href="/history"
          aria-current={pathname === "/history" ? "page" : undefined}
        >
          {t.history}
        </Link>

        {displayName && (
          <Link
            href="/settings"
            title={t.settings}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-inset/75 py-0.5 pl-1 pr-2.5 text-xs font-medium text-ink transition hover:border-line-strong"
          >
            <span
              aria-hidden="true"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-ink"
            >
              {initial}
            </span>
            <span className="max-w-[132px] truncate">{displayName}</span>
          </Link>
        )}

        <button
          type="button"
          onClick={signOut}
          className="inline-flex min-h-8 items-center rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
        >
          {t.signOut}
        </button>
      </div>

      <div ref={menuRef} className="relative sm:hidden">
        <button
          type="button"
          aria-label={t.accountMenu}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((open) => !open)}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pl-1 pr-2 text-xs font-medium text-ink transition hover:border-line-strong hover:bg-inset"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-ink"
          >
            {initial}
          </span>
          <span className="max-w-[88px] truncate">{displayName || t.library}</span>
          <ChevronDown
            aria-hidden="true"
            className={`h-3.5 w-3.5 text-muted transition ${menuOpen ? "rotate-180" : ""}`}
          />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-full z-40 mt-1.5 w-52 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
          >
            {displayName && (
              <div className="border-b border-line px-2.5 py-2">
                <p className="truncate text-xs font-semibold text-ink">{displayName}</p>
                {profile?.email && (
                  <p className="mt-0.5 truncate text-xs text-subtle">{profile.email}</p>
                )}
              </div>
            )}
            <div className="py-1">
              <Link
                role="menuitem"
                href="/dashboard"
                onClick={() => setMenuOpen(false)}
                className="block rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-inset"
              >
                {t.library}
              </Link>
              <Link
                role="menuitem"
                href="/history"
                onClick={() => setMenuOpen(false)}
                className="mt-0.5 block rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-inset"
              >
                {t.history}
              </Link>
              <Link
                role="menuitem"
                href="/settings"
                onClick={() => setMenuOpen(false)}
                className="mt-0.5 block rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-inset"
              >
                {t.settings}
              </Link>
            </div>
            <div className="border-t border-line pt-1">
              <button
                type="button"
                role="menuitem"
                onClick={signOut}
                className="w-full rounded-lg px-2.5 py-2 text-left text-xs font-medium text-muted hover:bg-inset hover:text-ink"
              >
                {t.signOut}
              </button>
            </div>
          </div>
        )}
      </div>
    </nav>
  );
}
