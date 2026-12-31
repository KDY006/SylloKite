"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Clock, Layers, TrendingUp } from "lucide-react";
import { NavigationHint } from "./AccountNav";
import { HandCheckIcon, PaperclipIcon, WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import type { StudyHistory } from "@/lib/types";

const chartsCopy = {
  en: {
    analyticsLabel: "Study progress charts",
    quizChartTitle: "Quiz score trend",
    quizAvg: "Avg",
    quizBest: "Best",
    quizAttempts: (n: number) => `${n} ${n === 1 ? "attempt" : "attempts"}`,
    quizEmptyTitle: "No quiz scores recorded yet",
    quizEmptyHint: "Complete a quiz inside any Study Pack to see your progress curve here.",
    quizChartAria: "Line chart of quiz percentage scores over time",
    selectedAttempt: "Selected attempt",
    cardsChartTitle: "Flashcard mastery",
    masteredLabel: "Mastered",
    reviewLabel: "Needs review",
    totalReviewed: (n: number) => `${n} ${n === 1 ? "card" : "cards"} tracked`,
    cardsEmptyTitle: "No flashcards reviewed yet",
    cardsEmptyHint: "Mark cards as Mastered or Review in your Study Pack to track retention.",
    cardsChartAria: "Donut chart of mastered versus review flashcards",
    continueTitle: "Continue studying",
    continueSubtitle: "Pick up right where you left off",
    continueCta: "Continue",
    continueEmptyTitle: "Nothing in progress yet",
    continueEmptyHint: "Open a PDF from your Library to start chatting, making flashcards, or quizzing.",
    openLibrary: "Open Library",
    cardsPending: (n: number) => `${n} ${n === 1 ? "card" : "cards"} to review`,
    recentChat: "Recent Q&A",
    packReady: (n: number) => `${n} study ${n === 1 ? "pack" : "packs"}`,
    untitledDoc: "Study workspace",
  },
  vi: {
    analyticsLabel: "Biểu đồ tiến độ học tập",
    quizChartTitle: "Xu hướng điểm trắc nghiệm",
    quizAvg: "TB",
    quizBest: "Cao nhất",
    quizAttempts: (n: number) => `${n} lượt làm bài`,
    quizEmptyTitle: "Chưa có kết quả trắc nghiệm",
    quizEmptyHint: "Hoàn thành bài trắc nghiệm trong Bộ ôn tập để xem biểu đồ tiến bộ tại đây.",
    quizChartAria: "Biểu đồ đường thể hiện phần trăm điểm trắc nghiệm theo thời gian",
    selectedAttempt: "Lượt đã chọn",
    cardsChartTitle: "Tiến độ thẻ ghi nhớ",
    masteredLabel: "Đã nắm vững",
    reviewLabel: "Cần ôn lại",
    totalReviewed: (n: number) => `${n} thẻ đã học`,
    cardsEmptyTitle: "Chưa có thẻ ghi nhớ nào được ôn",
    cardsEmptyHint: "Đánh dấu Đã nắm hoặc Cần ôn trong Bộ ôn tập để theo dõi độ ghi nhớ.",
    cardsChartAria: "Biểu đồ tròn tỉ lệ thẻ đã nắm so với thẻ cần ôn",
    continueTitle: "Đang học dở",
    continueSubtitle: "Tiếp tục ngay tại tài liệu bạn vừa xem gần đây",
    continueCta: "Học tiếp",
    continueEmptyTitle: "Chưa có tài liệu nào đang học",
    continueEmptyHint: "Mở một tệp PDF trong Thư viện để bắt đầu hỏi đáp, học thẻ ghi nhớ hoặc làm quiz.",
    openLibrary: "Mở Thư viện",
    cardsPending: (n: number) => `${n} thẻ cần ôn`,
    recentChat: "Vừa hỏi đáp",
    packReady: (n: number) => `${n} bộ ôn tập`,
    untitledDoc: "Không gian học tập",
  },
} as const;

interface ContinueItem {
  document_id: string;
  title: string;
  lastActivityTs: number;
  lastActivityLabel: string | null;
  reviewCount: number;
  packCount: number;
  hasChat: boolean;
}

export function StudyProgressCharts({ history }: { history: StudyHistory }) {
  const { locale, t } = usePreferences();
  const copy = accountCopy[locale];
  const ui = chartsCopy[locale];

  // 1. Quiz Score Chart Data (chronological, up to last 12 valid attempts)
  const quizPoints = useMemo(() => {
    const valid = history.quiz_attempts
      .filter((a) => a.total_questions > 0)
      .map((a) => ({
        id: a.id,
        title: a.study_packs?.title || t.studyPack,
        score: a.score,
        total: a.total_questions,
        pct: Math.round((a.score / a.total_questions) * 100),
        ts: new Date(a.completed_at).getTime(),
        completedAt: a.completed_at,
      }))
      .sort((a, b) => a.ts - b.ts);
    return valid.slice(-12);
  }, [history.quiz_attempts, t.studyPack]);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const activePoint =
    quizPoints.length > 0
      ? quizPoints[hoveredIdx !== null && hoveredIdx < quizPoints.length ? hoveredIdx : quizPoints.length - 1]
      : null;

  const avgQuizPct = useMemo(() => {
    if (quizPoints.length === 0) return 0;
    return Math.round(quizPoints.reduce((sum, p) => sum + p.pct, 0) / quizPoints.length);
  }, [quizPoints]);

  const bestQuizPct = useMemo(() => {
    if (quizPoints.length === 0) return 0;
    return Math.max(...quizPoints.map((p) => p.pct));
  }, [quizPoints]);

  // SVG chart geometry
  const chartW = 420;
  const chartH = 176;
  const padL = 38;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const coords = useMemo(() => {
    return quizPoints.map((p, idx) => {
      const x =
        quizPoints.length === 1
          ? padL + plotW / 2
          : padL + (idx / (quizPoints.length - 1)) * plotW;
      const y = padT + (1 - p.pct / 100) * plotH;
      return { ...p, x, y };
    });
  }, [quizPoints, plotW, plotH]);

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPath =
    coords.length >= 2
      ? `M ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ") +
        ` L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

  // 2. Flashcard Progress Data
  const mastered = history.flashcard_summary.mastered;
  const review = history.flashcard_summary.review;
  const totalCards = mastered + review;
  const masteredPct = totalCards > 0 ? Math.round((mastered / totalCards) * 100) : 0;
  const reviewPct = totalCards > 0 ? 100 - masteredPct : 0;

  const donutRadius = 48;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const masteredArc = totalCards > 0 ? (mastered / totalCards) * donutCircumference : 0;
  const reviewArc = totalCards > 0 ? (review / totalCards) * donutCircumference : 0;

  // 3. "Continue studying" deduplicated top 4 active documents
  const continueItems = useMemo<ContinueItem[]>(() => {
    const byDoc = new Map<string, ContinueItem>();

    const ensure = (docId: string, fallbackTitle: string): ContinueItem => {
      const existing = byDoc.get(docId);
      if (existing) return existing;
      const fresh: ContinueItem = {
        document_id: docId,
        title: fallbackTitle || ui.untitledDoc,
        lastActivityTs: 0,
        lastActivityLabel: null,
        reviewCount: 0,
        packCount: 0,
        hasChat: false,
      };
      byDoc.set(docId, fresh);
      return fresh;
    };

    for (const session of history.chat_sessions) {
      if (!session.document_id) continue;
      const item = ensure(session.document_id, session.title);
      item.hasChat = true;
      const ts = new Date(session.updated_at).getTime();
      if (ts >= item.lastActivityTs) {
        item.lastActivityTs = ts;
        item.lastActivityLabel = session.updated_at;
        if (session.title) item.title = session.title;
      }
    }

    for (const pack of history.study_packs) {
      if (!pack.document_id) continue;
      const item = ensure(pack.document_id, pack.title);
      item.packCount += 1;
      const ts = new Date(pack.created_at).getTime();
      if (ts > item.lastActivityTs) {
        item.lastActivityTs = ts;
        item.lastActivityLabel = pack.created_at;
        if (pack.title) item.title = pack.title;
      }
    }

    for (const card of history.flashcards_to_review) {
      if (!card.document_id || !card.owned) continue;
      const item = ensure(card.document_id, card.pack_title);
      item.reviewCount += 1;
      if (item.title === ui.untitledDoc && card.pack_title) {
        item.title = card.pack_title;
      }
    }

    return Array.from(byDoc.values())
      .sort((a, b) => {
        if (b.lastActivityTs !== a.lastActivityTs) return b.lastActivityTs - a.lastActivityTs;
        return b.reviewCount - a.reviewCount;
      })
      .slice(0, 4);
  }, [history.chat_sessions, history.study_packs, history.flashcards_to_review, ui.untitledDoc]);

  const shortDate = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { month: "short", day: "numeric" });

  return (
    <section aria-label={ui.analyticsLabel} className="mb-6 space-y-5">
      {/* Row 1: Quiz Score Trend + Flashcard Mastery */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Quiz Score Chart */}
        <article className="paper-card relative p-5">
          <WashiTape variant="sky" className="-top-2.5 left-8 -rotate-1" />

          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-sky text-hl-sky-ink">
                <TrendingUp aria-hidden="true" className="h-4 w-4" />
              </span>
              {ui.quizChartTitle}
            </h2>

            {quizPoints.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded-md bg-hl-sky px-2 py-0.5 font-mono font-semibold tabular-nums text-hl-sky-ink">
                  {ui.quizAvg}: {avgQuizPct}%
                </span>
                <span className="rounded-md bg-hl-mint px-2 py-0.5 font-mono font-semibold tabular-nums text-hl-mint-ink">
                  {ui.quizBest}: {bestQuizPct}%
                </span>
              </div>
            )}
          </div>

          {quizPoints.length === 0 ? (
            <div className="sticky-note mt-4 p-5 text-center">
              <p className="font-display text-lg text-ink">{ui.quizEmptyTitle}</p>
              <p className="mt-1 text-xs text-muted">{ui.quizEmptyHint}</p>
            </div>
          ) : (
            <div className="mt-3">
              <svg
                role="img"
                aria-label={ui.quizChartAria}
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-auto w-full overflow-visible"
              >
                {/* Horizontal gridlines & percentage ticks */}
                {[0, 50, 100].map((tick) => {
                  const y = padT + (1 - tick / 100) * plotH;
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="var(--sk-line)"
                        strokeDasharray={tick === 0 ? undefined : "4 4"}
                        strokeWidth="1"
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="var(--sk-subtle)"
                        fontSize="10"
                        className="font-mono tabular-nums"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {/* Single-point visual bar OR multi-point area + trend line */}
                {coords.length === 1 ? (
                  <rect
                    x={coords[0].x - 18}
                    y={coords[0].y}
                    width="36"
                    height={Math.max(4, padT + plotH - coords[0].y)}
                    rx="6"
                    fill="var(--sk-hl-sky)"
                    stroke="var(--sk-accent)"
                    strokeWidth="1.5"
                  />
                ) : (
                  <>
                    <path d={areaPath} fill="var(--sk-hl-sky)" opacity="0.4" />
                    <polyline
                      fill="none"
                      stroke="var(--sk-accent)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePoints}
                    />
                  </>
                )}

                {/* Data points + X-axis labels */}
                {coords.map((point, idx) => {
                  const isActive = activePoint?.id === point.id;
                  const showLabel =
                    coords.length <= 6 ||
                    idx === 0 ||
                    idx === coords.length - 1 ||
                    idx === Math.floor(coords.length / 2);

                  return (
                    <g
                      key={point.id}
                      className="cursor-pointer"
                      tabIndex={0}
                      role="button"
                      aria-label={`${point.title}: ${point.pct}% (${point.score}/${point.total})`}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onFocus={() => setHoveredIdx(idx)}
                      onClick={() => setHoveredIdx(idx)}
                    >
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={isActive ? 6 : 4.2}
                        fill={isActive ? "var(--sk-accent)" : "var(--sk-surface)"}
                        stroke="var(--sk-accent)"
                        strokeWidth="2.2"
                      />
                      <circle cx={point.x} cy={point.y} r="14" fill="transparent" />
                      {showLabel && (
                        <text
                          x={point.x}
                          y={chartH - 6}
                          textAnchor="middle"
                          fill="var(--sk-subtle)"
                          fontSize="10"
                          className="font-mono tabular-nums"
                        >
                          {shortDate(point.completedAt)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {activePoint && (
                <div className="mt-2 flex flex-col gap-1 border-t border-dashed border-line pt-2.5 text-xs">
                  <p className="truncate font-medium text-ink" title={activePoint.title}>
                    {activePoint.title}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums text-subtle">
                    <span className="font-semibold text-accent">{activePoint.pct}%</span>
                    <span>
                      ({activePoint.score}/{activePoint.total})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{ui.quizAttempts(quizPoints.length)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{shortDate(activePoint.completedAt)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </article>

        {/* Flashcard Mastery Donut + Segmented Bar */}
        <article className="paper-card relative p-5">
          <WashiTape variant="mint" className="-top-2.5 right-8 rotate-1" />

          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-mint text-hl-mint-ink">
                <Layers aria-hidden="true" className="h-4 w-4" />
              </span>
              {ui.cardsChartTitle}
            </h2>
            {totalCards > 0 && (
              <span className="font-mono text-xs font-medium tabular-nums text-subtle">
                {ui.totalReviewed(totalCards)}
              </span>
            )}
          </div>

          {totalCards === 0 ? (
            <div className="sticky-note mt-4 p-5 text-center">
              <p className="font-display text-lg text-ink">{ui.cardsEmptyTitle}</p>
              <p className="mt-1 text-xs text-muted">{ui.cardsEmptyHint}</p>
            </div>
          ) : (
            <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
              {/* SVG Donut */}
              <div className="relative flex h-32 w-32 shrink-0 items-center justify-center">
                <svg
                  role="img"
                  aria-label={ui.cardsChartAria}
                  viewBox="0 0 128 128"
                  className="h-32 w-32 -rotate-90"
                >
                  <circle
                    cx="64"
                    cy="64"
                    r={donutRadius}
                    fill="none"
                    stroke="var(--sk-inset)"
                    strokeWidth="14"
                  />
                  {review > 0 && (
                    <circle
                      cx="64"
                      cy="64"
                      r={donutRadius}
                      fill="none"
                      stroke="var(--sk-warning-line)"
                      strokeWidth="14"
                      strokeDasharray={`${reviewArc} ${donutCircumference}`}
                      strokeDashoffset={-masteredArc}
                      strokeLinecap="butt"
                    />
                  )}
                  {mastered > 0 && (
                    <circle
                      cx="64"
                      cy="64"
                      r={donutRadius}
                      fill="none"
                      stroke="var(--color-status-ok)"
                      strokeWidth="14"
                      strokeDasharray={`${masteredArc} ${donutCircumference}`}
                      strokeLinecap="butt"
                    />
                  )}
                </svg>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-mono text-2xl font-bold tabular-nums text-ink">
                    {masteredPct}%
                  </span>
                  <span className="text-[11px] font-medium text-subtle">{ui.masteredLabel}</span>
                </div>
              </div>

              {/* Legend + Segmented Bar */}
              <div className="w-full min-w-0 flex-1 space-y-3">
                <div
                  aria-hidden="true"
                  className="flex h-2.5 w-full overflow-hidden rounded-full bg-inset"
                >
                  {masteredPct > 0 && (
                    <div
                      style={{ width: `${masteredPct}%` }}
                      className="h-full bg-[var(--color-status-ok)] transition-all"
                    />
                  )}
                  {reviewPct > 0 && (
                    <div
                      style={{ width: `${reviewPct}%` }}
                      className="h-full bg-warning-line transition-all"
                    />
                  )}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-hl-mint px-2 py-0.5 font-semibold text-hl-mint-ink">
                      <HandCheckIcon className="h-3.5 w-3.5" />
                      {ui.masteredLabel}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {mastered}{" "}
                      <span className="font-normal text-subtle">({masteredPct}%)</span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-hl-yellow px-2 py-0.5 font-semibold text-hl-yellow-ink">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full bg-warning-line"
                      />
                      {ui.reviewLabel}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {review}{" "}
                      <span className="font-normal text-subtle">({reviewPct}%)</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </article>
      </div>

      {/* Row 2: "Continue studying" ("Đang học dở") */}
      <article className="paper-card relative p-5">
        <WashiTape variant="yellow" className="-top-2.5 left-10 rotate-1" />
        <PaperclipIcon className="pointer-events-none absolute right-4 top-3.5 h-5 w-5 rotate-12 text-subtle/70" />

        <div className="flex flex-wrap items-baseline justify-between gap-2 pr-6">
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                <Clock aria-hidden="true" className="h-4 w-4" />
              </span>
              {ui.continueTitle}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{ui.continueSubtitle}</p>
          </div>
        </div>

        {continueItems.length === 0 ? (
          <div className="sticky-note mt-4 flex flex-col items-center justify-between gap-3 p-5 text-center sm:flex-row sm:text-left">
            <div>
              <p className="font-display text-lg text-ink">{ui.continueEmptyTitle}</p>
              <p className="mt-0.5 text-xs text-muted">{ui.continueEmptyHint}</p>
            </div>
            <Link
              href="/dashboard"
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
            >
              <span>{ui.openLibrary}</span>
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </div>
        ) : (
          <ul className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            {continueItems.map((item) => (
              <li
                key={item.document_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper-alt/65 p-4 transition hover:border-line-strong hover:bg-paper-alt"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    {item.reviewCount > 0 && (
                      <span className="rounded-md bg-hl-yellow px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink">
                        {ui.cardsPending(item.reviewCount)}
                      </span>
                    )}
                    {item.hasChat && (
                      <span className="rounded-md bg-hl-sky px-2 py-0.5 text-[11px] font-semibold text-hl-sky-ink">
                        {ui.recentChat}
                      </span>
                    )}
                    {item.packCount > 0 && (
                      <span className="rounded-md bg-hl-pink px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-pink-ink">
                        {ui.packReady(item.packCount)}
                      </span>
                    )}
                    {item.lastActivityLabel && (
                      <span className="tabular-nums text-subtle">
                        · {shortDate(item.lastActivityLabel)}
                      </span>
                    )}
                  </div>
                </div>

                <Link
                  href={`/workspace/${item.document_id}`}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-accent-soft px-3.5 py-1.5 text-xs font-semibold text-accent transition hover:bg-accent-hover"
                >
                  <span>{ui.continueCta}</span>
                  <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  <NavigationHint label={copy.loading} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
