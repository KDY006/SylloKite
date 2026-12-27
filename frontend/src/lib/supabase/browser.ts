"use client";

import {
  createBrowserClient,
  parseCookieHeader,
  serializeCookieHeader,
} from "@supabase/ssr";
import { supabaseKey, supabaseUrl } from "./config";

const SESSION_ONLY_FLAG = "syllokite_session_only";
const TAB_SESSION_MARKER = "syllokite_session_alive";

function isSessionOnlyMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SESSION_ONLY_FLAG) === "1";
  } catch {
    return false;
  }
}

export function setRememberMePreference(remember: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (remember) {
      window.localStorage.removeItem(SESSION_ONLY_FLAG);
      window.sessionStorage.removeItem(TAB_SESSION_MARKER);
    } else {
      window.localStorage.setItem(SESSION_ONLY_FLAG, "1");
      window.sessionStorage.setItem(TAB_SESSION_MARKER, "1");
    }
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

export function clearSessionOnlyMarkers(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SESSION_ONLY_FLAG);
    window.sessionStorage.removeItem(TAB_SESSION_MARKER);
  } catch {
    // Ignore storage errors.
  }
}

export function shouldExpireUnrememberedSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.localStorage.getItem(SESSION_ONLY_FLAG) !== "1") return false;
    return window.sessionStorage.getItem(TAB_SESSION_MARKER) !== "1";
  } catch {
    return false;
  }
}

export function browserAuth() {
  if (!supabaseUrl || !supabaseKey) return null;
  return createBrowserClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        if (typeof document === "undefined") return [];
        return parseCookieHeader(document.cookie);
      },
      setAll(cookiesToSet) {
        if (typeof document === "undefined") return;
        const sessionOnly = isSessionOnlyMode();
        for (const { name, value, options } of cookiesToSet) {
          const isDeleting = !value || options?.maxAge === 0;
          const nextOptions =
            sessionOnly && !isDeleting
              ? {
                  ...options,
                  maxAge: undefined,
                  expires: undefined,
                }
              : (options ?? {});
          document.cookie = serializeCookieHeader(name, value, nextOptions);
        }
      },
    },
  });
}
