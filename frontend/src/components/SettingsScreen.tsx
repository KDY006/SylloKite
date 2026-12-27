"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, KeyRound, Lock, ShieldCheck, User } from "lucide-react";
import { getDisplayName, getInitial, useAccountProfile, useSetAccountProfile } from "./AccountNav";
import { AppShell } from "./AppShell";
import { WashiTape } from "./JournalDecor";
import { PreferenceControls, usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import {
  deleteAccount,
  getByokKey,
  setByokKey,
  updateCredentials,
  updateProfile,
} from "@/lib/api";
import { browserAuth } from "@/lib/supabase/browser";

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3.5 py-2 text-sm text-ink transition focus:border-accent disabled:cursor-not-allowed disabled:opacity-60";

export function SettingsScreen() {
  const router = useRouter();
  const profile = useAccountProfile();
  const setProfile = useSetAccountProfile();
  const { locale, t } = usePreferences();
  const copy = accountCopy[locale];

  const isManaged = Boolean(profile?.is_demo);
  const currentName = getDisplayName(profile);
  const initial = getInitial(currentName, locale);

  // Profile state (keyed draft falls back to loaded profile without effect setState)
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileStatus, setProfileStatus] = useState<"saved" | "error" | "required" | null>(null);
  const nameValue = nameDraft ?? profile?.display_name ?? "";

  // BYOK state (sessionStorage only)
  const [byokInput, setByokInput] = useState(() => getByokKey());
  const [byokSaved, setByokSaved] = useState(() => Boolean(getByokKey()));
  const [byokFlash, setByokFlash] = useState(false);

  // Credentials state
  const [newEmail, setNewEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState<"saved" | "error" | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<
    "saved" | "error" | "short" | "mismatch" | null
  >(null);

  // Danger zone state
  const [deleteText, setDeleteText] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameValue.trim();
    if (!cleaned) {
      setProfileStatus("required");
      return;
    }
    setProfileBusy(true);
    setProfileStatus(null);
    try {
      const updated = await updateProfile({ display_name: cleaned });
      setProfile({ ...updated, email: profile?.email || updated.email || "" });
      setNameDraft(updated.display_name);
      setProfileStatus("saved");
    } catch {
      setProfileStatus("error");
    } finally {
      setProfileBusy(false);
    }
  };

  const handleSaveByok = (e: React.FormEvent) => {
    e.preventDefault();
    setByokKey(byokInput);
    const active = Boolean(byokInput.trim());
    setByokSaved(active);
    setByokFlash(true);
    window.setTimeout(() => setByokFlash(false), 1600);
  };

  const handleClearByok = () => {
    setByokInput("");
    setByokKey("");
    setByokSaved(false);
  };

  const handleUpdateEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isManaged || !newEmail.trim()) return;
    setEmailBusy(true);
    setEmailStatus(null);
    try {
      await updateCredentials({ email: newEmail.trim() });
      setNewEmail("");
      setEmailStatus("saved");
    } catch {
      setEmailStatus("error");
    } finally {
      setEmailBusy(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isManaged) return;
    if (newPassword.length < 8) {
      setPasswordStatus("short");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus("mismatch");
      return;
    }
    setPasswordBusy(true);
    setPasswordStatus(null);
    try {
      await updateCredentials({ password: newPassword });
      setNewPassword("");
      setConfirmPassword("");
      setPasswordStatus("saved");
    } catch {
      setPasswordStatus("error");
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isManaged || deleteText.trim() !== copy.deleteConfirmWord) return;
    setDeleteBusy(true);
    setDeleteError(false);
    try {
      await deleteAccount();
      await browserAuth()?.auth.signOut({ scope: "local" });
      router.replace("/");
      router.refresh();
    } catch {
      setDeleteError(true);
      setDeleteBusy(false);
    }
  };

  return (
    <AppShell mobileTitle={copy.settings}>
      <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8">
        <div className="mb-8">
          <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">
            {copy.settings}
          </h1>
          <p className="mt-1.5 text-sm text-muted">{copy.settingsSubtitle}</p>
        </div>

        <div className="paper-card relative space-y-8 p-6 sm:p-8">
          <WashiTape variant="pink" className="-top-2.5 left-10 -rotate-1" />

          {/* 1. Profile */}
          <section aria-labelledby="settings-profile-heading">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                <User aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="settings-profile-heading"
                  className="font-display text-xl tracking-wide text-ink"
                >
                  {copy.profileSection}
                </h2>
                <p className="mt-0.5 text-xs text-subtle">{copy.profileDescription}</p>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
              <div className="flex items-center gap-3.5">
                <span
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-hl-yellow-line bg-hl-yellow font-display text-xl font-bold text-hl-yellow-ink"
                >
                  {initial}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {currentName || copy.loading}
                  </p>
                  <p className="truncate text-xs text-subtle">
                    {copy.currentEmail}: {profile?.email || "—"}
                  </p>
                </div>
              </div>

              <div className="max-w-md">
                <label
                  htmlFor="settings-display-name"
                  className="block text-xs font-medium text-muted"
                >
                  {copy.name}
                </label>
                <input
                  id="settings-display-name"
                  type="text"
                  maxLength={80}
                  value={nameValue}
                  onChange={(e) => {
                    setNameDraft(e.target.value);
                    setProfileStatus(null);
                  }}
                  className={fieldClass}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={profileBusy || !profile}
                  className="min-h-9 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink shadow-[1px_2px_6px_rgba(43,43,43,0.12)] transition hover:bg-primary-hover disabled:opacity-50"
                >
                  {profileBusy ? copy.saving : copy.saveProfile}
                </button>
                {profileStatus === "saved" && (
                  <p role="status" className="text-xs font-medium text-success">
                    {copy.profileSaved}
                  </p>
                )}
                {(profileStatus === "error" || profileStatus === "required") && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {profileStatus === "required" ? copy.nameRequired : copy.profileError}
                  </p>
                )}
              </div>
            </form>
          </section>

          {/* 2. Preferences & BYOK API Key */}
          <section
            aria-labelledby="settings-prefs-heading"
            className="border-t border-dashed border-line pt-8"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-sky text-hl-sky-ink">
                <KeyRound aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="settings-prefs-heading"
                  className="font-display text-xl tracking-wide text-ink"
                >
                  {copy.preferencesSection}
                </h2>
                <p className="mt-0.5 text-xs text-subtle">{copy.preferencesDescription}</p>
              </div>
            </div>

            <div className="mt-5 space-y-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted">
                  {t.language} &amp; {t.appearance}
                </p>
                <PreferenceControls />
              </div>

              <form onSubmit={handleSaveByok} className="max-w-md space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="settings-byok" className="text-xs font-medium text-muted">
                    {t.apiKeyLabel}
                  </label>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      byokSaved
                        ? "border border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                        : "bg-inset text-subtle"
                    }`}
                  >
                    {byokSaved ? copy.byokActive : copy.byokEmpty}
                  </span>
                </div>
                <input
                  id="settings-byok"
                  type="password"
                  value={byokInput}
                  onChange={(e) => setByokInput(e.target.value)}
                  placeholder="AIza..."
                  className={fieldClass}
                />
                <div className="flex items-start gap-2 rounded-xl border border-hl-mint-line/70 bg-hl-mint/60 px-3 py-2 text-xs text-hl-mint-ink">
                  <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t.apiKeyStorage}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    className="min-h-9 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                  >
                    {byokFlash ? t.saved : t.saveKey}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearByok}
                    className="min-h-9 rounded-xl border border-line px-3 py-2 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                  >
                    {t.clearKey}
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* 3. Security */}
          <section
            aria-labelledby="settings-security-heading"
            className="border-t border-dashed border-line pt-8"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-mint text-hl-mint-ink">
                <Lock aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="settings-security-heading"
                  className="font-display text-xl tracking-wide text-ink"
                >
                  {copy.securitySection}
                </h2>
                <p className="mt-0.5 text-xs text-subtle">{copy.securityDescription}</p>
              </div>
            </div>

            {isManaged && (
              <p className="mt-4 rounded-xl border border-warning-line bg-warning-soft px-3.5 py-2.5 text-xs font-medium text-warning">
                {copy.managedAccountNotice}
              </p>
            )}

            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              <form onSubmit={handleUpdateEmail} className="space-y-3">
                <label className="block text-xs font-medium text-muted">
                  {copy.newEmail}
                  <input
                    type="email"
                    autoComplete="email"
                    disabled={isManaged || emailBusy}
                    value={newEmail}
                    onChange={(e) => {
                      setNewEmail(e.target.value);
                      setEmailStatus(null);
                    }}
                    className={fieldClass}
                  />
                </label>
                <button
                  type="submit"
                  disabled={isManaged || emailBusy || !newEmail.trim()}
                  className="min-h-9 rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:bg-inset disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {emailBusy ? copy.saving : copy.updateEmail}
                </button>
                {emailStatus === "saved" && (
                  <p role="status" className="text-xs font-medium text-success">
                    {copy.emailSaved}
                  </p>
                )}
                {emailStatus === "error" && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {copy.emailError}
                  </p>
                )}
              </form>

              <form onSubmit={handleUpdatePassword} className="space-y-3">
                <label className="block text-xs font-medium text-muted">
                  {copy.newPassword}
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    disabled={isManaged || passwordBusy}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setPasswordStatus(null);
                    }}
                    className={fieldClass}
                  />
                </label>
                <label className="block text-xs font-medium text-muted">
                  {copy.confirmPassword}
                  <input
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    disabled={isManaged || passwordBusy}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setPasswordStatus(null);
                    }}
                    className={fieldClass}
                  />
                </label>
                <button
                  type="submit"
                  disabled={isManaged || passwordBusy || !newPassword || !confirmPassword}
                  className="min-h-9 rounded-xl border border-line-strong bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:bg-inset disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {passwordBusy ? copy.saving : copy.updatePassword}
                </button>
                {passwordStatus === "saved" && (
                  <p role="status" className="text-xs font-medium text-success">
                    {copy.passwordSaved}
                  </p>
                )}
                {passwordStatus === "short" && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {copy.passwordTooShort}
                  </p>
                )}
                {passwordStatus === "mismatch" && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {copy.passwordMismatch}
                  </p>
                )}
                {passwordStatus === "error" && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {copy.passwordError}
                  </p>
                )}
              </form>
            </div>
          </section>

          {/* 4. Danger Zone */}
          <section
            aria-labelledby="settings-danger-heading"
            className="border-t border-dashed border-line pt-8"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-pink text-hl-pink-ink">
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="settings-danger-heading"
                  className="font-display text-xl tracking-wide text-danger"
                >
                  {copy.dangerSection}
                </h2>
                <p className="mt-0.5 text-xs text-muted">{copy.dangerDescription}</p>
              </div>
            </div>

            {isManaged && (
              <p className="mt-4 rounded-xl border border-warning-line bg-warning-soft px-3.5 py-2.5 text-xs font-medium text-warning">
                {copy.managedAccountNotice}
              </p>
            )}

            <form onSubmit={handleDeleteAccount} className="mt-4 max-w-md space-y-3">
              <label className="block text-xs font-medium text-muted">
                {copy.deleteConfirmLabel}
                <input
                  type="text"
                  autoComplete="off"
                  disabled={isManaged || deleteBusy}
                  value={deleteText}
                  onChange={(e) => {
                    setDeleteText(e.target.value);
                    setDeleteError(false);
                  }}
                  placeholder={copy.deleteConfirmWord}
                  className={fieldClass}
                />
              </label>

              <button
                type="submit"
                disabled={isManaged || deleteBusy || deleteText.trim() !== copy.deleteConfirmWord}
                className="min-h-9 rounded-xl bg-danger-soft px-4 py-2 text-xs font-semibold text-danger ring-1 ring-danger-line transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleteBusy ? copy.deleting : copy.deleteAccountButton}
              </button>

              {deleteError && (
                <p role="alert" className="text-xs font-medium text-danger">
                  {copy.deleteAccountError}
                </p>
              )}
            </form>
          </section>
        </div>
      </main>
    </AppShell>
  );
}
