"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { browserAuth } from "@/lib/supabase/browser";

const AccountContext = createContext<string | null>(null);

export function AccountProvider({ accountId, children }: { accountId: string | null; children: ReactNode }) {
  return <AccountContext.Provider value={accountId}>{children}</AccountContext.Provider>;
}

export function useAccountId() {
  return useContext(AccountContext) ?? undefined;
}

export function AccountNav() {
  const id = useAccountId();
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = usePreferences();
  const t = accountCopy[locale];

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
          className={navLinkClass("/login")}
          href="/login"
          aria-current={pathname === "/login" ? "page" : undefined}
        >
          {t.login}
        </Link>
        <Link
          className="inline-flex min-h-8 items-center rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-inset"
          href="/signup"
          aria-current={pathname === "/signup" ? "page" : undefined}
        >
          {t.signup}
        </Link>
      </nav>
    );
  }

  async function signOut() {
    await browserAuth()?.auth.signOut({ scope: "local" });
    router.replace("/");
    router.refresh();
  }

  return (
    <nav aria-label="Workspace navigation" className="no-print flex flex-wrap items-center gap-1">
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
      <button
        type="button"
        onClick={signOut}
        className="inline-flex min-h-8 items-center rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
      >
        {t.signOut}
      </button>
    </nav>
  );
}
