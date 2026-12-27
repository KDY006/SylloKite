"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BrandLogo } from "./BrandLogo";
import { WashiTape } from "./JournalDecor";
import { PreferenceControls, usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { browserAuth } from "@/lib/supabase/browser";
import { authConfigured } from "@/lib/supabase/config";

export function AuthForm({
  signup,
  invalidConfirmation = false,
}: {
  signup?: boolean;
  invalidConfirmation?: boolean;
}) {
  const { locale, t } = usePreferences();
  const router = useRouter();
  const copy = accountCopy[locale];
  const heading = signup ? copy.signup : copy.login;
  const [posting, setPosting] = useState(false);
  const [status, setStatus] = useState<"failed" | "confirm" | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = browserAuth();
    if (!supabase || posting) return;
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") ?? "").trim();
    const password = String(values.get("password") ?? "");
    const rawDisplayName = String(values.get("display_name") ?? "").trim();
    const emailFallback = email.split("@")[0]?.trim() ?? "";
    const displayName = (rawDisplayName || emailFallback).slice(0, 80);

    setPosting(true);
    setStatus(null);
    try {
      const { data, error } = signup
        ? await supabase.auth.signUp({
            email,
            password,
            options: {
              data: { display_name: displayName },
              emailRedirectTo: new URL("/auth/callback", window.location.origin).href,
            },
          })
        : await supabase.auth.signInWithPassword({ email, password });
      if (error) setStatus("failed");
      else if (data.session) {
        router.replace("/dashboard");
        router.refresh();
      } else setStatus("confirm");
    } catch {
      setStatus("failed");
    } finally {
      setPosting(false);
    }
  }

  const field =
    "mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink transition focus:border-accent";

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-md items-center justify-between gap-3 px-6 pt-6">
        <Link href="/" className="flex items-center gap-2.5 text-ink">
          <BrandLogo size={30} />
          <span className="font-display text-2xl leading-none tracking-wide">SylloKite</span>
        </Link>
        <PreferenceControls />
      </header>

      <main className="mx-auto max-w-md px-6 pb-16 pt-10">
        <section className="paper-card relative p-6 sm:p-7">
          <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2 -rotate-1" />

          <h1 className="font-display text-3xl tracking-wide text-ink">{heading}</h1>
          <p className="mt-1.5 text-xs text-subtle">{copy.loginRequired}</p>

          {!authConfigured && (
            <p className="mt-4 rounded-xl border border-warning-line bg-warning-soft px-3 py-2 text-xs text-warning">
              {copy.authUnavailable}
            </p>
          )}
          {(status === "failed" || (invalidConfirmation && !status)) && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
            >
              {status === "failed" ? copy.authFailed : copy.confirmationFailed}
            </p>
          )}
          {status === "confirm" && (
            <p
              role="status"
              className="mt-4 rounded-xl border border-success-line/60 bg-success-soft px-3 py-2 text-xs font-medium text-success"
            >
              {copy.confirmEmail}
            </p>
          )}

          <form method="post" onSubmit={submit} className="mt-5 space-y-4 text-sm">
            {signup && (
              <label className="block font-medium text-muted">
                <span>
                  {copy.name}{" "}
                  <span className="font-normal text-subtle">({copy.optional})</span>
                </span>
                <input
                  name="display_name"
                  autoComplete="name"
                  maxLength={80}
                  placeholder={copy.displayNamePlaceholder}
                  className={field}
                />
              </label>
            )}
            <label className="block font-medium text-muted">
              <span>{copy.email}</span>
              <input name="email" type="email" autoComplete="email" required className={field} />
            </label>
            <label className="block font-medium text-muted">
              <span>{copy.password}</span>
              <input
                name="password"
                type="password"
                autoComplete={signup ? "new-password" : "current-password"}
                minLength={signup ? 8 : undefined}
                maxLength={128}
                required
                aria-describedby={signup ? "password-hint" : undefined}
                className={field}
              />
              {signup && (
                <span id="password-hint" className="mt-1 block text-xs font-normal text-subtle">
                  {copy.passwordHint}
                </span>
              )}
            </label>

            <button
              type="submit"
              disabled={!authConfigured || posting}
              className="min-h-10 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover disabled:opacity-50"
            >
              {posting ? copy.loading : heading}
            </button>
          </form>

          <div className="mt-5 flex items-center justify-between gap-2 border-t border-dashed border-line pt-4 text-xs font-medium">
            <Link href="/" className="text-muted hover:text-ink hover:underline">
              {t.backHome}
            </Link>
            <Link href={signup ? "/login" : "/signup"} className="text-accent hover:underline">
              {signup ? copy.login : copy.signup}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
