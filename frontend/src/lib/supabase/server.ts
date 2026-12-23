import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { LOCALE_COOKIE, resolveLocale, resolveTheme, THEME_COOKIE } from "@/lib/preferences";
import { supabaseKey, supabaseUrl } from "./config";

export async function serverAuth() {
  if (!supabaseUrl || !supabaseKey) return null;
  const jar = await cookies();
  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (changes) => {
        try {
          for (const { name, value, options } of changes) jar.set(name, value, options);
        } catch {
          // Server Components read cookies. Proxy refreshes sessions before they render.
        }
      },
    },
  });
}

export const getAccountId = cache(async () => {
  const supabase = await serverAuth();
  const result = await supabase?.auth.getClaims();
  const claims = result?.data?.claims;
  return claims?.role === "authenticated" && !claims.is_anonymous ? claims.sub : undefined;
});

export const getServerPreferences = cache(async () => {
  const jar = await cookies();
  const locale = jar.get(LOCALE_COOKIE)?.value;
  const theme = jar.get(THEME_COOKIE)?.value;
  const accountId = await getAccountId();
  if (!accountId || (locale && theme)) {
    return { locale: resolveLocale(locale), theme: resolveTheme(theme) };
  }
  const supabase = await serverAuth();
  const profile = await supabase?.from("profiles").select("preferred_locale, preferred_theme").eq("id", accountId).maybeSingle();
  return {
    locale: resolveLocale(locale || profile?.data?.preferred_locale),
    theme: resolveTheme(theme || profile?.data?.preferred_theme),
  };
});
