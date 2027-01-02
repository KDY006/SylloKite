"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FileText, Layers, MessageSquare } from "lucide-react";
import { NavigationHint, useAccountId } from "./AccountNav";
import { AppShell } from "./AppShell";
import {
  StudyCoachPanel,
  StudyCoachTriggerButton,
  useStudyCoachState,
} from "./StudyCoachCard";
import { computeStudyRhythm, StudyProgressCharts } from "./StudyProgressCharts";
import { SubjectLibrary } from "./SubjectLibrary";
import { usePreferences } from "./Preferences";
import { useStudyTools } from "./StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import { fetchFolders, fetchHistory, fetchLibrary } from "@/lib/api";
import type { Folder, LibraryDocument, StudyHistory } from "@/lib/types";

type LedgerTab = "review" | "scores" | "packs" | "chats";

const ledgerCopy = {
  en: {
    ledgerAria: "Study activity ledger",
    tabReview: "Cards to review",
    tabScores: "Quiz results",
    tabPacks: "Study packs",
    tabChats: "Q&A sessions",
    noReviewCards: "All caught up — no flashcards waiting for review right now!",
  },
  vi: {
    ledgerAria: "Sổ ghi chép hoạt động học tập",
    tabReview: "Thẻ cần ôn",
    tabScores: "Kết quả kiểm tra",
    tabPacks: "Bộ ôn tập",
    tabChats: "Phiên hỏi đáp",
    noReviewCards: "Tuyệt vời — hiện không có thẻ ghi nhớ nào đang chờ ôn lại!",
  },
} as const;

export function LibraryScreen() {
  const { locale } = usePreferences();
  const copy = accountCopy[locale];

  return (
    <AppShell mobileTitle={copy.library}>
      <SubjectLibrary />
    </AppShell>
  );
}

function HistoryLoadedContent({
  userId,
  history,
  folders,
  documents,
}: {
  userId: string;
  history: StudyHistory;
  folders: Folder[];
  documents: LibraryDocument[];
}) {
  const { locale, t } = usePreferences();
  const { todayFocusMinutes, dailyGoalMinutes, focusHistory } = useStudyTools();
  const copy = accountCopy[locale];
  const ui = ledgerCopy[locale];

  const ledgerRef = useRef<HTMLElement | null>(null);
  const [activeTab, setActiveTab] = useState<LedgerTab>(() =>
    history.flashcards_to_review.length > 0 ? "review" : "scores",
  );

  const rhythm = useMemo(
    () => computeStudyRhythm(history, focusHistory, todayFocusMinutes, locale),
    [focusHistory, history, locale, todayFocusMinutes],
  );

  const docToFolderId = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of documents) {
      if (d.folder_id) map.set(d.id, d.folder_id);
    }
    return map;
  }, [documents]);

  const workspaceHrefForDoc = useCallback(
    (docId: string, params?: Record<string, string | number>) => {
      const folderId = docToFolderId.get(docId);
      const qs = new URLSearchParams();
      if (folderId) {
        qs.set("doc", docId);
        if (params) {
          for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
        }
        return `/workspace/folder/${folderId}?${qs.toString()}`;
      }
      if (params) {
        for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
      }
      const query = qs.toString();
      return query ? `/workspace/${docId}?${query}` : `/workspace/${docId}`;
    },
    [docToFolderId],
  );

  const handleJumpToReviewCards = useCallback(() => {
    setActiveTab("review");
    ledgerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const coach = useStudyCoachState({
    userId,
    history,
    focusMinutesToday: todayFocusMinutes,
    dailyGoalMinutes,
    streakDays: rhythm.streakDays,
    focusDays14d: rhythm.activeDays14d,
    totalFocusMinutes30d: rhythm.totalFocus30d,
  });

  const date = (time: string) => new Date(time).toLocaleString(locale);

  const tabs: Array<{
    id: LedgerTab;
    label: string;
    count: number;
    icon: typeof Layers;
    activeClass: string;
  }> = [
    {
      id: "review",
      label: ui.tabReview,
      count: history.flashcards_to_review.length,
      icon: Layers,
      activeClass: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
    },
    {
      id: "scores",
      label: ui.tabScores,
      count: history.quiz_attempts.length,
      icon: CheckCircle2,
      activeClass: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
    },
    {
      id: "packs",
      label: ui.tabPacks,
      count: history.study_packs.length,
      icon: FileText,
      activeClass: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
    },
    {
      id: "chats",
      label: ui.tabChats,
      count: history.chat_sessions.length,
      icon: MessageSquare,
      activeClass: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
    },
  ];

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">
          {copy.history}
        </h1>
        <StudyCoachTriggerButton
          hasSaved={Boolean(coach.cached)}
          expanded={coach.expanded}
          loading={coach.loading}
          onClick={coach.handleHeaderClick}
        />
      </div>

      {/* Expandable AI Study Coach Card (2-day cooldown + progress-change lock) */}
      <StudyCoachPanel
        cached={coach.cached}
        expanded={coach.expanded}
        loading={coach.loading}
        error={coach.error}
        cooldownRemainingMs={coach.cooldownRemainingMs}
        isCooldownDone={coach.isCooldownDone}
        hasProgressChanged={coach.hasProgressChanged}
        canGenerateFresh={coach.canGenerateFresh}
        folders={folders}
        documents={documents}
        history={history}
        onClose={() => coach.setExpanded(false)}
        onRefresh={() => void coach.requestAdvice()}
        onJumpToReviewCards={handleJumpToReviewCards}
      />

      {/* 4 KPI Strip + 3 SVG Charts + Workspace-first Continue Studying */}
      <StudyProgressCharts
        history={history}
        folders={folders}
        documents={documents}
        rhythm={rhythm}
        onJumpToReviewCards={handleJumpToReviewCards}
      />

      {/* Unified 4-Tab Paper Activity Ledger (replaces 4 fragmented boxes) */}
      <section ref={ledgerRef} aria-label={ui.ledgerAria} className="paper-card overflow-hidden">
        <div
          role="tablist"
          aria-label={ui.ledgerAria}
          className="flex items-center gap-1.5 overflow-x-auto border-b border-line bg-paper-alt/80 px-4 py-3 sm:px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? `${tab.activeClass} shadow-2xs`
                    : "border-transparent bg-surface/70 text-muted hover:border-line hover:bg-surface hover:text-ink"
                }`}
              >
                <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
                <span className="rounded-full bg-canvas/75 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-5">
          {activeTab === "review" && (
            <div>
              {history.flashcards_to_review.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted">{ui.noReviewCards}</p>
              ) : (
                <ul className="divide-y divide-dashed divide-line">
                  {history.flashcards_to_review.map((card) => (
                    <li
                      key={`${card.pack_id}:${card.card_index}`}
                      className="flex flex-col gap-1 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          className="text-sm font-semibold text-accent hover:underline"
                          href={
                            card.owned
                              ? workspaceHrefForDoc(card.document_id, {
                                  pack: card.pack_id,
                                  card: card.card_index,
                                  mode: "pack",
                                })
                              : `/pack/${card.pack_id}`
                          }
                        >
                          {card.question}
                          <NavigationHint label={copy.loading} />
                        </Link>
                        <p className="mt-0.5 truncate text-xs text-subtle">{card.pack_title}</p>
                      </div>
                      <span className="w-fit shrink-0 rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 text-[11px] font-semibold text-hl-yellow-ink">
                        {t.review}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === "scores" && (
            <div>
              {history.quiz_attempts.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted">{copy.emptyHistory}</p>
              ) : (
                <ul className="divide-y divide-dashed divide-line">
                  {history.quiz_attempts.map((attempt) => {
                    const pct =
                      attempt.total_questions > 0
                        ? Math.round((attempt.score / attempt.total_questions) * 100)
                        : 0;
                    const badgeTone =
                      pct >= 75
                        ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                        : pct >= 55
                          ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                          : "border-danger-line bg-danger-soft text-danger";
                    return (
                      <li
                        key={attempt.id}
                        className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">
                            {attempt.study_packs?.title || t.studyPack}
                          </p>
                          <p className="mt-0.5 font-mono text-xs tabular-nums text-subtle">
                            {date(attempt.completed_at)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${badgeTone}`}
                        >
                          {pct}% ({attempt.score}/{attempt.total_questions})
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {activeTab === "packs" && (
            <div>
              {history.study_packs.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted">{copy.emptyHistory}</p>
              ) : (
                <ul className="divide-y divide-dashed divide-line">
                  {history.study_packs.map((pack) => (
                    <li
                      key={pack.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1 text-sm"
                    >
                      <Link
                        className="min-w-0 truncate font-semibold text-accent hover:underline"
                        href={workspaceHrefForDoc(pack.document_id, {
                          pack: pack.id,
                          mode: "pack",
                        })}
                      >
                        {pack.title}
                        <NavigationHint label={copy.loading} />
                      </Link>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          pack.is_public
                            ? "border border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                            : "bg-inset text-muted"
                        }`}
                      >
                        {pack.is_public ? copy.public : copy.private}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {activeTab === "chats" && (
            <div>
              {history.chat_sessions.length === 0 ? (
                <p className="py-4 text-center text-sm text-muted">{copy.emptyHistory}</p>
              ) : (
                <ul className="divide-y divide-dashed divide-line">
                  {history.chat_sessions.map((session) => (
                    <li key={session.id} className="py-3 first:pt-1 last:pb-1 text-sm">
                      <Link
                        className="font-semibold text-accent hover:underline"
                        href={workspaceHrefForDoc(session.document_id, { mode: "chat" })}
                      >
                        {session.title}
                        <NavigationHint label={copy.loading} />
                      </Link>
                      <p className="mt-0.5 font-mono text-xs tabular-nums text-subtle">
                        {date(session.updated_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}

export function HistoryScreen() {
  const { locale } = usePreferences();
  const accountId = useAccountId();
  const copy = accountCopy[locale];

  const [history, setHistory] = useState<StudyHistory | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [documents, setDocuments] = useState<LibraryDocument[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchHistory(),
      fetchFolders().catch(() => [] as Folder[]),
      fetchLibrary().catch(() => [] as LibraryDocument[]),
    ])
      .then(([hist, flds, docs]) => {
        if (!active) return;
        setHistory(hist);
        setFolders(flds);
        setDocuments(docs);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell mobileTitle={copy.history}>
      <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
        {failed && (
          <>
            <h1 className="mb-6 font-display text-3xl tracking-wide text-ink sm:text-4xl">
              {copy.history}
            </h1>
            <p
              role="alert"
              className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger"
            >
              {copy.loadFailed}
            </p>
          </>
        )}

        {!history && !failed && (
          <div className="space-y-6" role="status" aria-label={copy.loading}>
            <div className="flex items-center justify-between">
              <div className="h-10 w-56 rounded-xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
              <div className="h-10 w-44 rounded-xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
            </div>
            <div className="h-24 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="h-60 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
              <div className="h-60 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
            </div>
            <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
          </div>
        )}

        {history && (
          <HistoryLoadedContent
            key={accountId || "guest"}
            userId={accountId || "guest"}
            history={history}
            folders={folders}
            documents={documents}
          />
        )}
      </main>
    </AppShell>
  );
}
