"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Music,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Timer,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  getDisplayName,
  getInitial,
  useAccountProfile,
  useSetAccountProfile,
} from "./AccountNav";
import { AppShell } from "./AppShell";
import { WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import {
  ALARM_SOUND_IDS,
  DAILY_GOAL_PRESETS,
  useStudyTools,
} from "./StudyToolsProvider";
import { TopPreferencesBar } from "./TopPreferencesBar";
import { accountCopy } from "@/lib/account-copy";
import {
  deleteAccount,
  fetchAiQuota,
  getByokKey,
  setByokKey,
  updateCredentials,
  updateProfile,
} from "@/lib/api";
import { formatAiModelName } from "@/lib/messages";
import { browserAuth, clearSessionOnlyMarkers } from "@/lib/supabase/browser";
import type { AiQuotaStatus } from "@/lib/types";

type SettingsTab = "profile" | "preferences" | "security" | "account";

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3.5 py-2 text-sm text-ink transition focus:border-accent disabled:cursor-not-allowed disabled:opacity-60";

const passwordFieldClass =
  "w-full rounded-xl border border-line-strong bg-canvas py-2 pl-3.5 pr-10 text-sm text-ink transition focus:border-accent disabled:cursor-not-allowed disabled:opacity-60";

export function SettingsScreen() {
  const router = useRouter();
  const profile = useAccountProfile();
  const setProfile = useSetAccountProfile();
  const { locale, t } = usePreferences();
  const {
    dailyGoalMinutes,
    setDailyGoalMinutes,
    soundEnabled,
    setSoundEnabled,
    alarmSound,
    setAlarmSound,
    previewingSound,
    previewAlarm,
  } = useStudyTools();
  const copy = accountCopy[locale];

  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");

  const isManaged = Boolean(profile?.is_demo);
  const currentName = getDisplayName(profile);
  const initial = getInitial(currentName, locale);

  // Profile state (keyed draft falls back to loaded profile without effect setState)
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileStatus, setProfileStatus] = useState<
    "saved" | "error" | "required" | null
  >(null);
  const nameValue = nameDraft ?? profile?.display_name ?? "";

  // BYOK state (sessionStorage only)
  const [byokInput, setByokInput] = useState(() => getByokKey());
  const [byokSaved, setByokSaved] = useState(() => Boolean(getByokKey()));
  const [byokFlash, setByokFlash] = useState(false);
  const [showByok, setShowByok] = useState(false);

  // AI Quota card state
  const [quota, setQuota] = useState<AiQuotaStatus | null>(null);
  const [quotaError, setQuotaError] = useState(false);
  const [quotaLoaded, setQuotaLoaded] = useState(false);
  const [quotaRefreshing, setQuotaRefreshing] = useState(false);

  useEffect(() => {
    if (activeTab !== "preferences") return;
    let active = true;
    fetchAiQuota()
      .then((data) => {
        if (!active) return;
        setQuota(data);
        setQuotaError(false);
        setQuotaLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setQuotaError(true);
        setQuotaLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [activeTab]);

  const handleRefreshQuota = useCallback(async () => {
    if (quotaRefreshing) return;
    setQuotaRefreshing(true);
    try {
      const data = await fetchAiQuota();
      setQuota(data);
      setQuotaError(false);
      setQuotaLoaded(true);
    } catch {
      setQuotaError(true);
      setQuotaLoaded(true);
    } finally {
      setQuotaRefreshing(false);
    }
  }, [quotaRefreshing]);

  // Credentials state
  const [newEmail, setNewEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState<"saved" | "error" | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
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
    void handleRefreshQuota();
  };

  const handleClearByok = () => {
    setByokInput("");
    setByokKey("");
    setByokSaved(false);
    void handleRefreshQuota();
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
      clearSessionOnlyMarkers();
      await browserAuth()?.auth.signOut({ scope: "local" });
      router.replace("/");
      router.refresh();
    } catch {
      setDeleteError(true);
      setDeleteBusy(false);
    }
  };

  const tabs: Array<{
    id: SettingsTab;
    label: string;
    icon: typeof User;
    activeClass: string;
    hoverClass: string;
    tape: "yellow" | "sky" | "mint" | "pink";
  }> = [
    {
      id: "profile",
      label: copy.tabProfile,
      icon: User,
      activeClass: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
      hoverClass: "hover:bg-hl-yellow/45 hover:text-ink",
      tape: "yellow",
    },
    {
      id: "preferences",
      label: copy.tabPreferencesAi,
      icon: KeyRound,
      activeClass: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
      hoverClass: "hover:bg-hl-sky/45 hover:text-ink",
      tape: "sky",
    },
    {
      id: "security",
      label: copy.tabSecurity,
      icon: Lock,
      activeClass: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
      hoverClass: "hover:bg-hl-mint/45 hover:text-ink",
      tape: "mint",
    },
    {
      id: "account",
      label: copy.tabAccount,
      icon: AlertTriangle,
      activeClass: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
      hoverClass: "hover:bg-hl-pink/45 hover:text-ink",
      tape: "pink",
    },
  ];

  const currentTabMeta = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];

  return (
    <AppShell mobileTitle={copy.settings}>
      <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
        <div className="mb-6">
          <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">
            {copy.settings}
          </h1>
          <p className="mt-1.5 text-sm text-muted">{copy.settingsSubtitle}</p>
        </div>

        {/* 2-Column Layout on Desktop (240px Sticky Tab Nav + Spacious Content Card) */}
        <div className="grid grid-cols-1 gap-0 lg:grid-cols-[240px_1fr] lg:items-start lg:gap-6">
          {/* 4 Paper-Cut Index Tabs (horizontal scroll on < lg, vertical sticky nav on >= lg) */}
          <div
            role="tablist"
            aria-label={copy.settingsTabsNav}
            className="no-print -mb-px flex gap-1.5 overflow-x-auto px-1 pb-0 pt-1 lg:sticky lg:top-20 lg:mb-0 lg:flex-col lg:gap-2 lg:overflow-visible lg:px-0 lg:pt-0"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`settings-panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`index-tab-top inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-t-xl border border-b-0 px-3.5 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm lg:min-h-11 lg:w-full lg:justify-start lg:rounded-xl lg:border-b ${
                    active
                      ? `${tab.activeClass} relative z-10 shadow-[1px_-2px_6px_rgba(43,43,43,0.06)] lg:border-l-4 lg:shadow-[var(--sk-paper-shadow)]`
                      : `border-line bg-paper-alt/80 text-muted lg:border-transparent lg:bg-paper-alt/65 ${tab.hoverClass}`
                  }`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tab Paper Sheet */}
          <div
            id={`settings-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeTab}`}
            className="paper-card relative min-w-0 rounded-tl-none p-6 sm:p-8 lg:rounded-2xl"
          >
          <WashiTape
            variant={currentTabMeta.tape}
            className="-top-2.5 right-8 rotate-2"
          />

          {/* 1. Profile */}
          {activeTab === "profile" && (
            <section aria-labelledby="settings-profile-heading">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                  <User aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2
                    id="settings-profile-heading"
                    className="font-display text-2xl tracking-wide text-ink"
                  >
                    {copy.profileSection}
                  </h2>
                  <p className="mt-0.5 text-xs text-subtle">{copy.profileDescription}</p>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="mt-6 space-y-5">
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

                <div className="max-w-lg">
                  <label
                    htmlFor="settings-display-name"
                    className="block text-xs font-medium text-muted"
                  >
                    {copy.name}
                  </label>
                  <input
                    id="settings-display-name"
                    type="text"
                    autoComplete="name"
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
          )}

          {/* 2. Preferences & AI (BYOK) */}
          {activeTab === "preferences" && (
            <section aria-labelledby="settings-prefs-heading">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-sky text-hl-sky-ink">
                  <KeyRound aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2
                    id="settings-prefs-heading"
                    className="font-display text-2xl tracking-wide text-ink"
                  >
                    {copy.preferencesSection}
                  </h2>
                  <p className="mt-0.5 text-xs text-subtle">{copy.preferencesDescription}</p>
                </div>
              </div>

              <div className="mt-6 space-y-6">
                <div>
                  <p className="mb-2.5 text-xs font-medium text-muted">
                    {t.language} &amp; {t.appearance}
                  </p>
                  <TopPreferencesBar />
                </div>

                <div className="grid grid-cols-1 gap-6 border-t border-dashed border-line pt-6 xl:grid-cols-2 xl:items-start">
                  {/* Left Column: Study Timer + BYOK Form */}
                  <div className="min-w-0 space-y-6">
                    {/* Study Timer & Pomodoro Alerts */}
                    <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                      <Timer aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <h3 className="font-display text-xl tracking-wide text-ink">
                      {copy.studyTimerSettingsHeading}
                    </h3>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-muted">{copy.dailyGoalLabel}</p>
                    <p className="mt-0.5 text-xs text-subtle">{copy.dailyGoalHint}</p>
                    <div
                      role="radiogroup"
                      aria-label={copy.dailyGoalLabel}
                      className="mt-2.5 flex flex-wrap items-center gap-2"
                    >
                      {DAILY_GOAL_PRESETS.map((goal) => {
                        const active = dailyGoalMinutes === goal;
                        return (
                          <button
                            key={goal}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setDailyGoalMinutes(goal)}
                            className={`min-h-9 min-w-[3.25rem] rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition ${
                              active
                                ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                                : "border-line bg-canvas text-muted hover:border-line-strong hover:text-ink"
                            }`}
                          >
                            {copy.timerMinutesShort(goal)}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-3 rounded-2xl border border-line bg-paper-alt/70 p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink">{copy.pomodoroSoundLabel}</p>
                        <p className="mt-0.5 text-xs text-subtle">{copy.pomodoroSoundHint}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={soundEnabled}
                        aria-label={copy.pomodoroSoundLabel}
                        onClick={() => setSoundEnabled(!soundEnabled)}
                        className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                          soundEnabled
                            ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                            : "border-line-strong bg-surface text-muted hover:text-ink"
                        }`}
                      >
                        {soundEnabled ? (
                          <Volume2 aria-hidden="true" className="h-3.5 w-3.5" />
                        ) : (
                          <VolumeX aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                        <span>{soundEnabled ? copy.timerSoundOn : copy.timerSoundOff}</span>
                      </button>
                    </div>

                    <div className="border-t border-dashed border-line pt-3">
                      <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">
                        <Music aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{copy.alarmStyleLabel}</span>
                      </p>
                      <div
                        role="radiogroup"
                        aria-label={copy.alarmStyleLabel}
                        className="space-y-2"
                      >
                        {ALARM_SOUND_IDS.map((soundId) => {
                          const meta = copy.alarmSounds[soundId];
                          const selected = alarmSound === soundId;
                          const isPreviewing = previewingSound === soundId;

                          return (
                            <div
                              key={soundId}
                              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 transition ${
                                selected
                                  ? "border-hl-yellow-line bg-hl-yellow/30 shadow-2xs"
                                  : "border-line bg-surface hover:border-line-strong"
                              }`}
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() => setAlarmSound(soundId)}
                                className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                              >
                                <span
                                  aria-hidden="true"
                                  className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition ${
                                    selected
                                      ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                                      : "border-line-strong bg-canvas"
                                  }`}
                                >
                                  {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                </span>
                                <span className="min-w-0">
                                  <span className="block text-xs font-semibold text-ink">
                                    {meta.name}
                                  </span>
                                  <span className="mt-0.5 block text-[11px] leading-relaxed text-subtle">
                                    {meta.description}
                                  </span>
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => previewAlarm(soundId)}
                                aria-label={`${isPreviewing ? copy.alarmStop : copy.alarmPreview}: ${meta.name}`}
                                className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                  isPreviewing
                                    ? "border-hl-pink-line bg-hl-pink text-hl-pink-ink"
                                    : "border-line-strong bg-paper-alt text-ink hover:bg-hl-sky/50"
                                }`}
                              >
                                {isPreviewing ? (
                                  <Square aria-hidden="true" className="h-3 w-3 fill-current" />
                                ) : (
                                  <Play aria-hidden="true" className="h-3 w-3 fill-current" />
                                )}
                                <span>{isPreviewing ? copy.alarmStop : copy.alarmPreview}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                    <form
                      onSubmit={handleSaveByok}
                      className="max-w-lg space-y-3 border-t border-dashed border-line pt-6"
                    >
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
                      <div className="relative">
                        <input
                          id="settings-byok"
                          type={showByok ? "text" : "password"}
                          value={byokInput}
                          onChange={(e) => setByokInput(e.target.value)}
                          placeholder="AIza..."
                          className={passwordFieldClass}
                        />
                        <button
                          type="button"
                          onClick={() => setShowByok((prev) => !prev)}
                          aria-label={showByok ? copy.hidePassword : copy.showPassword}
                          className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                        >
                          {showByok ? (
                            <EyeOff aria-hidden="true" className="h-4 w-4" />
                          ) : (
                            <Eye aria-hidden="true" className="h-4 w-4" />
                          )}
                        </button>
                      </div>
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

                  {/* Right Column: AI Model Quota + Usage Transparency */}
                  <div className="min-w-0 space-y-6">
                    {/* AI Model & Daily Quota Card */}
                    <div className="rounded-2xl border border-line bg-paper-alt/75 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-sky text-hl-sky-ink">
                          <Cpu aria-hidden="true" className="h-3.5 w-3.5" />
                        </span>
                        <h3 className="font-display text-xl tracking-wide text-ink">
                          {copy.aiQuotaHeading}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {quota && (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                              quota.is_byok
                                ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                                : "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                            }`}
                          >
                            {quota.is_byok ? copy.aiQuotaByokBadge : copy.aiQuotaSharedPool}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={quotaRefreshing}
                          onClick={() => void handleRefreshQuota()}
                          title={copy.aiQuotaRefresh}
                          aria-label={copy.aiQuotaRefresh}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-inset hover:text-ink disabled:opacity-50"
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 ${quotaRefreshing ? "motion-safe:animate-spin" : ""}`}
                          />
                        </button>
                      </div>
                    </div>

                    {!quotaLoaded ? (
                      <p role="status" className="mt-3 text-xs text-subtle">
                        {copy.aiQuotaLoading}
                      </p>
                    ) : quotaError || !quota ? (
                      <p className="mt-3 text-xs text-muted">{copy.aiQuotaUnavailable}</p>
                    ) : (
                      (() => {
                        const rpdRatio =
                          quota.rpd_limit > 0 ? quota.rpd_used / quota.rpd_limit : 0;
                        const rpdPct = Math.min(100, Math.max(0, Math.round(rpdRatio * 100)));
                        const rpdBarColor =
                          rpdRatio > 0.9
                            ? "bg-danger"
                            : rpdRatio >= 0.7
                              ? "bg-warning"
                              : "bg-success";
                        const rpmRatio =
                          quota.rpm_limit > 0 ? quota.rpm_used / quota.rpm_limit : 0;
                        const rpmPct = Math.min(100, Math.max(0, Math.round(rpmRatio * 100)));

                        return (
                          <div className="mt-3.5 space-y-3">
                            <div className="grid gap-2.5 sm:grid-cols-2">
                              <div className="rounded-xl border border-line bg-surface px-3 py-2">
                                <p className="text-[11px] font-medium text-subtle">
                                  {copy.aiQuotaActiveModel}
                                </p>
                                <p className="mt-0.5 text-xs font-semibold text-ink">
                                  {formatAiModelName(quota.model)}
                                </p>
                                <p className="mt-0.5 truncate font-mono text-[10px] text-subtle">
                                  {quota.model}
                                </p>
                              </div>

                              <div className="rounded-xl border border-line bg-surface px-3 py-2">
                                <p className="text-[11px] font-medium text-subtle">
                                  {copy.aiQuotaFallbackModel}
                                </p>
                                <p className="mt-0.5 text-xs font-semibold text-ink">
                                  {formatAiModelName(quota.fallback_model)}
                                </p>
                                <p className="mt-0.5 truncate font-mono text-[10px] text-subtle">
                                  {quota.fallback_model}
                                </p>
                              </div>
                            </div>

                            {quota.is_byok ? (
                              <p className="rounded-xl border border-hl-mint-line bg-hl-mint/60 px-3 py-2 text-xs font-medium text-hl-mint-ink">
                                {copy.aiQuotaByokActive}
                              </p>
                            ) : (
                              <div className="space-y-2.5 rounded-xl border border-line bg-surface p-3">
                                <div>
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-muted">
                                      {copy.aiQuotaRpdLabel}
                                    </span>
                                    <span
                                      className={`font-mono font-semibold tabular-nums ${
                                        rpdRatio > 0.9
                                          ? "text-danger"
                                          : rpdRatio >= 0.7
                                            ? "text-warning"
                                            : "text-ink"
                                      }`}
                                    >
                                      {quota.rpd_used} / {quota.rpd_limit}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-inset">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${rpdBarColor}`}
                                      style={{ width: `${rpdPct}%` }}
                                    />
                                  </div>
                                </div>

                                <div>
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-muted">
                                      {copy.aiQuotaRpmLabel}
                                    </span>
                                    <span className="font-mono font-semibold tabular-nums text-ink">
                                      {quota.rpm_used} / {quota.rpm_limit}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-inset">
                                    <div
                                      className="h-full rounded-full bg-accent transition-all duration-300"
                                      style={{ width: `${rpmPct}%` }}
                                    />
                                  </div>
                                </div>
                              </div>
                            )}

                            <p className="text-[11px] leading-relaxed text-subtle">
                              {copy.aiQuotaNote}
                            </p>
                          </div>
                        );
                      })()
                    )}
                  </div>

                {/* Gemini API Usage Transparency Card */}
                <div className="rounded-2xl border border-line bg-paper-alt/75 p-4">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                      <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-xl leading-tight tracking-wide text-ink">
                        {copy.aiUsageTitle}
                      </h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-subtle">
                        {copy.aiUsageSubtitle}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3">
                    <div className="rounded-xl border border-line bg-surface p-3.5">
                      <p className="text-xs font-semibold text-ink">
                        {copy.aiUsageUsesHeading}
                      </p>
                      <ol className="mt-2.5 space-y-2">
                        {copy.aiUsageUsesItems.map((item, idx) => (
                          <li key={item.title} className="flex items-start gap-2.5 text-xs">
                            <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-hl-sky-line bg-hl-sky font-mono text-[10px] font-bold text-hl-sky-ink">
                              {idx + 1}
                            </span>
                            <span className="min-w-0 leading-relaxed text-muted">
                              <strong className="font-semibold text-ink">{item.title}: </strong>
                              {item.detail}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <div className="rounded-xl border border-hl-mint-line/80 bg-hl-mint/45 p-3.5">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-hl-mint-ink">
                        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                        <span>{copy.aiUsageFreeHeading}</span>
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-hl-mint-ink/90">
                        {copy.aiUsageFreeSummary}
                      </p>
                    </div>
                  </div>
                </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* 3. Security */}
          {activeTab === "security" && (
            <section aria-labelledby="settings-security-heading">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-mint text-hl-mint-ink">
                  <Lock aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2
                    id="settings-security-heading"
                    className="font-display text-2xl tracking-wide text-ink"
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

              <div className="mt-6 grid gap-6 xl:grid-cols-2">
                <form onSubmit={handleUpdateEmail} className="max-w-lg space-y-3">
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

                <form onSubmit={handleUpdatePassword} className="max-w-lg space-y-3">
                  <div className="block text-xs font-medium text-muted">
                    <label htmlFor="settings-new-password" className="block">
                      {copy.newPassword}
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="settings-new-password"
                        type={showNewPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={128}
                        disabled={isManaged || passwordBusy}
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          setPasswordStatus(null);
                        }}
                        className={passwordFieldClass}
                      />
                      <button
                        type="button"
                        disabled={isManaged || passwordBusy}
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        aria-label={showNewPassword ? copy.hidePassword : copy.showPassword}
                        className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink disabled:opacity-40"
                      >
                        {showNewPassword ? (
                          <EyeOff aria-hidden="true" className="h-4 w-4" />
                        ) : (
                          <Eye aria-hidden="true" className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="block text-xs font-medium text-muted">
                    <label htmlFor="settings-confirm-password" className="block">
                      {copy.confirmPassword}
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="settings-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={128}
                        disabled={isManaged || passwordBusy}
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setPasswordStatus(null);
                        }}
                        className={passwordFieldClass}
                      />
                      <button
                        type="button"
                        disabled={isManaged || passwordBusy}
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? copy.hidePassword : copy.showPassword}
                        className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink disabled:opacity-40"
                      >
                        {showConfirmPassword ? (
                          <EyeOff aria-hidden="true" className="h-4 w-4" />
                        ) : (
                          <Eye aria-hidden="true" className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>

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
          )}

          {/* 4. Account / Danger Zone */}
          {activeTab === "account" && (
            <section aria-labelledby="settings-danger-heading">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-hl-pink text-hl-pink-ink">
                  <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2
                    id="settings-danger-heading"
                    className="font-display text-2xl tracking-wide text-danger"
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

              <form onSubmit={handleDeleteAccount} className="mt-5 max-w-lg space-y-3">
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
                  disabled={
                    isManaged || deleteBusy || deleteText.trim() !== copy.deleteConfirmWord
                  }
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
          )}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
