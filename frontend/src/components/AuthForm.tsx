"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { browserAuth } from "@/lib/supabase/browser";
import { authConfigured } from "@/lib/supabase/config";

export interface AuthFormProps {
  mode: "login" | "signup";
  onModeChange: (mode: "login" | "signup") => void;
  onBack?: () => void;
  invalidConfirmation?: boolean;
}

export function AuthForm({
  mode,
  onModeChange,
  onBack,
  invalidConfirmation = false,
}: AuthFormProps) {
  const { locale, t } = usePreferences();
  const router = useRouter();
  const copy = accountCopy[locale];
  const signup = mode === "signup";
  const submitLabel = signup ? copy.signup : copy.login;
  const [posting, setPosting] = useState(false);
  const [status, setStatus] = useState<"failed" | "confirm" | null>(null);

  function switchMode(nextMode: "login" | "signup") {
    if (nextMode === mode || posting) return;
    setStatus(null);
    onModeChange(nextMode);
  }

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
      if (error) {
        setStatus("failed");
      } else if (data.session) {
        router.replace("/dashboard");
        router.refresh();
      } else {
        setStatus("confirm");
      }
    } catch {
      setStatus("failed");
    } finally {
      setPosting(false);
    }
  }

  const field =
    "mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink transition focus:border-accent";

  return (
    <div>
      {/* Segmented mode switcher: Sign in | Create account */}
      <div
        role="group"
        aria-label={t.authSwitcherLabel}
        className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-paper-alt p-1"
      >
        <button
          type="button"
          aria-pressed={!signup}
          disabled={posting}
          onClick={() => switchMode("login")}
          className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
            !signup
              ? "border border-hl-yellow-line/80 bg-hl-yellow text-hl-yellow-ink shadow-2xs"
              : "border border-transparent text-muted hover:text-ink"
          }`}
        >
          {copy.login}
        </button>
        <button
          type="button"
          aria-pressed={signup}
          disabled={posting}
          onClick={() => switchMode("signup")}
          className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
            signup
              ? "border border-hl-yellow-line/80 bg-hl-yellow text-hl-yellow-ink shadow-2xs"
              : "border border-transparent text-muted hover:text-ink"
          }`}
        >
          {copy.signup}
        </button>
      </div>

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

      <form method="post" onSubmit={submit} className="mt-4 space-y-3.5 text-sm">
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
            aria-describedby={signup ? "auth-password-hint" : undefined}
            className={field}
          />
          {signup && (
            <span id="auth-password-hint" className="mt-1 block text-xs font-normal text-subtle">
              {copy.passwordHint}
            </span>
          )}
        </label>

        <button
          type="submit"
          disabled={!authConfigured || posting}
          className="min-h-10 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover disabled:opacity-50"
        >
          {posting ? copy.loading : submitLabel}
        </button>
      </form>

      {onBack && (
        <div className="mt-4 border-t border-dashed border-line pt-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted transition hover:text-ink"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t.authBack}</span>
          </button>
        </div>
      )}
    </div>
  );
}
