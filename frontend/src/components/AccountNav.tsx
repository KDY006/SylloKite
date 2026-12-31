"use client";

import { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { LoaderCircle } from "lucide-react";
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
    [accountId],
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
