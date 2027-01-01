"use client";

import Link from "next/link";
import { Suspense, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BookmarkCheck,
  CheckCircle2,
  FileText,
  FileUp,
  FolderOpen,
  HelpCircle,
  History,
  Languages,
  Library,
  ListChecks,
  MessageSquareQuote,
  Settings,
  TrendingUp,
  Users,
} from "lucide-react";
import { getDisplayName, useAccountId, useAccountProfile } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { AuthForm } from "@/components/AuthForm";
import { BrandLogo } from "@/components/BrandLogo";
import {
  HandArrow,
  HandCheckIcon,
  HandUnderline,
  PaperclipIcon,
  WashiTape,
} from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { TopPreferencesBar } from "@/components/TopPreferencesBar";
import { accountCopy } from "@/lib/account-copy";
import { getApiError, getErrorText, type ErrorMessage } from "@/lib/api";
import { uploadPdfIntoNewWorkspace } from "@/lib/workspace-helpers";

type AuthMode = "login" | "signup";
type PreviewTab = "qa" | "flashcards" | "quiz" | "progress";

const featureCardMeta = [
  {
    icon: FolderOpen,
    tape: "yellow" as const,
    badgeClass: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
  },
  {
    icon: MessageSquareQuote,
    tape: "sky" as const,
    badgeClass: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
  },
  {
    icon: ListChecks,
    tape: "mint" as const,
    badgeClass: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
  },
  {
    icon: TrendingUp,
    tape: "pink" as const,
    badgeClass: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
  },
] as const;

const heroBadgeMeta = [
  { icon: FileText, tone: "border-hl-yellow-line bg-hl-yellow/75 text-hl-yellow-ink" },
  { icon: BookmarkCheck, tone: "border-hl-sky-line bg-hl-sky/80 text-hl-sky-ink" },
  { icon: Languages, tone: "border-hl-mint-line bg-hl-mint/80 text-hl-mint-ink" },
] as const;

const previewQuizBars = [
  { label: "Q1", pct: 72 },
  { label: "Q2", pct: 84 },
  { label: "Q3", pct: 92 },
];

function HomeContent({
  searchKey,
  urlAuthMode,
  urlConfirmationFailed,
}: {
  searchKey: string;
  urlAuthMode: AuthMode;
  urlConfirmationFailed: boolean;
}) {
  const { locale, t } = usePreferences();
  const copy = accountCopy[locale];
  const { addNotification } = useStudyTools();
  const router = useRouter();
  const accountId = useAccountId();
  const profile = useAccountProfile();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [stepIdx, setStepIdx] = useState<number>(-1);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [previewTab, setPreviewTab] = useState<PreviewTab>("qa");
  const [highlightedPage, setHighlightedPage] = useState<1 | 2>(1);

  const [authOverride, setAuthOverride] = useState<{
    key: string;
    mode: AuthMode;
    dismissedConfirmation: boolean;
  } | null>(null);

  const activeOverride = authOverride?.key === searchKey ? authOverride : null;
  const authMode: AuthMode = activeOverride?.mode ?? urlAuthMode;
  const invalidConfirmation =
    urlConfirmationFailed && !activeOverride?.dismissedConfirmation;

  const activeSlide = t.previewPages[highlightedPage - 1];

  const handleModeChange = (mode: AuthMode) => {
    setAuthOverride({
      key: searchKey,
      mode,
      dismissedConfirmation: true,
    });
  };

  const handleFile = async (file: File) => {
    if (!accountId) return;
    setError("");
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("pdfOnly");
      addNotification({
        type: "warning",
        title: copy.notifInvalidPdfTitle,
        message: copy.notifInvalidPdfBody,
      });
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("fileTooLarge");
      return;
    }

    setUploading(true);
    setStepIdx(0);
    const t1 = window.setTimeout(() => setStepIdx(1), 350);
    const t2 = window.setTimeout(() => setStepIdx(2), 750);

    try {
      const result = await uploadPdfIntoNewWorkspace(file);
      setStepIdx(3);
      addNotification({
        type: "document",
        title: copy.notifDocUploadedTitle,
        message: copy.notifDocUploadedBody(result.workspaceTitle),
        href: result.href,
      });
      router.push(result.href);
    } catch (err) {
      setError(getApiError(err, "uploadFailed"));
      setStepIdx(-1);
    } finally {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setUploading(false);
    }
  };

  /* ------------------------------------------------------------------
   * Signed-in Home: AppShell + Personal Greeting + 4 Shortcut Cards
   * ------------------------------------------------------------------ */
  if (accountId) {
    const displayName = getDisplayName(profile);

    const shortcutLinks = [
      {
        href: "/dashboard",
        title: t.shortcutLibraryTitle,
        description: t.shortcutLibraryDesc,
        action: t.shortcutLibraryAction,
        icon: Library,
        tape: "sky" as const,
        badgeClass: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
      },
      {
        href: "/groups",
        title: t.shortcutGroupsTitle,
        description: t.shortcutGroupsDesc,
        action: t.shortcutGroupsAction,
        icon: Users,
        tape: "pink" as const,
        badgeClass: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
      },
      {
        href: "/history",
        title: t.shortcutProgressTitle,
        description: t.shortcutProgressDesc,
        action: t.shortcutProgressAction,
        icon: History,
        tape: "mint" as const,
        badgeClass: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
      },
      {
        href: "/settings",
        title: t.shortcutSettingsTitle,
        description: t.shortcutSettingsDesc,
        action: t.shortcutSettingsAction,
        icon: Settings,
        tape: "yellow" as const,
        badgeClass: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
      },
    ];

    return (
      <AppShell>
        <div className="flex min-h-[calc(100vh-52px)] flex-col">
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-16 pt-8 sm:px-6 lg:px-8 lg:pt-10">
            {/* Personal Study-Journal Greeting */}
            <header>
              <h1 className="font-display text-4xl leading-[1.1] tracking-normal text-ink sm:text-5xl">
                {displayName ? (
                  <>
                    {t.welcomeBackPrefix}{" "}
                    <span className="relative inline-block text-accent">
                      <span className="relative z-10">{displayName}</span>
                      <HandUnderline className="pointer-events-none absolute -bottom-1.5 left-0 h-2.5 w-full text-hl-yellow-line" />
                    </span>
                    !
                  </>
                ) : (
                  t.welcomeBackFallback
                )}
              </h1>
              <p className="mt-2.5 max-w-[64ch] text-sm leading-relaxed text-muted sm:text-base">
                {t.homeSignedInSubtitle}
              </p>
            </header>

            {/* Primary Shortcut Card: Upload New PDF (Inline Dropzone) */}
            <section
              aria-label={t.shortcutUploadTitle}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              className={`paper-card relative mt-7 p-6 transition sm:p-7 ${
                dragActive ? "border-accent bg-hl-sky/35" : ""
              }`}
            >
              <WashiTape variant="yellow" className="-top-2.5 left-8 -rotate-2" />
              <PaperclipIcon className="pointer-events-none absolute right-5 top-4 h-5 w-5 rotate-12 text-subtle/75" />

              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = "";
                }}
              />

              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-4 pr-6 sm:pr-0">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink">
                    <FileUp aria-hidden="true" className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-2xl leading-tight tracking-wide text-ink">
                      {t.shortcutUploadTitle}
                    </h2>
                    <p className="mt-1 max-w-[52ch] text-sm leading-relaxed text-muted">
                      {t.shortcutUploadDesc}
                    </p>
                    <p className="mt-1.5 text-xs text-subtle">{t.uploadLimits}</p>
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover disabled:opacity-50"
                  >
                    {uploading ? t.uploading : t.upload}
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {stepIdx >= 0 && (
                <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {t.uploadSteps.map((label, idx) => (
                    <div
                      key={label}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium ${
                        idx <= stepIdx
                          ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                          : "border-line bg-canvas text-subtle"
                      }`}
                    >
                      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </div>
                  ))}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                >
                  {getErrorText(error, t)}
                </div>
              )}
            </section>

            {/* Feature Shortcut Cards: Library, Study Groups, Study Progress, Account Settings */}
            <section
              aria-label={t.shortcutsHeading}
              className="mt-7 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4"
            >
              {shortcutLinks.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.href}
                    href={card.href}
                    className="paper-card group relative flex flex-col justify-between p-5 transition hover:-translate-y-0.5 hover:border-line-strong sm:p-6"
                  >
                    <WashiTape variant={card.tape} className="-top-2.5 right-7 rotate-2" />

                    <div>
                      <div
                        className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border ${card.badgeClass}`}
                      >
                        <Icon aria-hidden="true" className="h-5 w-5" />
                      </div>
                      <h2 className="mt-4 font-display text-2xl leading-tight tracking-wide text-ink">
                        {card.title}
                      </h2>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted">
                        {card.description}
                      </p>
                    </div>

                    <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                      <span>{card.action}</span>
                      <ArrowRight
                        aria-hidden="true"
                        className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                      />
                    </div>
                  </Link>
                );
              })}
            </section>
          </main>

          <footer className="border-t border-line bg-paper-alt/70">
            <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-subtle sm:px-6 lg:px-8">
              <span>{t.footerNote}</span>
            </div>
          </footer>
        </div>
      </AppShell>
    );
  }

  /* ------------------------------------------------------------------
   * Guest Home: No Sidebar, Simple Top Bar + Default Inline Auth + 4-Tab Preview
   * ------------------------------------------------------------------ */
  const previewTabs: Array<{ key: PreviewTab; label: string; activeTone: string }> = [
    { key: "qa", label: t.previewTabQa, activeTone: "bg-hl-sky text-hl-sky-ink border-hl-sky-line/80" },
    {
      key: "flashcards",
      label: t.previewTabFlashcard,
      activeTone: "bg-hl-yellow text-hl-yellow-ink border-hl-yellow-line/80",
    },
    {
      key: "quiz",
      label: t.previewTabQuiz,
      activeTone: "bg-hl-mint text-hl-mint-ink border-hl-mint-line/80",
    },
    {
      key: "progress",
      label: t.previewTabProgress,
      activeTone: "bg-hl-pink text-hl-pink-ink border-hl-pink-line/80",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col text-ink">
      <header className="no-print border-b border-line bg-surface/85 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5 text-ink">
            <BrandLogo size={32} />
            <span className="truncate font-display text-2xl leading-none tracking-wide">
              SylloKite
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/guide"
              aria-label={copy.userGuide}
              title={copy.userGuide}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition hover:border-hl-sky-line hover:bg-hl-sky/50 hover:text-hl-sky-ink"
            >
              <HelpCircle aria-hidden="true" className="h-4 w-4" />
            </Link>
            <TopPreferencesBar />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-16 pt-6 sm:px-8 lg:pt-8">
        {/* 1. Balanced 2-Column Hero (~55% Left Intro / ~45% Right Auth Card) */}
        <section className="grid items-center gap-8 lg:min-h-[calc(100vh-140px)] lg:max-h-[680px] lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
          {/* Left (~55%): Display Headline, Short Description, 3 Small Badges */}
          <div className="min-w-0">
            <h1 className="font-display text-4xl leading-[1.08] tracking-normal text-ink sm:text-5xl lg:text-[3.45rem]">
              {t.heroLead}{" "}
              <span className="relative inline-block text-accent">
                <span className="relative z-10">{t.heroAccent}</span>
                <HandUnderline className="pointer-events-none absolute -bottom-1.5 left-0 h-2.5 w-full text-hl-yellow-line" />
              </span>
            </h1>

            <p className="mt-5 max-w-[52ch] text-base leading-relaxed text-muted sm:text-[1.05rem]">
              {t.heroDescription}
            </p>

            <ul className="mt-6 flex flex-wrap gap-2.5">
              {t.heroBadges.map((label, idx) => {
                const meta = heroBadgeMeta[idx % heroBadgeMeta.length];
                const Icon = meta.icon;
                return (
                  <li
                    key={label}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${meta.tone}`}
                  >
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span>{label}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right (~45%): Compact Inline Auth Card */}
          <div className="mx-auto w-full max-w-md lg:mx-0 lg:max-w-none">
            <div className="paper-card relative p-5 sm:p-6">
              <WashiTape variant="mint" className="-top-2.5 left-8 -rotate-2" />
              <PaperclipIcon className="pointer-events-none absolute right-4 top-3 h-4 w-4 rotate-12 text-subtle/75" />

              <AuthForm
                mode={authMode}
                onModeChange={handleModeChange}
                invalidConfirmation={invalidConfirmation}
              />
            </div>
          </div>
        </section>

        {/* 2. Full-Width Punched Notebook Sheet Preview (max-w-5xl mx-auto) */}
        <section className="mx-auto mt-14 max-w-5xl lg:mt-10">
          <div className="mb-5 text-center">
            <h2 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">
              {t.previewSectionTitle}
            </h2>
            <p className="mx-auto mt-1.5 max-w-[60ch] text-sm leading-relaxed text-muted">
              {t.previewSectionSubtitle}
            </p>
          </div>

          {/* Protruding Pastel Index Tabs */}
          <div
            role="tablist"
            aria-label={t.previewLabel}
            className="no-print -mb-px flex gap-1.5 overflow-x-auto px-2 pt-1 sm:pl-14"
          >
            {previewTabs.map((tab) => {
              const active = previewTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPreviewTab(tab.key)}
                  className={`index-tab-top min-h-10 shrink-0 whitespace-nowrap rounded-t-xl border border-b-0 px-4 py-2 text-xs font-semibold sm:px-5 sm:text-sm ${
                    active
                      ? `${tab.activeTone} relative z-10 shadow-[1px_-2px_6px_rgba(43,43,43,0.06)]`
                      : "border-line bg-paper-alt/80 text-muted hover:bg-surface hover:text-ink"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Notebook Sheet with Punched Binder Holes */}
          <div className="notebook-sheet relative">
            <WashiTape variant="sky" className="-top-2.5 right-10 z-20 hidden rotate-2 sm:block" />

            {/* Mobile top perforated strip */}
            <div aria-hidden="true" className="notebook-top-perf h-7 rounded-t-[6px] sm:hidden" />

            <div className="flex overflow-hidden rounded-[5px_17px_17px_5px]">
              {/* Desktop left punched-hole binder margin */}
              <div aria-hidden="true" className="notebook-margin hidden w-12 shrink-0 sm:block" />

              <div className="min-w-0 flex-1">
                {/* Sheet header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper-alt/65 px-5 py-3">
                  <span className="font-display text-lg tracking-wide text-ink">
                    {t.previewDocTitle}
                  </span>
                  <span className="rounded-full border border-hl-pink-line bg-hl-pink px-3 py-0.5 text-xs font-semibold text-hl-pink-ink">
                    {t.previewLabel}
                  </span>
                </div>

                {/* Spacious 2-Column Interior */}
                <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
                  {/* Left half: Clean Source PDF page */}
                  <div className="bg-pdf p-6 text-[#2b2b2b] sm:p-7">
                    <div className="flex items-center justify-between border-b border-[#e5dec9] pb-2.5 font-mono text-xs text-[#595248]">
                      <span>{t.pageNumber(highlightedPage)}</span>
                      <span>CS229 · PDF</span>
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-[#2b2b2b]">
                      {highlightedPage}. {activeSlide.title}
                    </h3>
                    <p className="mt-3 text-sm leading-relaxed text-[#4b463e]">
                      {activeSlide.lead}{" "}
                      <mark className="hl-mark font-medium">{activeSlide.quote}</mark>{" "}
                      {activeSlide.tail}
                    </p>
                  </div>

                  {/* Right half: Spacious Interactive Study Panel */}
                  <div className="flex flex-col justify-between gap-5 bg-surface p-6 sm:p-7">
                    <div className="flex-1 text-sm">
                      {previewTab === "quiz" ? (
                        <div className="space-y-3">
                          <p className="font-semibold leading-snug text-ink">
                            {activeSlide.quizQuestion}
                          </p>
                          <ul className="space-y-2">
                            {activeSlide.quizOptions.map((option, idx) => {
                              const isCorrect = idx === activeSlide.quizCorrectIdx;
                              return (
                                <li
                                  key={option}
                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-snug sm:text-sm ${
                                    isCorrect
                                      ? "border-hl-mint-line bg-hl-mint font-semibold text-hl-mint-ink"
                                      : "border-line bg-paper-alt/50 text-muted"
                                  }`}
                                >
                                  <span>{option}</span>
                                  {isCorrect && (
                                    <HandCheckIcon className="h-4 w-4 shrink-0" />
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ) : previewTab === "progress" ? (
                        <div className="space-y-5">
                          <div>
                            <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                              <span className="font-semibold text-ink">
                                {t.previewProgressCardsLabel}
                              </span>
                              <span className="font-mono font-semibold tabular-nums text-hl-mint-ink">
                                80%
                              </span>
                            </div>
                            <div
                              aria-hidden="true"
                              className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-inset"
                            >
                              <span className="h-full w-4/5 bg-hl-mint-line" />
                              <span className="h-full w-1/5 bg-hl-yellow-line" />
                            </div>
                            <p className="mt-1.5 font-mono text-xs tabular-nums text-subtle">
                              {t.previewProgressMastered} · {t.previewProgressReview}
                            </p>
                          </div>

                          <div>
                            <p className="text-xs font-semibold text-ink sm:text-sm">
                              {t.previewProgressQuizLabel}
                            </p>
                            <div className="mt-2 flex items-end gap-4 pt-1">
                              {previewQuizBars.map((bar) => (
                                <div
                                  key={bar.label}
                                  className="flex flex-1 flex-col items-center gap-1.5"
                                >
                                  <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                                    {bar.pct}%
                                  </span>
                                  <div className="flex h-16 w-full items-end rounded-lg bg-paper-alt p-1 ring-1 ring-line">
                                    <svg
                                      aria-hidden="true"
                                      viewBox="0 0 24 40"
                                      preserveAspectRatio="none"
                                      className="h-full w-full"
                                    >
                                      <rect
                                        x="0"
                                        y={40 - Math.round((bar.pct / 100) * 40)}
                                        width="24"
                                        height={Math.round((bar.pct / 100) * 40)}
                                        rx="4"
                                        fill="var(--sk-hl-mint-line)"
                                      />
                                    </svg>
                                  </div>
                                  <span className="font-mono text-xs text-subtle">
                                    {bar.label}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      ) : previewTab === "flashcards" ? (
                        <div className="space-y-3">
                          <span className="inline-flex rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 font-mono text-xs font-semibold text-hl-yellow-ink">
                            {activeSlide.flashcard}
                          </span>
                          <p className="text-base font-semibold leading-snug text-ink">
                            {activeSlide.question}
                          </p>
                          <p className="rounded-xl border border-line bg-paper-alt/70 px-3.5 py-2.5 text-sm leading-relaxed text-muted">
                            {activeSlide.answer}
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <p className="text-base font-semibold leading-snug text-ink">
                            {activeSlide.question}
                          </p>
                          <p className="text-sm leading-relaxed text-muted">
                            {activeSlide.answer}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-4">
                      <HandArrow className="h-4 w-6 text-subtle" />
                      <button
                        type="button"
                        onClick={() => setHighlightedPage(1)}
                        className={`rounded-full border px-3 py-1 font-mono text-xs font-semibold transition ${
                          highlightedPage === 1
                            ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                            : "border-line bg-paper-alt text-muted hover:text-ink"
                        }`}
                      >
                        {t.pageCitation(1)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHighlightedPage(2)}
                        className={`rounded-full border px-3 py-1 font-mono text-xs font-semibold transition ${
                          highlightedPage === 2
                            ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                            : "border-line bg-paper-alt text-muted hover:text-ink"
                        }`}
                      >
                        {t.pageCitation(2)}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Synced 2x2 Paper-Cut Feature Cards */}
        <section className="mx-auto mt-16 max-w-5xl border-t border-dashed border-line-strong/70 pt-12">
          <h2 className="text-center font-display text-3xl tracking-wide text-ink sm:text-4xl">
            {t.workflowTitle}
          </h2>
          <div className="mt-8 grid gap-6 sm:grid-cols-2">
            {t.workflowItems.map((item, idx) => {
              const meta = featureCardMeta[idx % featureCardMeta.length];
              const Icon = meta.icon;
              return (
                <article key={item.title} className="paper-card relative p-6">
                  <WashiTape variant={meta.tape} className="-top-2.5 left-8 -rotate-1" />
                  <div className="flex items-start gap-4">
                    <span
                      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${meta.badgeClass}`}
                    >
                      <Icon aria-hidden="true" className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-2xl leading-tight tracking-wide text-ink">
                        {item.title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted">{item.detail}</p>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-paper-alt/70">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-subtle sm:px-8">
          <span>{t.footerNote}</span>
        </div>
      </footer>
    </div>
  );
}

function HomePageWithParams() {
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const authParam = searchParams.get("auth");
  const urlConfirmationFailed = searchParams.get("confirmation") === "failed";
  const urlAuthMode: AuthMode = authParam === "signup" ? "signup" : "login";

  return (
    <HomeContent
      searchKey={searchKey}
      urlAuthMode={urlAuthMode}
      urlConfirmationFailed={urlConfirmationFailed}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <HomeContent
          searchKey=""
          urlAuthMode="login"
          urlConfirmationFailed={false}
        />
      }
    >
      <HomePageWithParams />
    </Suspense>
  );
}
