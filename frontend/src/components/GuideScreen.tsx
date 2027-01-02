"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  FolderOpen,
  HelpCircle,
  KeyRound,
  Layers,
  MessageSquareQuote,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  Timer,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useAccountId } from "./AccountNav";
import { AppShell } from "./AppShell";
import { BrandLogo } from "./BrandLogo";
import { HandUnderline, WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { TopPreferencesBar } from "./TopPreferencesBar";
import { accountCopy } from "@/lib/account-copy";
import {
  guideContent,
  type GuideActionLink,
  type GuideIconName,
  type GuideSectionId,
  type GuideTone,
} from "@/lib/guide-content";

const TONE_BADGE: Record<GuideTone, string> = {
  yellow: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
  sky: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
  mint: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
  pink: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
};

const TONE_NAV_ACTIVE: Record<GuideTone, string> = {
  yellow: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
  sky: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
  mint: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
  pink: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
};

const ICON_MAP: Record<GuideIconName, typeof Rocket> = {
  rocket: Rocket,
  compass: Compass,
  layers: Layers,
  sparkles: Sparkles,
  help: HelpCircle,
  folder: FolderOpen,
  book: BookOpen,
  message: MessageSquareQuote,
  users: Users,
  timer: Timer,
  chart: TrendingUp,
};

function matchesQuery(query: string, ...fields: Array<string | undefined>): boolean {
  if (!query) return true;
  return fields.some((f) => f && f.toLowerCase().includes(query));
}

export function GuideScreen() {
  const accountId = useAccountId();
  const { locale, t } = usePreferences();
  const copy = accountCopy[locale];
  const data = guideContent[locale];

  const [search, setSearch] = useState("");
  const [activeSection, setActiveSection] = useState<GuideSectionId>("quickstart");
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>(() => ({
    "pdf-limits": true,
  }));

  const normalizedQuery = search.trim().toLowerCase();

  // Filter content cleanly when user types a search keyword
  const filteredQuickStart = useMemo(
    () =>
      data.quickStartSteps.filter((step) =>
        matchesQuery(normalizedQuery, step.title, step.description, step.tip),
      ),
    [data.quickStartSteps, normalizedQuery],
  );

  const filteredWorkflows = useMemo(
    () =>
      data.workflows.filter((wf) =>
        matchesQuery(
          normalizedQuery,
          wf.badge,
          wf.title,
          wf.subtitle,
          ...wf.steps,
        ),
      ),
    [data.workflows, normalizedQuery],
  );

  const filteredFeatures = useMemo(
    () =>
      data.features.filter((feat) =>
        matchesQuery(
          normalizedQuery,
          feat.title,
          feat.summary,
          ...feat.bullets,
        ),
      ),
    [data.features, normalizedQuery],
  );

  const showAiSection = useMemo(() => {
    if (!normalizedQuery) return true;
    const ai = data.aiBreakdown;
    return (
      matchesQuery(
        normalizedQuery,
        ai.usesAiHeading,
        ai.freeHeading,
        ai.personalKeyHeading,
        ai.personalKeyIntro,
        ai.personalKeyPrivacyNote,
        ...ai.freeItems,
        ...ai.personalKeySteps,
      ) ||
      ai.usesAiItems.some((item) =>
        matchesQuery(normalizedQuery, item.title, item.detail),
      )
    );
  }, [data.aiBreakdown, normalizedQuery]);

  const filteredFaqs = useMemo(
    () =>
      data.faqs.filter((faq) =>
        matchesQuery(normalizedQuery, faq.question, faq.answer),
      ),
    [data.faqs, normalizedQuery],
  );

  const visibleSectionIds = useMemo(() => {
    const ids = new Set<GuideSectionId>();
    if (filteredQuickStart.length > 0) ids.add("quickstart");
    if (filteredWorkflows.length > 0) ids.add("workflows");
    if (filteredFeatures.length > 0) ids.add("features");
    if (showAiSection) ids.add("ai-quota");
    if (filteredFaqs.length > 0) ids.add("faq");
    return ids;
  }, [
    filteredFaqs.length,
    filteredFeatures.length,
    filteredQuickStart.length,
    filteredWorkflows.length,
    showAiSection,
  ]);

  const hasAnyResults = visibleSectionIds.size > 0;

  // Scroll-spy active section highlighter
  useEffect(() => {
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") {
      return;
    }
    const sectionEls = data.sections
      .map((s) => document.getElementById(`guide-${s.id}`))
      .filter((el): el is HTMLElement => el !== null);
    if (sectionEls.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          const rawId = visible[0].target.id.replace(/^guide-/, "") as GuideSectionId;
          setActiveSection(rawId);
        }
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: 0 },
    );

    for (const el of sectionEls) observer.observe(el);
    return () => observer.disconnect();
  }, [data.sections, visibleSectionIds]);

  const jumpToSection = (id: GuideSectionId) => {
    setActiveSection(id);
    const el = document.getElementById(`guide-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderActionButton = (action: GuideActionLink, compact = false) => {
    const href = action.requiresAuth && !accountId ? "/?auth=login" : action.href;
    const label = action.requiresAuth && !accountId ? data.signInCta : action.label;
    return (
      <Link
        href={href}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface font-semibold text-accent shadow-2xs transition hover:border-accent hover:bg-accent-soft ${
          compact ? "min-h-8 px-3 py-1 text-xs" : "min-h-9 px-4 py-1.5 text-xs"
        }`}
      >
        <span>{label}</span>
        <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      </Link>
    );
  };

  const sectionMeta = (id: GuideSectionId) =>
    data.sections.find((s) => s.id === id) ?? data.sections[0];

  const mainContent = (
    <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
      {/* Page Header */}
      <header className="mb-7">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-hl-sky-line bg-hl-sky px-3 py-0.5 text-xs font-semibold text-hl-sky-ink">
          <HelpCircle aria-hidden="true" className="h-3.5 w-3.5" />
          <span>{data.badgeLabel}</span>
        </span>

        <h1 className="mt-3 font-display text-4xl leading-tight tracking-wide text-ink sm:text-5xl">
          <span className="relative inline-block">
            <span className="relative z-10">{data.pageTitle}</span>
            <HandUnderline className="pointer-events-none absolute -bottom-1.5 left-0 h-2.5 w-full text-hl-yellow-line" />
          </span>
        </h1>

        <p className="mt-3 text-pretty text-sm leading-relaxed text-muted sm:text-[15px]">
          {data.pageSubtitle}
        </p>

        {!accountId && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-hl-yellow-line/80 bg-hl-yellow/30 px-4 py-3 text-xs text-ink">
            <p className="leading-relaxed">{data.guestBanner}</p>
            <Link
              href="/?auth=login"
              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
            >
              <span>{data.signInCta}</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
      </header>

      {/* 2-Column Layout synced with /settings (240px sticky nav + spacious content) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr] lg:items-start">
        {/* Left Column: Quick Search + Section Jump Navigation */}
        <aside className="space-y-3 lg:sticky lg:top-20">
          {/* Quick Search */}
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={data.searchPlaceholder}
              placeholder={data.searchPlaceholder}
              className={`w-full rounded-xl border border-line-strong bg-surface py-2 pl-9 text-xs text-ink shadow-2xs transition focus:border-accent ${
                search ? "pr-8" : "pr-3"
              }`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label={data.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-subtle hover:bg-inset hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Section Nav: Horizontal scrollable chips on < lg, vertical list on >= lg */}
          <nav aria-label={data.tocHeading}>
            <p className="mb-2 hidden px-1 text-[11px] font-semibold uppercase tracking-wider text-subtle lg:block">
              {data.tocHeading}
            </p>
            <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:overflow-visible lg:pb-0">
              {data.sections.map((section) => {
                const Icon = ICON_MAP[section.icon];
                const isActive = activeSection === section.id;
                const isAvailable = visibleSectionIds.has(section.id);
                return (
                  <button
                    key={section.id}
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => jumpToSection(section.id)}
                    className={`inline-flex min-h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-left text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 lg:w-full ${
                      isActive && isAvailable
                        ? `${TONE_NAV_ACTIVE[section.tone]} shadow-2xs lg:border-l-4`
                        : "border-line bg-paper-alt/75 text-muted hover:border-line-strong hover:bg-surface hover:text-ink lg:border-transparent"
                    }`}
                  >
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{section.navLabel}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </aside>

        {/* Right Column: Data-Driven Handbook Sections */}
        <div className="min-w-0 space-y-8">
          {!hasAnyResults && (
            <section className="sticky-note mx-auto max-w-lg p-7 text-center">
              <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
              <Search aria-hidden="true" className="mx-auto h-7 w-7 text-hl-yellow-ink" />
              <h2 className="mt-3 font-display text-2xl tracking-wide text-ink">
                {data.noSearchMatchTitle}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {data.noSearchMatchBody}
              </p>
              <button
                type="button"
                onClick={() => setSearch("")}
                className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{data.clearSearch}</span>
              </button>
            </section>
          )}

          {/* 1. Quick Start in 2 Minutes */}
          {filteredQuickStart.length > 0 && (
            <section
              id="guide-quickstart"
              className="paper-card relative scroll-mt-20 p-5 pt-6 sm:p-7"
            >
              <WashiTape variant="yellow" className="-top-2.5 left-8 -rotate-1" />

              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink">
                    <Rocket aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
                      {sectionMeta("quickstart").title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
                      {sectionMeta("quickstart").subtitle}
                    </p>
                  </div>
                </div>
                {renderActionButton(data.quickStartAction, true)}
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                {filteredQuickStart.map((item) => (
                  <article
                    key={item.step}
                    className="flex flex-col justify-between rounded-2xl border border-line bg-paper-alt/70 p-4 sm:p-5"
                  >
                    <div>
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums ${TONE_BADGE[item.tone]}`}
                        >
                          {data.stepPrefix(item.step)}
                        </span>
                        <h3 className="min-w-0 font-display text-xl leading-snug tracking-wide text-ink">
                          {item.title}
                        </h3>
                      </div>
                      <p className="mt-2.5 text-xs leading-relaxed text-muted sm:text-sm">
                        {item.description}
                      </p>
                    </div>
                    {item.tip && (
                      <p className="mt-3 rounded-xl border border-dashed border-line-strong/70 bg-surface/85 px-3 py-2 text-[11px] leading-relaxed text-subtle">
                        {item.tip}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* 2. 3 Recommended Study Workflows */}
          {filteredWorkflows.length > 0 && (
            <section id="guide-workflows" className="scroll-mt-20 space-y-4">
              <div className="flex items-start gap-3 px-1">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hl-sky-line bg-hl-sky text-hl-sky-ink">
                  <Compass aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
                    {sectionMeta("workflows").title}
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted sm:text-sm">
                    {sectionMeta("workflows").subtitle}
                  </p>
                </div>
              </div>

              <div className="space-y-5">
                {filteredWorkflows.map((wf) => (
                  <article
                    key={wf.id}
                    className="paper-card relative p-5 pt-6 sm:p-6"
                  >
                    <WashiTape variant={wf.tone} className="-top-2.5 right-8 rotate-1" />

                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${TONE_BADGE[wf.tone]}`}
                        >
                          {wf.badge}
                        </span>
                        <h3 className="mt-2 font-display text-2xl leading-snug tracking-wide text-ink">
                          {wf.title}
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
                          {wf.subtitle}
                        </p>
                      </div>
                      {wf.action && renderActionButton(wf.action, true)}
                    </div>

                    <ol className="mt-4 space-y-2.5 border-t border-dashed border-line pt-4">
                      {wf.steps.map((stepText, idx) => (
                        <li key={stepText} className="flex items-start gap-3 text-xs sm:text-sm">
                          <span
                            className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] font-bold tabular-nums ${TONE_BADGE[wf.tone]}`}
                          >
                            {idx + 1}
                          </span>
                          <span className="leading-relaxed text-ink/90">{stepText}</span>
                        </li>
                      ))}
                    </ol>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* 3. Detailed Feature Handbook */}
          {filteredFeatures.length > 0 && (
            <section id="guide-features" className="scroll-mt-20 space-y-4">
              <div className="flex items-start gap-3 px-1">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hl-mint-line bg-hl-mint text-hl-mint-ink">
                  <Layers aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
                    {sectionMeta("features").title}
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted sm:text-sm">
                    {sectionMeta("features").subtitle}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {filteredFeatures.map((feat, idx) => {
                  const Icon = ICON_MAP[feat.icon];
                  const spanFull =
                    filteredFeatures.length % 2 === 1 && idx === filteredFeatures.length - 1;
                  return (
                    <article
                      key={feat.id}
                      className={`paper-card relative flex flex-col justify-between p-5 pt-6 ${
                        spanFull ? "md:col-span-2" : ""
                      }`}
                    >
                      <WashiTape variant={feat.tone} className="-top-2 left-7 -rotate-1" />

                      <div>
                        <div className="flex items-start gap-3">
                          <span
                            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${TONE_BADGE[feat.tone]}`}
                          >
                            <Icon aria-hidden="true" className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <h3 className="font-display text-2xl leading-tight tracking-wide text-ink">
                              {feat.title}
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-muted">
                              {feat.summary}
                            </p>
                          </div>
                        </div>

                        <ul className="mt-4 space-y-2 border-t border-dashed border-line pt-3.5 text-xs leading-relaxed text-ink/90 sm:text-[13px]">
                          {feat.bullets.map((bullet) => (
                            <li key={bullet} className="flex items-start gap-2">
                              <span
                                aria-hidden="true"
                                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                              />
                              <span>{bullet}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {feat.action && (
                        <div className="mt-4 pt-2">{renderActionButton(feat.action, true)}</div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4. Free AI Limits & Personal Gemini API Key */}
          {showAiSection && (
            <section
              id="guide-ai-quota"
              className="paper-card relative scroll-mt-20 p-5 pt-6 sm:p-7"
            >
              <WashiTape variant="pink" className="-top-2.5 left-8 -rotate-1" />

              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hl-pink-line bg-hl-pink text-hl-pink-ink">
                    <Sparkles aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
                      {sectionMeta("ai-quota").title}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
                      {sectionMeta("ai-quota").subtitle}
                    </p>
                  </div>
                </div>
                {renderActionButton(data.aiBreakdown.action, true)}
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Uses AI Requests */}
                <div className="rounded-2xl border border-line bg-paper-alt/75 p-4 sm:p-5">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-hl-sky-ink">
                    <Sparkles aria-hidden="true" className="h-4 w-4" />
                    <span>{data.aiBreakdown.usesAiHeading}</span>
                  </h3>
                  <ol className="mt-3.5 space-y-2.5">
                    {data.aiBreakdown.usesAiItems.map((item, idx) => (
                      <li key={item.title} className="flex items-start gap-2.5 text-xs sm:text-[13px]">
                        <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-hl-sky-line bg-hl-sky font-mono text-[10px] font-bold text-hl-sky-ink">
                          {idx + 1}
                        </span>
                        <span className="leading-relaxed text-muted">
                          <strong className="font-semibold text-ink">{item.title}: </strong>
                          {item.detail}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>

                {/* 100% Free — Never Uses AI */}
                <div className="rounded-2xl border border-hl-mint-line/80 bg-hl-mint/35 p-4 sm:p-5">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-hl-mint-ink">
                    <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                    <span>{data.aiBreakdown.freeHeading}</span>
                  </h3>
                  <ul className="mt-3.5 space-y-2.5">
                    {data.aiBreakdown.freeItems.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-xs leading-relaxed text-ink/90 sm:text-[13px]"
                      >
                        <CheckCircle2
                          aria-hidden="true"
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hl-mint-ink"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Personal Gemini API Key Setup Guide */}
              <div className="mt-5 rounded-2xl border border-dashed border-hl-yellow-line bg-hl-yellow/25 p-4 sm:p-5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink">
                    <KeyRound aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                  <h3 className="font-display text-xl tracking-wide text-ink">
                    {data.aiBreakdown.personalKeyHeading}
                  </h3>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-muted sm:text-sm">
                  {data.aiBreakdown.personalKeyIntro}
                </p>

                <ol className="mt-3 space-y-2">
                  {data.aiBreakdown.personalKeySteps.map((step, idx) => (
                    <li
                      key={step}
                      className="flex items-start gap-2.5 text-xs leading-relaxed text-ink/90 sm:text-[13px]"
                    >
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-hl-yellow-line bg-surface font-mono text-[11px] font-bold text-hl-yellow-ink">
                        {idx + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>

                <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-hl-mint-line/80 bg-surface/90 px-3.5 py-2.5 text-xs text-hl-mint-ink">
                  <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="leading-relaxed">{data.aiBreakdown.personalKeyPrivacyNote}</span>
                </div>
              </div>
            </section>
          )}

          {/* 5. Frequently Asked Questions (Accordion) */}
          {filteredFaqs.length > 0 && (
            <section
              id="guide-faq"
              className="paper-card relative scroll-mt-20 p-5 pt-6 sm:p-7"
            >
              <WashiTape variant="yellow" className="-top-2.5 right-8 rotate-1" />

              <div className="flex items-start gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink">
                  <HelpCircle aria-hidden="true" className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
                    {sectionMeta("faq").title}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
                    {sectionMeta("faq").subtitle}
                  </p>
                </div>
              </div>

              <div className="mt-5 divide-y divide-dashed divide-line">
                {filteredFaqs.map((faq) => {
                  const isOpen = Boolean(openFaqIds[faq.id]) || Boolean(normalizedQuery);
                  return (
                    <div key={faq.id} className="py-2 first:pt-0 last:pb-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={`faq-panel-${faq.id}`}
                        onClick={() => toggleFaq(faq.id)}
                        className="flex w-full items-center justify-between gap-3 rounded-xl px-2 py-2.5 text-left transition hover:bg-paper-alt/70"
                      >
                        <span className="text-sm font-semibold text-ink sm:text-[15px]">
                          {faq.question}
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 ${
                            isOpen ? "rotate-180 text-accent" : ""
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div
                          id={`faq-panel-${faq.id}`}
                          className="px-2 pb-3 pt-1 text-xs leading-relaxed text-muted sm:text-sm"
                        >
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );

  if (accountId) {
    return <AppShell mobileTitle={copy.userGuide}>{mainContent}</AppShell>;
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="no-print sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur-xs">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link href="/" className="flex shrink-0 items-center gap-2 text-ink">
              <BrandLogo size={28} />
              <span className="font-display text-2xl leading-none tracking-wide">
                SylloKite
              </span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-line bg-paper-alt px-3 py-1 text-xs font-semibold text-muted transition hover:border-line-strong hover:text-ink"
            >
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{data.backHome}</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <TopPreferencesBar />
            <Link
              href="/?auth=login"
              className="hidden min-h-9 items-center rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover sm:inline-flex"
            >
              {copy.login}
            </Link>
          </div>
        </div>
      </header>

      <div className="flex-1">{mainContent}</div>

      <footer className="border-t border-line bg-paper-alt/70">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-subtle sm:px-6 lg:px-8">
          <span>{t.footerNote}</span>
        </div>
      </footer>
    </div>
  );
}
