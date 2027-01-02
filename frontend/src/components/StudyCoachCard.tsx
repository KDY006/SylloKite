"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Lightbulb,
  LoaderCircle,
  Lock,
  RefreshCw,
  Sparkles,
  Timer,
  X,
} from "lucide-react";
import { WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { useStudyTools } from "./StudyToolsProvider";
import { generateStudyCoachAdvice, getApiErrorCode } from "@/lib/api";
import { formatAiModelName } from "@/lib/messages";
import type {
  Folder,
  LibraryDocument,
  StudyCoachAdviceResponse,
  StudyCoachPriority,
  StudyHistory,
} from "@/lib/types";

const COACH_STORAGE_KEY = "syllokite_study_coach_v1";
export const COACH_COOLDOWN_MS = 48 * 60 * 60 * 1000; // 2 days minimum cooldown

interface CachedCoachRecord {
  userId: string;
  locale: "en" | "vi";
  progressFingerprint: string;
  generatedAtMs: number;
  advice: StudyCoachAdviceResponse;
}

const coachCopy = {
  en: {
    triggerLabel: "AI Study Advice",
    triggerSavedTag: "Saved",
    triggerCostTag: "1 AI call",
    cardTitle: "AI Study Coach",
    closeLabel: "Collapse advice",
    loadingTitle: "Reviewing your study progress…",
    loadingHint: "Checking quiz trends, flashcards to review, and your focus rhythm.",
    strengthsHeading: "What’s going well",
    prioritiesHeading: "Top next steps",
    tipHeading: "Study tip",
    refreshButton: "Update advice (1 AI call)",
    refreshing: "Analyzing…",
    savedOn: (date: string) => `Updated ${date}`,
    cooldownLocked: (remaining: string) =>
      `Next AI refresh unlocks in ${remaining} (minimum 2-day cooldown & new progress required).`,
    noProgressChange:
      "Your study progress hasn’t changed since this advice — keeping your saved plan (0 AI calls).",
    readyToRefresh: "New study progress detected and 2-day cooldown passed — ready to refresh.",
    cooldownServerError:
      "AI study advice can be refreshed once every 2 days once your progress changes.",
    genericError: "Could not generate AI study advice right now. Please try again later.",
    actionReviewCards: "Review cards",
    actionRetakeQuiz: "Open quiz",
    actionStartTimer: "Start Pomodoro",
    actionOpenWorkspace: "Open workspace",
    formatRemaining: (days: number, hours: number) =>
      days > 0 ? `${days}d ${hours}h` : `${Math.max(1, hours)}h`,
    toastReadyTitle: "AI study advice ready",
    toastReadyBody: "Your personalized study recommendations are ready on Study progress.",
  },
  vi: {
    triggerLabel: "Lời khuyên của AI",
    triggerSavedTag: "Đã lưu",
    triggerCostTag: "1 lượt AI",
    cardTitle: "Lời khuyên học tập từ AI",
    closeLabel: "Thu gọn lời khuyên",
    loadingTitle: "Đang phân tích tiến độ học tập…",
    loadingHint: "Đang xem điểm kiểm tra, thẻ cần ôn và nhịp học của bạn.",
    strengthsHeading: "Điểm bạn đang làm tốt",
    prioritiesHeading: "Việc nên ưu tiên tiếp theo",
    tipHeading: "Mẹo ôn tập",
    refreshButton: "Phân tích lại (1 lượt AI)",
    refreshing: "Đang phân tích…",
    savedOn: (date: string) => `Cập nhật ${date}`,
    cooldownLocked: (remaining: string) =>
      `Có thể cập nhật lời khuyên mới sau ${remaining} (tối thiểu 2 ngày và khi có tiến độ mới).`,
    noProgressChange:
      "Tiến độ học tập chưa thay đổi kể từ lần trước — đang giữ nguyên lời khuyên hiện tại (0 lượt AI).",
    readyToRefresh: "Đã qua 2 ngày và có tiến độ học mới — bạn có thể cập nhật lời khuyên.",
    cooldownServerError:
      "Lời khuyên của AI chỉ cho phép tạo mới tối thiểu sau 2 ngày khi có tiến độ học tập mới.",
    genericError: "Chưa thể tạo lời khuyên từ AI lúc này. Vui lòng thử lại sau.",
    actionReviewCards: "Ôn thẻ ngay",
    actionRetakeQuiz: "Mở bài kiểm tra",
    actionStartTimer: "Bật Pomodoro",
    actionOpenWorkspace: "Mở Workspace",
    formatRemaining: (days: number, hours: number) =>
      days > 0 ? `${days} ngày ${hours} giờ` : `${Math.max(1, hours)} giờ`,
    toastReadyTitle: "Đã có lời khuyên của AI",
    toastReadyBody: "Gợi ý ôn tập cá nhân hóa đã sẵn sàng tại Tiến độ học tập.",
  },
} as const;

export function buildProgressFingerprint(
  history: StudyHistory,
  totalFocusMinutes30d: number,
): string {
  const latestQuiz = history.quiz_attempts[0];
  const latestChat = history.chat_sessions[0];
  return [
    `q:${history.quiz_attempts.length}`,
    `ql:${latestQuiz ? `${latestQuiz.id}:${latestQuiz.score}/${latestQuiz.total_questions}` : "none"}`,
    `fm:${history.flashcard_summary.mastered}`,
    `fr:${history.flashcard_summary.review}`,
    `p:${history.study_packs.length}`,
    `c:${history.chat_sessions.length}`,
    `cl:${latestChat ? latestChat.updated_at.slice(0, 16) : "none"}`,
    `f:${totalFocusMinutes30d}`,
  ].join("|");
}

function readCachedCoach(userId: string): CachedCoachRecord | null {
  if (typeof window === "undefined" || !userId) return null;
  try {
    const raw = window.localStorage.getItem(COACH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCoachRecord>;
    if (
      parsed &&
      parsed.userId === userId &&
      typeof parsed.progressFingerprint === "string" &&
      typeof parsed.generatedAtMs === "number" &&
      parsed.advice &&
      typeof parsed.advice.headline === "string"
    ) {
      return parsed as CachedCoachRecord;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedCoach(record: CachedCoachRecord): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(COACH_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

export interface StudyCoachControlsProps {
  userId: string;
  history: StudyHistory;
  folders: Folder[];
  documents: LibraryDocument[];
  focusMinutesToday: number;
  dailyGoalMinutes: number;
  streakDays: number;
  focusDays14d: number;
  totalFocusMinutes30d: number;
  onJumpToReviewCards: () => void;
}

export function useStudyCoachState({
  userId,
  history,
  focusMinutesToday,
  dailyGoalMinutes,
  streakDays,
  focusDays14d,
  totalFocusMinutes30d,
}: Omit<StudyCoachControlsProps, "folders" | "documents" | "onJumpToReviewCards">) {
  const { locale } = usePreferences();
  const { addNotification } = useStudyTools();
  const ui = coachCopy[locale];

  const fingerprint = useMemo(
    () => buildProgressFingerprint(history, totalFocusMinutes30d),
    [history, totalFocusMinutes30d],
  );

  const [cached, setCached] = useState<CachedCoachRecord | null>(() => readCachedCoach(userId));
  const [expanded, setExpanded] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const cooldownRemainingMs = cached
    ? Math.max(0, COACH_COOLDOWN_MS - Math.max(0, nowMs - cached.generatedAtMs))
    : 0;
  const isCooldownDone = cooldownRemainingMs === 0;
  const hasProgressChanged = !cached || cached.progressFingerprint !== fingerprint;
  const canGenerateFresh = !cached || (isCooldownDone && hasProgressChanged);

  const requestAdvice = useCallback(async () => {
    const now = Date.now();
    setNowMs(now);
    const latestCached = readCachedCoach(userId);
    if (latestCached) {
      const rem = Math.max(0, COACH_COOLDOWN_MS - Math.max(0, now - latestCached.generatedAtMs));
      const changed = latestCached.progressFingerprint !== fingerprint;
      if (rem > 0 || !changed) {
        setCached(latestCached);
        setExpanded(true);
        setError(null);
        return;
      }
    }

    setExpanded(true);
    setLoading(true);
    setError(null);
    try {
      const data = await generateStudyCoachAdvice(
        {
          focus_minutes_today: focusMinutesToday,
          daily_goal_minutes: dailyGoalMinutes,
          streak_days: streakDays,
          focus_days_14d: focusDays14d,
        },
        locale,
      );
      const record: CachedCoachRecord = {
        userId,
        locale,
        progressFingerprint: fingerprint,
        generatedAtMs: Date.now(),
        advice: data,
      };
      // Persist 48h cache only for real AI responses; deterministic fallback stays viewable without locking 48h
      if (!data.ai_fallback) {
        writeCachedCoach(record);
      }
      if (mountedRef.current) {
        setCached(record);
        setNowMs(record.generatedAtMs);
      } else {
        addNotification({
          type: "reminder",
          title: ui.toastReadyTitle,
          message: ui.toastReadyBody,
          href: "/history",
        });
      }
    } catch (err) {
      const code = getApiErrorCode(err);
      if (mountedRef.current) {
        setError(code === "coach_cooldown_active" ? ui.cooldownServerError : ui.genericError);
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [
    addNotification,
    dailyGoalMinutes,
    fingerprint,
    focusDays14d,
    focusMinutesToday,
    locale,
    streakDays,
    ui.cooldownServerError,
    ui.genericError,
    ui.toastReadyBody,
    ui.toastReadyTitle,
    userId,
  ]);

  const handleHeaderClick = useCallback(() => {
    setNowMs(Date.now());
    if (cached) {
      setExpanded((open) => !open);
      setError(null);
      return;
    }
    void requestAdvice();
  }, [cached, requestAdvice]);

  return {
    cached,
    expanded,
    setExpanded,
    loading,
    error,
    cooldownRemainingMs,
    isCooldownDone,
    hasProgressChanged,
    canGenerateFresh,
    requestAdvice,
    handleHeaderClick,
  };
}

export function StudyCoachTriggerButton({
  hasSaved,
  expanded,
  loading,
  onClick,
}: {
  hasSaved: boolean;
  expanded: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  const { locale } = usePreferences();
  const ui = coachCopy[locale];

  return (
    <button
      type="button"
      disabled={loading}
      onClick={onClick}
      aria-expanded={expanded}
      className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-[1px_2px_8px_rgba(43,43,43,0.08)] transition disabled:opacity-65 ${
        expanded
          ? "border-hl-pink-line bg-hl-pink text-hl-pink-ink"
          : "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink hover:brightness-95"
      }`}
    >
      {loading ? (
        <LoaderCircle aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
      ) : (
        <Sparkles aria-hidden="true" className="h-4 w-4" />
      )}
      <span>{ui.triggerLabel}</span>
      <span className="rounded-full border border-current/20 bg-surface/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink">
        {hasSaved ? ui.triggerSavedTag : ui.triggerCostTag}
      </span>
    </button>
  );
}

export function StudyCoachPanel({
  cached,
  expanded,
  loading,
  error,
  cooldownRemainingMs,
  isCooldownDone,
  hasProgressChanged,
  canGenerateFresh,
  folders,
  documents,
  history,
  onClose,
  onRefresh,
  onJumpToReviewCards,
}: {
  cached: CachedCoachRecord | null;
  expanded: boolean;
  loading: boolean;
  error: string | null;
  cooldownRemainingMs: number;
  isCooldownDone: boolean;
  hasProgressChanged: boolean;
  canGenerateFresh: boolean;
  folders: Folder[];
  documents: LibraryDocument[];
  history: StudyHistory;
  onClose: () => void;
  onRefresh: () => void;
  onJumpToReviewCards: () => void;
}) {
  const { locale } = usePreferences();
  const { startOrResume } = useStudyTools();
  const ui = coachCopy[locale];

  const docToFolderId = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of documents) {
      if (d.folder_id) map.set(d.id, d.folder_id);
    }
    return map;
  }, [documents]);

  const resolvePriorityHref = useCallback(
    (item: StudyCoachPriority): string | null => {
      const needle = item.target_label.trim().toLowerCase();
      if (item.action_type === "focus_timer" || item.action_type === "review_cards") {
        return null;
      }
      if (needle) {
        const matchedFolder = folders.find((f) => f.name.toLowerCase().includes(needle));
        if (matchedFolder) return `/workspace/folder/${matchedFolder.id}`;
        const matchedPack = history.study_packs.find((p) =>
          p.title.toLowerCase().includes(needle),
        );
        if (matchedPack) {
          const folderId = docToFolderId.get(matchedPack.document_id);
          return folderId
            ? `/workspace/folder/${folderId}?doc=${matchedPack.document_id}&mode=pack`
            : `/workspace/${matchedPack.document_id}?pack=${matchedPack.id}`;
        }
        const matchedDoc = documents.find((d) => d.title.toLowerCase().includes(needle));
        if (matchedDoc) {
          return matchedDoc.folder_id
            ? `/workspace/folder/${matchedDoc.folder_id}?doc=${matchedDoc.id}`
            : `/workspace/${matchedDoc.id}`;
        }
      }
      if (item.action_type === "retake_quiz" && history.study_packs[0]) {
        const firstPack = history.study_packs[0];
        const folderId = docToFolderId.get(firstPack.document_id);
        return folderId
          ? `/workspace/folder/${folderId}?doc=${firstPack.document_id}&mode=pack&tab=questions`
          : `/workspace/${firstPack.document_id}?pack=${firstPack.id}&mode=pack&tab=questions`;
      }
      if (folders[0]) return `/workspace/folder/${folders[0].id}`;
      return "/dashboard";
    },
    [docToFolderId, documents, folders, history.study_packs],
  );

  if (!expanded) return null;

  const remHoursTotal = Math.ceil(cooldownRemainingMs / (60 * 60 * 1000));
  const remDays = Math.floor(remHoursTotal / 24);
  const remHours = remHoursTotal % 24;
  const remainingLabel = ui.formatRemaining(remDays, remHours);

  const advice = cached?.advice ?? null;
  const savedDateLabel = cached
    ? new Date(cached.generatedAtMs).toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <section
      aria-label={ui.cardTitle}
      className="paper-card relative mb-6 border-hl-yellow-line/80 bg-[var(--sk-sticky-bg)] p-5 pt-6"
    >
      <WashiTape variant="pink" className="-top-2.5 left-10 -rotate-1" />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-hl-pink-line bg-hl-pink text-hl-pink-ink">
            <Sparkles aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-2xl leading-none tracking-wide text-ink">
              {ui.cardTitle}
            </h2>
            {cached && (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-subtle">
                <span>{ui.savedOn(savedDateLabel)}</span>
                {advice?.model_used && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{formatAiModelName(advice.model_used)}</span>
                  </>
                )}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={ui.closeLabel}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface/80 text-muted transition hover:bg-surface hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
        >
          {error}
        </p>
      )}

      {loading && (
        <div
          role="status"
          className="mt-4 flex items-center gap-3 rounded-xl border border-line bg-surface/90 px-4 py-5"
        >
          <LoaderCircle aria-hidden="true" className="h-5 w-5 shrink-0 text-accent motion-safe:animate-spin" />
          <div>
            <p className="text-sm font-semibold text-ink">{ui.loadingTitle}</p>
            <p className="mt-0.5 text-xs text-muted">{ui.loadingHint}</p>
          </div>
        </div>
      )}

      {!loading && advice && (
        <div className="mt-4 space-y-4">
          {advice.ai_fallback && advice.fallback_reason && (
            <p className="rounded-xl border border-warning-line bg-warning-soft px-3.5 py-2 text-xs font-medium text-warning">
              {advice.fallback_reason}
            </p>
          )}

          {/* Headline + Summary */}
          <div className="rounded-xl border border-line bg-surface/95 p-4">
            <h3 className="font-display text-xl tracking-wide text-ink">{advice.headline}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{advice.summary}</p>

            {advice.strengths.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-dashed border-line pt-3">
                {advice.strengths.map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1.5 rounded-full border border-hl-mint-line bg-hl-mint/70 px-2.5 py-1 text-xs font-medium text-hl-mint-ink"
                  >
                    <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span>{s}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Priorities with 1-click actions */}
          {advice.priorities.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle">
                {ui.prioritiesHeading}
              </p>
              <div className="grid gap-3 md:grid-cols-3">
                {advice.priorities.map((item, idx) => {
                  const href = resolvePriorityHref(item);
                  return (
                    <div
                      key={`${item.title}-${idx}`}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface/95 p-3.5"
                    >
                      <div>
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-hl-sky-line bg-hl-sky font-mono text-[11px] font-bold text-hl-sky-ink">
                            {idx + 1}
                          </span>
                          <p className="text-xs font-semibold leading-snug text-ink">
                            {item.title}
                          </p>
                        </div>
                        {item.reason && (
                          <p className="mt-1.5 pl-7 text-xs leading-relaxed text-muted">
                            {item.reason}
                          </p>
                        )}
                      </div>

                      <div className="pl-7">
                        {item.action_type === "review_cards" ? (
                          <button
                            type="button"
                            onClick={onJumpToReviewCards}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 text-xs font-semibold text-hl-yellow-ink transition hover:brightness-95"
                          >
                            <span>{ui.actionReviewCards}</span>
                            <ArrowRight aria-hidden="true" className="h-3 w-3" />
                          </button>
                        ) : item.action_type === "focus_timer" ? (
                          <button
                            type="button"
                            onClick={startOrResume}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-hl-mint-line bg-hl-mint px-2.5 py-1 text-xs font-semibold text-hl-mint-ink transition hover:brightness-95"
                          >
                            <Timer aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>{ui.actionStartTimer}</span>
                          </button>
                        ) : href ? (
                          <Link
                            href={href}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-hl-sky-line bg-hl-sky px-2.5 py-1 text-xs font-semibold text-hl-sky-ink transition hover:brightness-95"
                          >
                            <span>
                              {item.action_type === "retake_quiz"
                                ? ui.actionRetakeQuiz
                                : ui.actionOpenWorkspace}
                            </span>
                            <ArrowRight aria-hidden="true" className="h-3 w-3" />
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Study Tip */}
          {advice.study_tip && (
            <div className="flex items-start gap-2.5 rounded-xl border border-hl-yellow-line/80 bg-hl-yellow/40 px-3.5 py-2.5 text-xs text-hl-yellow-ink">
              <Lightbulb aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">
                <strong className="font-semibold">{ui.tipHeading}: </strong>
                {advice.study_tip}
              </p>
            </div>
          )}

          {/* 2-Condition Hard Lock Footer (min 48h cooldown + progress changed) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-line-strong/60 pt-3">
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
              {!isCooldownDone ? (
                <>
                  <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-subtle" />
                  <span>{ui.cooldownLocked(remainingLabel)}</span>
                </>
              ) : !hasProgressChanged ? (
                <>
                  <Lock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-subtle" />
                  <span>{ui.noProgressChange}</span>
                </>
              ) : (
                <>
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span>{ui.readyToRefresh}</span>
                </>
              )}
            </p>

            <button
              type="button"
              disabled={loading || !canGenerateFresh}
              onClick={onRefresh}
              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? ui.refreshing : ui.refreshButton}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
