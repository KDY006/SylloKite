"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Clock,
  Flame,
  FolderOpen,
  Layers,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { NavigationHint } from "./AccountNav";
import { PaperclipIcon, WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { useStudyTools } from "./StudyToolsProvider";
import type { Folder, LibraryDocument, StudyHistory } from "@/lib/types";

const TARGET_QUIZ_PCT = 75;

const chartsCopy = {
  en: {
    analyticsLabel: "Study progress charts",
    kpiTodayFocus: "Focused today",
    kpiGoalOf: (goal: number) => `Goal ${goal}m`,
    kpiQuizAvg: "Quiz average",
    kpiNoQuiz: "No attempts yet",
    kpiCardMastery: "Flashcard mastery",
    kpiCardsPending: (n: number) => `${n} to review`,
    kpiStreak: "Study streak",
    kpiDaysUnit: (n: number) => `${n} ${n === 1 ? "day" : "days"}`,
    kpiActive14d: (n: number) => `${n}/14 active days`,
    quizChartTitle: "Quiz score trend",
    quizTargetLabel: "Target 75%",
    quizAvg: "Avg",
    quizBest: "Best",
    quizAttempts: (n: number) => `${n} ${n === 1 ? "attempt" : "attempts"}`,
    quizSingleHint:
      "Complete one more quiz or timed exam to unlock your multi-point trend curve.",
    quizEmptyTitle: "No quiz scores recorded yet",
    quizEmptyHint:
      "Complete a quiz or timed exam inside any Workspace Study Pack to track your score curve here.",
    quizChartAria: "Line chart of quiz percentage scores over time",
    cardsChartTitle: "Flashcards & Workspace mastery",
    masteredLabel: "Mastered",
    reviewLabel: "Needs review",
    totalReviewed: (n: number) => `${n} ${n === 1 ? "card" : "cards"}`,
    reviewNowCta: (n: number) => `Review ${n} ${n === 1 ? "card" : "cards"}`,
    cardsEmptyTitle: "No flashcards reviewed yet",
    cardsEmptyHint:
      "Mark cards as Mastered or Review inside your Study Pack to track retention.",
    cardsChartAria: "Donut chart of mastered versus review flashcards",
    workspaceMasteryHeading: "Mastery by Workspace",
    workspaceMasteryEmpty:
      "Take a quiz or review flashcards inside a Workspace to compare subjects side by side.",
    rhythmTitle: "14-day study rhythm",
    rhythmSubtitle: (activeDays: number, totalMin: number) =>
      `${activeDays}/14 active days · ${totalMin}m focused`,
    rhythmAria: "Bar chart of daily study activity and focus minutes over the last 14 days",
    rhythmTodayGoal: (today: number, goal: number) => `Today’s focus: ${today}/${goal}m`,
    rhythmDayTooltip: (date: string, mins: number, actions: number) =>
      `${date}: ${mins}m focused · ${actions} study ${actions === 1 ? "activity" : "activities"}`,
    rhythmEmptyDay: "Rest day — no recorded activity",
    continueTitle: "Continue studying",
    continueSubtitle: "Jump right back into your active Workspaces",
    continueCta: "Continue",
    continueEmptyTitle: "Nothing in progress yet",
    continueEmptyHint:
      "Open a Workspace from your Library to start reading, making flashcards, or quizzing.",
    openLibrary: "Open Library",
    cardsPending: (n: number) => `${n} to review`,
    recentChat: "Recent Q&A",
    packReady: (n: number) => `${n} ${n === 1 ? "pack" : "packs"}`,
    latestQuizBadge: (pct: number) => `Latest ${pct}%`,
    untitledDoc: "Study workspace",
  },
  vi: {
    analyticsLabel: "Biểu đồ tiến độ học tập",
    kpiTodayFocus: "Tập trung hôm nay",
    kpiGoalOf: (goal: number) => `Mục tiêu ${goal}p`,
    kpiQuizAvg: "Điểm TB kiểm tra",
    kpiNoQuiz: "Chưa có lượt làm",
    kpiCardMastery: "Tỷ lệ thuộc thẻ",
    kpiCardsPending: (n: number) => `${n} thẻ cần ôn`,
    kpiStreak: "Chuỗi ngày học",
    kpiDaysUnit: (n: number) => `${n} ngày`,
    kpiActive14d: (n: number) => `${n}/14 ngày có học`,
    quizChartTitle: "Xu hướng điểm kiểm tra",
    quizTargetLabel: "Mục tiêu 75%",
    quizAvg: "TB",
    quizBest: "Cao nhất",
    quizAttempts: (n: number) => `${n} lượt làm bài`,
    quizSingleHint:
      "Hoàn thành thêm 1 lượt trắc nghiệm hoặc kiểm tra tính giờ để hiện đường xu hướng tiến bộ.",
    quizEmptyTitle: "Chưa có kết quả kiểm tra",
    quizEmptyHint:
      "Hoàn thành bài kiểm tra trong Bộ ôn tập để theo dõi đường tiến bộ điểm số tại đây.",
    quizChartAria: "Biểu đồ đường thể hiện phần trăm điểm kiểm tra theo thời gian",
    cardsChartTitle: "Thẻ ghi nhớ & Theo Workspace",
    masteredLabel: "Đã nắm vững",
    reviewLabel: "Cần ôn lại",
    totalReviewed: (n: number) => `${n} thẻ`,
    reviewNowCta: (n: number) => `Ôn ngay ${n} thẻ`,
    cardsEmptyTitle: "Chưa có thẻ ghi nhớ nào được ôn",
    cardsEmptyHint:
      "Đánh dấu Đã nắm hoặc Cần ôn trong Bộ ôn tập để theo dõi mức độ ghi nhớ.",
    cardsChartAria: "Biểu đồ tròn tỉ lệ thẻ đã nắm so với thẻ cần ôn",
    workspaceMasteryHeading: "Mức vững theo Workspace",
    workspaceMasteryEmpty:
      "Làm bài kiểm tra hoặc ôn thẻ trong Workspace để so sánh mức vững giữa các môn học.",
    rhythmTitle: "Nhịp độ học 14 ngày gần nhất",
    rhythmSubtitle: (activeDays: number, totalMin: number) =>
      `${activeDays}/14 ngày có học · ${totalMin}p tập trung`,
    rhythmAria: "Biểu đồ cột nhịp độ hoạt động học tập và phút tập trung 14 ngày gần nhất",
    rhythmTodayGoal: (today: number, goal: number) => `Tập trung hôm nay: ${today}/${goal}p`,
    rhythmDayTooltip: (date: string, mins: number, actions: number) =>
      `${date}: ${mins}p tập trung · ${actions} hoạt động học`,
    rhythmEmptyDay: "Ngày nghỉ — chưa ghi nhận hoạt động",
    continueTitle: "Đang học dở",
    continueSubtitle: "Mở thẳng lại Workspace bạn vừa học gần đây",
    continueCta: "Học tiếp",
    continueEmptyTitle: "Chưa có tài liệu nào đang học",
    continueEmptyHint:
      "Mở một Workspace trong Thư viện để bắt đầu đọc PDF, học thẻ ghi nhớ hoặc kiểm tra.",
    openLibrary: "Mở Thư viện",
    cardsPending: (n: number) => `${n} thẻ cần ôn`,
    recentChat: "Vừa hỏi đáp",
    packReady: (n: number) => `${n} bộ ôn tập`,
    latestQuizBadge: (pct: number) => `Gần nhất ${pct}%`,
    untitledDoc: "Không gian học tập",
  },
} as const;

export interface RhythmMetrics {
  streakDays: number;
  activeDays14d: number;
  totalFocus14d: number;
  totalFocus30d: number;
  days: Array<{
    key: string;
    label: string;
    focusMinutes: number;
    actions: number;
    score: number;
  }>;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function computeStudyRhythm(
  history: StudyHistory,
  focusHistory: Record<string, number>,
  todayFocusMinutes: number,
  locale: "en" | "vi",
): RhythmMetrics {
  const actionsByDay = new Map<string, number>();
  const bump = (iso: string | undefined | null) => {
    if (!iso) return;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return;
    const key = toLocalDateKey(d);
    actionsByDay.set(key, (actionsByDay.get(key) ?? 0) + 1);
  };

  for (const a of history.quiz_attempts) bump(a.completed_at);
  for (const c of history.chat_sessions) bump(c.updated_at);
  for (const p of history.study_packs) bump(p.created_at);

  const today = new Date();
  const todayKey = toLocalDateKey(today);
  const mergedFocus = new Map<string, number>();
  let totalFocus30d = 0;
  for (const [k, v] of Object.entries(focusHistory)) {
    if (Number.isFinite(v) && v > 0) {
      mergedFocus.set(k, v);
      totalFocus30d += v;
    }
  }
  if (todayFocusMinutes > (mergedFocus.get(todayKey) ?? 0)) {
    totalFocus30d += todayFocusMinutes - (mergedFocus.get(todayKey) ?? 0);
    mergedFocus.set(todayKey, todayFocusMinutes);
  }

  const days: RhythmMetrics["days"] = [];
  let activeDays14d = 0;
  let totalFocus14d = 0;

  for (let offset = 13; offset >= 0; offset--) {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = toLocalDateKey(dt);
    const mins = mergedFocus.get(key) ?? 0;
    const actions = actionsByDay.get(key) ?? 0;
    const score = mins + actions * 12;
    if (mins > 0 || actions > 0) activeDays14d += 1;
    totalFocus14d += mins;
    days.push({
      key,
      label: dt.toLocaleDateString(locale, { day: "numeric", month: "numeric" }),
      focusMinutes: mins,
      actions,
      score,
    });
  }

  // Compute current streak (counting back from today; if today has 0 yet, check from yesterday)
  const isDayActive = (offsetDaysAgo: number): boolean => {
    const dt = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offsetDaysAgo);
    const k = toLocalDateKey(dt);
    return (mergedFocus.get(k) ?? 0) > 0 || (actionsByDay.get(k) ?? 0) > 0;
  };
  let streakDays = 0;
  let cursor = isDayActive(0) ? 0 : 1;
  while (cursor < 60 && isDayActive(cursor)) {
    streakDays += 1;
    cursor += 1;
  }

  return { streakDays, activeDays14d, totalFocus14d, totalFocus30d, days };
}

interface WorkspaceMasteryBar {
  id: string;
  name: string;
  href: string;
  pct: number;
  detail: string;
}

interface ContinueItem {
  key: string;
  href: string;
  title: string;
  subtitle?: string;
  lastActivityTs: number;
  lastActivityLabel: string | null;
  reviewCount: number;
  packCount: number;
  latestQuizPct: number | null;
  hasChat: boolean;
}

export function StudyProgressCharts({
  history,
  folders,
  documents,
  rhythm,
  onJumpToReviewCards,
}: {
  history: StudyHistory;
  folders: Folder[];
  documents: LibraryDocument[];
  rhythm: RhythmMetrics;
  onJumpToReviewCards: () => void;
}) {
  const { locale, t } = usePreferences();
  const { todayFocusMinutes, dailyGoalMinutes } = useStudyTools();
  const ui = chartsCopy[locale];

  const folderById = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const f of folders) map.set(f.id, f);
    return map;
  }, [folders]);

  const docById = useMemo(() => {
    const map = new Map<string, LibraryDocument>();
    for (const d of documents) map.set(d.id, d);
    return map;
  }, [documents]);

  const packById = useMemo(() => {
    const map = new Map<string, StudyHistory["study_packs"][number]>();
    for (const p of history.study_packs) map.set(p.id, p);
    return map;
  }, [history.study_packs]);

  // 1. Quiz Score Chart Data (chronological, last 12 valid attempts)
  const quizPoints = useMemo(() => {
    return history.quiz_attempts
      .filter((a) => a.total_questions > 0)
      .map((a) => ({
        id: a.id,
        packId: a.pack_id,
        title: a.study_packs?.title || t.studyPack,
        score: a.score,
        total: a.total_questions,
        pct: Math.round((a.score / a.total_questions) * 100),
        ts: new Date(a.completed_at).getTime(),
        completedAt: a.completed_at,
      }))
      .sort((a, b) => a.ts - b.ts)
      .slice(-12);
  }, [history.quiz_attempts, t.studyPack]);

  const [hoveredQuizIdx, setHoveredQuizIdx] = useState<number | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  const activePoint =
    quizPoints.length > 0
      ? quizPoints[
          hoveredQuizIdx !== null && hoveredQuizIdx < quizPoints.length
            ? hoveredQuizIdx
            : quizPoints.length - 1
        ]
      : null;

  const avgQuizPct = useMemo(() => {
    if (quizPoints.length === 0) return 0;
    return Math.round(quizPoints.reduce((sum, p) => sum + p.pct, 0) / quizPoints.length);
  }, [quizPoints]);

  const bestQuizPct = useMemo(() => {
    if (quizPoints.length === 0) return 0;
    return Math.max(...quizPoints.map((p) => p.pct));
  }, [quizPoints]);

  const quizDelta =
    quizPoints.length >= 2
      ? quizPoints[quizPoints.length - 1].pct - quizPoints[quizPoints.length - 2].pct
      : null;

  // SVG quiz trend geometry
  const chartW = 420;
  const chartH = 176;
  const padL = 38;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const targetLineY = padT + (1 - TARGET_QUIZ_PCT / 100) * plotH;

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

  const donutRadius = 42;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const masteredArc = totalCards > 0 ? (mastered / totalCards) * donutCircumference : 0;
  const reviewArc = totalCards > 0 ? (review / totalCards) * donutCircumference : 0;

  // 3. Mastery by Workspace / Document (top 4)
  const workspaceBars = useMemo<WorkspaceMasteryBar[]>(() => {
    const groups = new Map<
      string,
      { name: string; href: string; quizPcts: number[]; reviewCount: number }
    >();

    const ensureTarget = (docId: string | undefined, fallbackTitle: string) => {
      const doc = docId ? docById.get(docId) : undefined;
      const folder = doc?.folder_id ? folderById.get(doc.folder_id) : undefined;
      const key = folder ? `folder:${folder.id}` : `doc:${docId || fallbackTitle}`;
      const existing = groups.get(key);
      if (existing) return existing;
      const fresh = {
        name: folder ? folder.name : doc?.title || fallbackTitle || ui.untitledDoc,
        href: folder
          ? `/workspace/folder/${folder.id}`
          : docId
            ? `/workspace/${docId}`
            : "/dashboard",
        quizPcts: [] as number[],
        reviewCount: 0,
      };
      groups.set(key, fresh);
      return fresh;
    };

    for (const attempt of history.quiz_attempts) {
      if (attempt.total_questions <= 0) continue;
      const pack = packById.get(attempt.pack_id);
      const entry = ensureTarget(pack?.document_id, attempt.study_packs?.title || t.studyPack);
      entry.quizPcts.push(Math.round((attempt.score / attempt.total_questions) * 100));
    }

    for (const card of history.flashcards_to_review) {
      if (!card.owned) continue;
      const entry = ensureTarget(card.document_id, card.pack_title);
      entry.reviewCount += 1;
    }

    return Array.from(groups.entries())
      .map(([id, g]) => {
        const hasQuiz = g.quizPcts.length > 0;
        const avg = hasQuiz
          ? Math.round(g.quizPcts.reduce((s, v) => s + v, 0) / g.quizPcts.length)
          : Math.max(15, 100 - g.reviewCount * 15);
        const detail = hasQuiz
          ? `${avg}% · ${ui.quizAttempts(g.quizPcts.length)}`
          : ui.cardsPending(g.reviewCount);
        return { id, name: g.name, href: g.href, pct: avg, detail };
      })
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 4);
  }, [
    docById,
    folderById,
    history.flashcards_to_review,
    history.quiz_attempts,
    packById,
    t.studyPack,
    ui,
  ]);

  // 4. Continue Studying (Workspace-first deduplicated top 4)
  const continueItems = useMemo<ContinueItem[]>(() => {
    const byKey = new Map<string, ContinueItem>();

    const ensure = (docId: string, fallbackTitle: string): ContinueItem => {
      const doc = docById.get(docId);
      const folder = doc?.folder_id ? folderById.get(doc.folder_id) : undefined;
      const key = folder ? `folder:${folder.id}` : `doc:${docId}`;
      const existing = byKey.get(key);
      if (existing) return existing;
      const fresh: ContinueItem = {
        key,
        href: folder
          ? `/workspace/folder/${folder.id}?doc=${encodeURIComponent(docId)}`
          : `/workspace/${docId}`,
        title: folder ? folder.name : doc?.title || fallbackTitle || ui.untitledDoc,
        subtitle: folder && doc?.title ? doc.title : undefined,
        lastActivityTs: 0,
        lastActivityLabel: null,
        reviewCount: 0,
        packCount: 0,
        latestQuizPct: null,
        hasChat: false,
      };
      byKey.set(key, fresh);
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
      }
    }

    for (const attempt of history.quiz_attempts) {
      if (attempt.total_questions <= 0) continue;
      const pack = packById.get(attempt.pack_id);
      if (!pack?.document_id) continue;
      const item = ensure(pack.document_id, pack.title);
      const pct = Math.round((attempt.score / attempt.total_questions) * 100);
      const ts = new Date(attempt.completed_at).getTime();
      if (item.latestQuizPct === null || ts > item.lastActivityTs) {
        item.latestQuizPct = pct;
      }
      if (ts > item.lastActivityTs) {
        item.lastActivityTs = ts;
        item.lastActivityLabel = attempt.completed_at;
      }
    }

    for (const card of history.flashcards_to_review) {
      if (!card.document_id || !card.owned) continue;
      const item = ensure(card.document_id, card.pack_title);
      item.reviewCount += 1;
    }

    return Array.from(byKey.values())
      .sort((a, b) => {
        if (b.lastActivityTs !== a.lastActivityTs) return b.lastActivityTs - a.lastActivityTs;
        return b.reviewCount - a.reviewCount;
      })
      .slice(0, 4);
  }, [
    docById,
    folderById,
    history.chat_sessions,
    history.flashcards_to_review,
    history.quiz_attempts,
    history.study_packs,
    packById,
    ui.untitledDoc,
  ]);

  const shortDate = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { month: "short", day: "numeric" });

  const todayGoalPct = Math.min(
    100,
    Math.round((todayFocusMinutes / Math.max(1, dailyGoalMinutes)) * 100),
  );
  const maxRhythmScore = Math.max(25, ...rhythm.days.map((d) => d.score));
  const activeRhythmDay =
    hoveredDayIdx !== null && hoveredDayIdx < rhythm.days.length
      ? rhythm.days[hoveredDayIdx]
      : rhythm.days[rhythm.days.length - 1];

  return (
    <section aria-label={ui.analyticsLabel} className="mb-6 space-y-5">
      {/* Row 1: 4 Quick KPI Summary Cards (0 AI calls) */}
      <div className="paper-card grid grid-cols-2 overflow-hidden lg:grid-cols-4">
        {/* KPI 1: Today's Pomodoro Focus */}
        <div className="border-b border-r border-line px-4 py-3.5 sm:px-5 sm:py-4 lg:border-b-0">
          <span className="inline-flex items-center gap-1 rounded-md bg-hl-yellow px-2 py-0.5 text-xs font-semibold text-hl-yellow-ink">
            <Timer aria-hidden="true" className="h-3 w-3" />
            <span>{ui.kpiTodayFocus}</span>
          </span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <p className="font-mono text-2xl font-semibold tabular-nums text-ink">
              {todayFocusMinutes}
              <span className="text-sm font-normal text-subtle">/{dailyGoalMinutes}m</span>
            </p>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-inset">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${
                todayGoalPct >= 100 ? "bg-success" : "bg-hl-yellow-line"
              }`}
              style={{ width: `${todayGoalPct}%` }}
            />
          </div>
        </div>

        {/* KPI 2: Quiz Average + Delta */}
        <div className="border-b border-line px-4 py-3.5 sm:px-5 sm:py-4 lg:border-b-0 lg:border-r">
          <span className="inline-flex items-center gap-1 rounded-md bg-hl-sky px-2 py-0.5 text-xs font-semibold text-hl-sky-ink">
            <Target aria-hidden="true" className="h-3 w-3" />
            <span>{ui.kpiQuizAvg}</span>
          </span>
          <div className="mt-2 flex flex-wrap items-baseline gap-2">
            <p className="font-mono text-2xl font-semibold tabular-nums text-ink">
              {quizPoints.length > 0 ? `${avgQuizPct}%` : "—"}
            </p>
            {quizDelta !== null && quizDelta !== 0 && (
              <span
                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                  quizDelta > 0
                    ? "bg-hl-mint text-hl-mint-ink"
                    : "bg-danger-soft text-danger"
                }`}
              >
                {quizDelta > 0 ? (
                  <TrendingUp aria-hidden="true" className="h-3 w-3" />
                ) : (
                  <TrendingDown aria-hidden="true" className="h-3 w-3" />
                )}
                <span>
                  {quizDelta > 0 ? "+" : ""}
                  {quizDelta}%
                </span>
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-subtle">
            {quizPoints.length > 0 ? ui.quizAttempts(quizPoints.length) : ui.kpiNoQuiz}
          </p>
        </div>

        {/* KPI 3: Flashcard Mastery */}
        <div className="border-r border-line px-4 py-3.5 sm:px-5 sm:py-4">
          <span className="inline-flex items-center gap-1 rounded-md bg-hl-mint px-2 py-0.5 text-xs font-semibold text-hl-mint-ink">
            <Layers aria-hidden="true" className="h-3 w-3" />
            <span>{ui.kpiCardMastery}</span>
          </span>
          <div className="mt-2 flex items-baseline gap-1.5">
            <p className="font-mono text-2xl font-semibold tabular-nums text-ink">
              {totalCards > 0 ? `${masteredPct}%` : "—"}
            </p>
            {totalCards > 0 && (
              <span className="font-mono text-xs tabular-nums text-subtle">
                ({mastered}/{totalCards})
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-subtle">
            {review > 0 ? ui.kpiCardsPending(review) : ui.totalReviewed(totalCards)}
          </p>
        </div>

        {/* KPI 4: Study Streak */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4">
          <span className="inline-flex items-center gap-1 rounded-md bg-hl-pink px-2 py-0.5 text-xs font-semibold text-hl-pink-ink">
            <Flame aria-hidden="true" className="h-3 w-3" />
            <span>{ui.kpiStreak}</span>
          </span>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
            {ui.kpiDaysUnit(rhythm.streakDays)}
          </p>
          <p className="mt-1 text-xs text-subtle">{ui.kpiActive14d(rhythm.activeDays14d)}</p>
        </div>
      </div>

      {/* Row 2: Quiz Score Trend (with 75% target) + Flashcards & Workspace Mastery */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Chart 1: Quiz Score Trend */}
        <article className="paper-card relative flex flex-col justify-between p-5">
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
          ) : quizPoints.length === 1 ? (
            /* Clean Single-Attempt Score Meter (avoids lone thin bar in huge empty box) */
            <div className="mt-4 flex flex-1 flex-col justify-between gap-4">
              <div className="rounded-2xl border border-line bg-paper-alt/80 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-mono text-4xl font-bold tabular-nums text-accent">
                    {quizPoints[0].pct}%
                  </p>
                  <span className="rounded-full border border-hl-mint-line bg-hl-mint/60 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-hl-mint-ink">
                    {ui.quizTargetLabel}
                  </span>
                </div>

                <div className="relative mt-3 h-3.5 w-full overflow-hidden rounded-full bg-inset">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      quizPoints[0].pct >= TARGET_QUIZ_PCT
                        ? "bg-success"
                        : quizPoints[0].pct >= 55
                          ? "bg-warning"
                          : "bg-accent"
                    }`}
                    style={{ width: `${Math.max(4, quizPoints[0].pct)}%` }}
                  />
                  {/* 75% Target Marker */}
                  <span
                    aria-hidden="true"
                    style={{ left: `${TARGET_QUIZ_PCT}%` }}
                    className="absolute inset-y-0 w-0.5 bg-hl-mint-ink/80"
                  />
                </div>

                <div className="mt-3 flex flex-col gap-0.5 text-xs">
                  <p className="truncate font-semibold text-ink" title={quizPoints[0].title}>
                    {quizPoints[0].title}
                  </p>
                  <p className="font-mono tabular-nums text-subtle">
                    {quizPoints[0].score}/{quizPoints[0].total} ·{" "}
                    {ui.quizAttempts(1)} · {shortDate(quizPoints[0].completedAt)}
                  </p>
                </div>
              </div>

              <p className="rounded-xl border border-dashed border-line-strong/70 bg-paper-alt/40 px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                {ui.quizSingleHint}
              </p>
            </div>
          ) : (
            <div className="mt-3">
              <svg
                role="img"
                aria-label={ui.quizChartAria}
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-auto w-full overflow-visible"
              >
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

                {/* 75% Mastery Target Line */}
                <line
                  x1={padL}
                  y1={targetLineY}
                  x2={chartW - padR}
                  y2={targetLineY}
                  stroke="var(--color-status-ok)"
                  strokeDasharray="5 4"
                  strokeWidth="1.25"
                  opacity="0.75"
                />
                <text
                  x={chartW - padR}
                  y={targetLineY - 4}
                  textAnchor="end"
                  fill="var(--color-status-ok)"
                  fontSize="9.5"
                  className="font-mono font-semibold"
                >
                  {ui.quizTargetLabel}
                </text>

                <path d={areaPath} fill="var(--sk-hl-sky)" opacity="0.38" />
                <polyline
                  fill="none"
                  stroke="var(--sk-accent)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={polylinePoints}
                />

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
                      onMouseEnter={() => setHoveredQuizIdx(idx)}
                      onFocus={() => setHoveredQuizIdx(idx)}
                      onClick={() => setHoveredQuizIdx(idx)}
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

        {/* Chart 2: Flashcards Donut + Horizontal Mastery Bars by Workspace */}
        <article className="paper-card relative flex flex-col justify-between p-5">
          <WashiTape variant="mint" className="-top-2.5 right-8 rotate-1" />

          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-mint text-hl-mint-ink">
                <Layers aria-hidden="true" className="h-4 w-4" />
              </span>
              {ui.cardsChartTitle}
            </h2>
            {review > 0 && (
              <button
                type="button"
                onClick={onJumpToReviewCards}
                className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 text-xs font-semibold text-hl-yellow-ink transition hover:brightness-95"
              >
                <span>{ui.reviewNowCta(review)}</span>
                <ArrowRight aria-hidden="true" className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="mt-4 grid gap-5 sm:grid-cols-12 sm:items-center">
            {/* Compact Flashcard Donut */}
            <div className="flex flex-col items-center gap-2 sm:col-span-5">
              {totalCards === 0 ? (
                <div className="sticky-note w-full p-4 text-center">
                  <p className="font-display text-base text-ink">{ui.cardsEmptyTitle}</p>
                  <p className="mt-1 text-[11px] text-muted">{ui.cardsEmptyHint}</p>
                </div>
              ) : (
                <>
                  <div className="relative flex h-28 w-28 items-center justify-center">
                    <svg
                      role="img"
                      aria-label={ui.cardsChartAria}
                      viewBox="0 0 112 112"
                      className="h-28 w-28 -rotate-90"
                    >
                      <circle
                        cx="56"
                        cy="56"
                        r={donutRadius}
                        fill="none"
                        stroke="var(--sk-inset)"
                        strokeWidth="12"
                      />
                      {review > 0 && (
                        <circle
                          cx="56"
                          cy="56"
                          r={donutRadius}
                          fill="none"
                          stroke="var(--sk-warning-line)"
                          strokeWidth="12"
                          strokeDasharray={`${reviewArc} ${donutCircumference}`}
                          strokeDashoffset={-masteredArc}
                          strokeLinecap="butt"
                        />
                      )}
                      {mastered > 0 && (
                        <circle
                          cx="56"
                          cy="56"
                          r={donutRadius}
                          fill="none"
                          stroke="var(--color-status-ok)"
                          strokeWidth="12"
                          strokeDasharray={`${masteredArc} ${donutCircumference}`}
                          strokeLinecap="butt"
                        />
                      )}
                    </svg>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono text-xl font-bold tabular-nums text-ink">
                        {masteredPct}%
                      </span>
                      <span className="text-[10px] font-medium text-subtle">
                        {ui.masteredLabel}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 text-[11px]">
                    <span className="rounded-md bg-hl-mint px-2 py-0.5 font-mono font-semibold text-hl-mint-ink">
                      {mastered} {ui.masteredLabel}
                    </span>
                    <span className="rounded-md bg-hl-yellow px-2 py-0.5 font-mono font-semibold text-hl-yellow-ink">
                      {review} {ui.reviewLabel}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Horizontal Mastery Bars by Workspace */}
            <div className="min-w-0 border-t border-dashed border-line pt-4 sm:col-span-7 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-subtle">
                <FolderOpen aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{ui.workspaceMasteryHeading}</span>
              </p>

              {workspaceBars.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line bg-paper-alt/60 p-3.5 text-xs leading-relaxed text-muted">
                  {ui.workspaceMasteryEmpty}
                </p>
              ) : (
                <ul className="space-y-3">
                  {workspaceBars.map((bar) => {
                    const barColor =
                      bar.pct >= 80
                        ? "bg-success"
                        : bar.pct >= 60
                          ? "bg-warning"
                          : "bg-danger";
                    return (
                      <li key={bar.id}>
                        <Link href={bar.href} className="group block">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span
                              title={bar.name}
                              className="truncate font-semibold text-ink transition group-hover:text-accent"
                            >
                              {bar.name}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-subtle">
                              {bar.detail}
                            </span>
                          </div>
                          <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-inset">
                            <div
                              className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
                              style={{ width: `${Math.max(6, Math.min(100, bar.pct))}%` }}
                            />
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </article>
      </div>

      {/* Row 3: 14-Day Study Rhythm (SVG Bar Chart) + Continue Studying (Workspace-first) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Chart 3: 14-Day Study Rhythm */}
        <article className="paper-card relative flex flex-col justify-between p-5 lg:col-span-7">
          <WashiTape variant="yellow" className="-top-2.5 left-8 -rotate-1" />

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                <CalendarDays aria-hidden="true" className="h-4 w-4" />
              </span>
              {ui.rhythmTitle}
            </h2>
            <span className="font-mono text-xs tabular-nums text-subtle">
              {ui.rhythmSubtitle(rhythm.activeDays14d, rhythm.totalFocus14d)}
            </span>
          </div>

          <div className="mt-4">
            <div className="rounded-xl border border-line bg-paper-alt/65 px-3 pb-2.5 pt-4">
              <div
                role="img"
                aria-label={ui.rhythmAria}
                className="grid h-24 grid-cols-[repeat(14,minmax(0,1fr))] items-end gap-1.5 border-b border-line pb-0.5"
              >
                {rhythm.days.map((day, idx) => {
                  const isSelected = activeRhythmDay?.key === day.key;
                  const active = day.score > 0;
                  const heightStyle = active
                    ? `${Math.max(16, Math.round((day.score / maxRhythmScore) * 100))}%`
                    : "6px";
                  const barTone = !active
                    ? "bg-inset"
                    : day.focusMinutes >= dailyGoalMinutes
                      ? "bg-success"
                      : "bg-hl-yellow-line";

                  return (
                    <button
                      key={day.key}
                      type="button"
                      onMouseEnter={() => setHoveredDayIdx(idx)}
                      onFocus={() => setHoveredDayIdx(idx)}
                      onClick={() => setHoveredDayIdx(idx)}
                      aria-label={
                        active
                          ? ui.rhythmDayTooltip(day.label, day.focusMinutes, day.actions)
                          : `${day.label}: ${ui.rhythmEmptyDay}`
                      }
                      className="group flex h-full w-full items-end focus:outline-none"
                    >
                      <span
                        style={{ height: heightStyle }}
                        className={`block w-full rounded-t-md transition-all ${barTone} ${
                          isSelected
                            ? "opacity-100 ring-2 ring-inset ring-accent"
                            : "opacity-85 group-hover:opacity-100"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>

              <div
                aria-hidden="true"
                className="mt-1.5 grid h-3.5 grid-cols-[repeat(14,minmax(0,1fr))] items-center gap-1.5"
              >
                {rhythm.days.map((day, idx) => {
                  const showLabel = idx === 0 || idx === 6 || idx === 13;
                  return (
                    <span
                      key={day.key}
                      className={`whitespace-nowrap text-center font-mono text-[9px] leading-none tabular-nums text-subtle ${
                        idx === 0 ? "text-left" : idx === 13 ? "text-right" : ""
                      }`}
                    >
                      {showLabel ? day.label : ""}
                    </span>
                  );
                })}
              </div>
            </div>

            {activeRhythmDay && (
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="font-medium text-ink">
                  {activeRhythmDay.score > 0
                    ? ui.rhythmDayTooltip(
                        activeRhythmDay.label,
                        activeRhythmDay.focusMinutes,
                        activeRhythmDay.actions,
                      )
                    : `${activeRhythmDay.label}: ${ui.rhythmEmptyDay}`}
                </p>
                <span className="font-mono text-[11px] tabular-nums text-subtle">
                  {ui.rhythmTodayGoal(todayFocusMinutes, dailyGoalMinutes)}
                </span>
              </div>
            )}
          </div>
        </article>

        {/* Card 4: Continue Studying (Workspace-first) */}
        <article className="paper-card relative p-5 lg:col-span-5">
          <PaperclipIcon className="pointer-events-none absolute right-4 top-3.5 h-5 w-5 rotate-12 text-subtle/70" />

          <div className="pr-7">
            <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-sky text-hl-sky-ink">
                <Clock aria-hidden="true" className="h-4 w-4" />
              </span>
              {ui.continueTitle}
            </h2>
            <p className="mt-0.5 text-xs text-subtle">{ui.continueSubtitle}</p>
          </div>

          {continueItems.length === 0 ? (
            <div className="sticky-note mt-4 flex flex-col items-center gap-2 p-5 text-center">
              <p className="font-display text-lg text-ink">{ui.continueEmptyTitle}</p>
              <p className="text-xs text-muted">{ui.continueEmptyHint}</p>
              <Link
                href="/dashboard"
                className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
              >
                {ui.openLibrary}
                <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <ul className="mt-3.5 space-y-2.5">
              {continueItems.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-line bg-paper-alt/80 px-3.5 py-2.5 transition hover:border-line-strong hover:bg-surface"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      href={item.href}
                      className="block truncate text-sm font-semibold text-ink hover:text-accent"
                      title={item.title}
                    >
                      {item.title}
                      <NavigationHint label={ui.continueCta} />
                    </Link>
                    {item.subtitle && (
                      <p className="truncate text-[11px] text-subtle">{item.subtitle}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      {item.reviewCount > 0 && (
                        <span className="rounded-md bg-hl-yellow px-1.5 py-0.5 font-medium text-hl-yellow-ink">
                          {ui.cardsPending(item.reviewCount)}
                        </span>
                      )}
                      {item.latestQuizPct !== null && (
                        <span className="rounded-md bg-hl-mint px-1.5 py-0.5 font-mono font-semibold text-hl-mint-ink">
                          {ui.latestQuizBadge(item.latestQuizPct)}
                        </span>
                      )}
                      {item.hasChat && item.reviewCount === 0 && item.latestQuizPct === null && (
                        <span className="rounded-md bg-hl-sky px-1.5 py-0.5 font-medium text-hl-sky-ink">
                          {ui.recentChat}
                        </span>
                      )}
                      {item.lastActivityLabel && (
                        <span className="font-mono text-subtle">
                          · {shortDate(item.lastActivityLabel)}
                        </span>
                      )}
                    </div>
                  </div>

                  <Link
                    href={item.href}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-xl border border-hl-sky-line bg-hl-sky px-2.5 py-1 text-xs font-semibold text-hl-sky-ink transition hover:brightness-95"
                  >
                    <span>{ui.continueCta}</span>
                    <ArrowRight aria-hidden="true" className="h-3 w-3" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}
