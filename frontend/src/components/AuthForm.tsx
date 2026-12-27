"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { browserAuth, setRememberMePreference } from "@/lib/supabase/browser";
import { authConfigured } from "@/lib/supabase/config";

export interface AuthFormProps {
  mode: "login" | "signup";
  onModeChange: (mode: "login" | "signup") => void;
  onBack?: () => void;
  invalidConfirmation?: boolean;
}

type FormError =
  | "failed"
  | "invalidEmail"
  | "shortPassword"
  | "passwordMismatch"
  | null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [posting, setPosting] = useState(false);
  const [formError, setFormError] = useState<FormError>(null);
  const [confirmedPrompt, setConfirmedPrompt] = useState(false);

  function switchMode(nextMode: "login" | "signup") {
    if (nextMode === mode || posting) return;
    setFormError(null);
    setConfirmedPrompt(false);
    setConfirmPassword("");
    onModeChange(nextMode);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (posting) return;

    const trimmedEmail = email.trim();
    if (!EMAIL_RE.test(trimmedEmail)) {
      setFormError("invalidEmail");
      return;
    }

    if (signup) {
      if (password.length < 6) {
        setFormError("shortPassword");
        return;
      }
      if (password !== confirmPassword) {
        setFormError("passwordMismatch");
        return;
      }
    } else if (!password) {
      setFormError("failed");
      return;
    }

    setRememberMePreference(rememberMe);
    const supabase = browserAuth();
    if (!supabase) return;

    const rawDisplayName = displayName.trim();
    const emailFallback = trimmedEmail.split("@")[0]?.trim() ?? "";
    const resolvedDisplayName = (rawDisplayName || emailFallback).slice(0, 80);

    setPosting(true);
    setFormError(null);
    setConfirmedPrompt(false);
    try {
      const { data, error } = signup
        ? await supabase.auth.signUp({
            email: trimmedEmail,
            password,
            options: {
              data: { display_name: resolvedDisplayName },
              emailRedirectTo: new URL("/auth/callback", window.location.origin).href,
            },
          })
        : await supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });
      if (error) {
        setFormError("failed");
      } else if (data.session) {
        router.replace("/dashboard");
        router.refresh();
      } else {
        setConfirmedPrompt(true);
      }
    } catch {
      setFormError("failed");
    } finally {
      setPosting(false);
    }
  }

  const errorMessage =
    formError === "invalidEmail"
      ? copy.invalidEmail
      : formError === "shortPassword"
        ? copy.signupPasswordTooShort
        : formError === "passwordMismatch"
          ? copy.passwordMismatch
          : formError === "failed"
            ? copy.authFailed
            : invalidConfirmation && !confirmedPrompt
              ? copy.confirmationFailed
              : null;

  const field =
    "mt-1 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2 text-sm text-ink transition focus:border-accent";

  return (
    <div>
      {/* Segmented mode switcher: Sign in | Create account */}
      <div
        role="tablist"
        aria-label={t.authSwitcherLabel}
        className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-paper-alt p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={!signup}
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
          role="tab"
          aria-selected={signup}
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
      {errorMessage && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
        >
          {errorMessage}
        </p>
      )}
      {confirmedPrompt && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-success-line/60 bg-success-soft px-3 py-2 text-xs font-medium text-success"
        >
          {copy.confirmEmail}
        </p>
      )}

      <form method="post" noValidate onSubmit={submit} className="mt-3 space-y-2.5 text-sm">
        {signup && (
          <label className="block font-medium text-muted">
            <span>
              {copy.name}{" "}
              <span className="font-normal text-subtle">({copy.optional})</span>
            </span>
            <input
              name="display_name"
              type="text"
              autoComplete="name"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={copy.displayNamePlaceholder}
              className={field}
            />
          </label>
        )}

        <label className="block font-medium text-muted">
          <span>{copy.email}</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (formError) setFormError(null);
            }}
            className={field}
          />
        </label>

        <div className="block font-medium text-muted">
          <label htmlFor="auth-password" className="block">
            {copy.password}
          </label>
          <div className="relative mt-1">
            <input
              id="auth-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={signup ? 6 : undefined}
              maxLength={128}
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (formError) setFormError(null);
              }}
              aria-describedby={signup ? "auth-password-hint" : undefined}
              className="w-full rounded-xl border border-line-strong bg-canvas py-2 pl-3 pr-10 text-sm text-ink transition focus:border-accent"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? copy.hidePassword : copy.showPassword}
              className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Eye aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          </div>
          {signup && (
            <span id="auth-password-hint" className="mt-0.5 block text-xs font-normal text-subtle">
              {copy.signupPasswordHint}
            </span>
          )}
        </div>

        {signup && (
          <div className="block font-medium text-muted">
            <label htmlFor="auth-confirm-password" className="block">
              {copy.confirmPasswordLabel}
            </label>
            <div className="relative mt-1">
              <input
                id="auth-confirm-password"
                name="confirm_password"
                type={showConfirmPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={6}
                maxLength={128}
                required
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (formError) setFormError(null);
                }}
                className="w-full rounded-xl border border-line-strong bg-canvas py-2 pl-3 pr-10 text-sm text-ink transition focus:border-accent"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? copy.hidePassword : copy.showPassword}
                className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
              >
                {showConfirmPassword ? (
                  <EyeOff aria-hidden="true" className="h-4 w-4" />
                ) : (
                  <Eye aria-hidden="true" className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-xs font-medium text-muted select-none">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 rounded border-line-strong accent-primary"
          />
          <span>{copy.rememberMe}</span>
        </label>

        <button
          type="submit"
          disabled={!authConfigured || posting}
          className="min-h-10 w-full rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover disabled:opacity-50"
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
