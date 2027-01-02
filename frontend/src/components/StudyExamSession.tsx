"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Play,
  RotateCcw,
  Send,
  Trophy,
  XCircle,
} from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import {
  formatExamClock,
  gradeStudyQuestion,
  isQuestionAnswered,
  recommendedExamMinutes,
  type UnifiedStudyQuestion,
} from "@/lib/study-exam";
import type { ExamAnswerValue } from "@/lib/types";

export interface ExamCompletionPayload {
  score: number;
  total: number;
  answers: ExamAnswerValue[];
  elapsedSeconds: number;
  timedOut: boolean;
}

interface StudyExamSessionProps {
  sourceKind: "flashcards" | "questions";
  questions: UnifiedStudyQuestion[];
  onClose: () => void;
  onRebuildQuestions?: () => UnifiedStudyQuestion[];
  onComplete: (payload: ExamCompletionPayload) => Promise<boolean>;
}

const DURATION_PRESETS: Array<5 | 10 | 15> = [5, 10, 15];

export function StudyExamSession({
  sourceKind,
  questions: initialQuestions,
  onClose,
  onRebuildQuestions,
  onComplete,
}: StudyExamSessionProps) {
  const { t } = usePreferences();
  const [phase, setPhase] = useState<"setup" | "active" | "result">("setup");
  const [examQuestions, setExamQuestions] = useState<UnifiedStudyQuestion[]>(initialQuestions);
  const [durationMins, setDurationMins] = useState<5 | 10 | 15>(() =>
    recommendedExamMinutes(initialQuestions.length),
  );
  const [answers, setAnswers] = useState<Record<number, ExamAnswerValue>>({});
  const [remainingSecs, setRemainingSecs] = useState<number>(
    recommendedExamMinutes(initialQuestions.length) * 60,
  );
  const [elapsedSecs, setElapsedSecs] = useState<number>(0);
  const [timedOut, setTimedOut] = useState(false);
  const [scoreSaved, setScoreSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const startedAtRef = useRef<number>(0);
  const endTimeRef = useRef<number>(0);
  const submittedRef = useRef<boolean>(false);
  const answersRef = useRef<Record<number, ExamAnswerValue>>({});

  const updateAnswers = useCallback((next: Record<number, ExamAnswerValue>) => {
    answersRef.current = next;
    setAnswers(next);
  }, []);

  const handleSubmit = useCallback(
    async (isTimeout = false) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      setTimedOut(isTimeout);

      const now = Date.now();
      const spent = startedAtRef.current
        ? Math.min(durationMins * 60, Math.max(1, Math.round((now - startedAtRef.current) / 1000)))
        : 0;
      setElapsedSecs(spent);

      const currentAnswers = answersRef.current;
      const orderedAnswers: ExamAnswerValue[] = examQuestions.map((q, idx) => {
        const val = currentAnswers[idx];
        if (q.type === "multiple") return Array.isArray(val) ? val : [];
        if (q.type === "short") return typeof val === "string" ? val : "";
        return typeof val === "number" ? val : -1;
      });
      const score = examQuestions.reduce(
        (sum, q, idx) => sum + (gradeStudyQuestion(q, currentAnswers[idx]) ? 1 : 0),
        0,
      );

      setPhase("result");
      try {
        const saved = await onComplete({
          score,
          total: examQuestions.length,
          answers: orderedAnswers,
          elapsedSeconds: spent,
          timedOut: isTimeout,
        });
        setScoreSaved(saved);
      } catch {
        setScoreSaved(false);
      } finally {
        setSubmitting(false);
      }
    },
    [durationMins, examQuestions, onComplete],
  );

  useEffect(() => {
    if (phase !== "active") return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000));
      setRemainingSecs(left);
      if (left <= 0 && !submittedRef.current) {
        void handleSubmit(true);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [phase, handleSubmit]);

  const startExam = (freshQuestions?: UnifiedStudyQuestion[]) => {
    const qList = freshQuestions && freshQuestions.length > 0 ? freshQuestions : examQuestions;
    if (qList.length === 0) return;
    setExamQuestions(qList);
    submittedRef.current = false;
    updateAnswers({});
    setScoreSaved(false);
    setTimedOut(false);
    const now = Date.now();
    startedAtRef.current = now;
    endTimeRef.current = now + durationMins * 60 * 1000;
    setRemainingSecs(durationMins * 60);
    setPhase("active");
  };

  const handleToggleMulti = (qIdx: number, optIdx: number) => {
    const prev = answersRef.current;
    const cur = Array.isArray(prev[qIdx]) ? (prev[qIdx] as number[]) : [];
    const exists = cur.includes(optIdx);
    const nextArr = exists ? cur.filter((v) => v !== optIdx) : [...cur, optIdx].sort((a, b) => a - b);
    updateAnswers({ ...prev, [qIdx]: nextArr });
  };

  const answeredCount = examQuestions.reduce(
    (sum, q, idx) => sum + (isQuestionAnswered(q, answers[idx]) ? 1 : 0),
    0,
  );
  const finalScore = examQuestions.reduce(
    (sum, q, idx) => sum + (gradeStudyQuestion(q, answers[idx]) ? 1 : 0),
    0,
  );
  const pct = examQuestions.length > 0 ? Math.round((finalScore / examQuestions.length) * 100) : 0;

  // PHASE 1: Setup
  if (phase === "setup") {
    return (
      <div className="paper-card relative mx-auto max-w-lg p-6 sm:p-7">
        <WashiTape variant="mint" className="-top-2.5 left-1/2 -translate-x-1/2" />
        <div className="flex items-center gap-2 text-hl-mint-ink">
          <Clock aria-hidden="true" className="h-5 w-5" />
          <h3 className="font-display text-2xl tracking-wide text-ink">
            {t.studyExamSetupTitle}
          </h3>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          {sourceKind === "flashcards"
            ? t.studyExamFromCardsLabel
            : t.studyExamFromQuestionsLabel}
        </p>

        <div className="mt-4 rounded-xl border border-dashed border-line bg-paper-alt/80 px-3.5 py-2.5 text-xs text-ink">
          <span className="font-semibold">{t.questions(examQuestions.length)}</span>
          <span className="mx-1.5 text-subtle">·</span>
          <span className="text-muted">{t.studyExamHiddenHint}</span>
        </div>

        <div className="mt-5">
          <p className="text-xs font-semibold text-muted">{t.studyExamDurationLabel}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {DURATION_PRESETS.map((mins) => {
              const active = durationMins === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDurationMins(mins)}
                  className={`min-h-9 rounded-xl border px-4 py-1.5 font-mono text-xs font-semibold transition ${
                    active
                      ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-2xs"
                      : "border-line bg-paper-alt text-muted hover:text-ink"
                  }`}
                >
                  {t.studyExamMinutes(mins)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center rounded-xl border border-line bg-paper-alt px-4 py-1.5 text-xs font-semibold text-muted transition hover:text-ink"
          >
            {t.studyExamCancel}
          </button>
          <button
            type="button"
            onClick={() => startExam()}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
          >
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t.studyExamStartNow}</span>
          </button>
        </div>
      </div>
    );
  }

  // PHASE 2: Active Timed Exam (zero answers/explanations revealed)
  if (phase === "active") {
    const lowTime = remainingSecs <= 60;
    const progressPct =
      examQuestions.length > 0 ? Math.round((answeredCount / examQuestions.length) * 100) : 0;

    return (
      <div className="space-y-4">
        {/* Sticky Exam Control Bar */}
        <div className="sticky top-0 z-10 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-xs backdrop-blur-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-bold tabular-nums ${
                  lowTime
                    ? "animate-pulse border-danger-line bg-danger-soft text-danger"
                    : "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                }`}
              >
                <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{formatExamClock(remainingSecs)}</span>
              </span>
              <span className="text-xs font-semibold text-ink">
                {t.studyExamAnswered(answeredCount, examQuestions.length)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-8 items-center rounded-xl border border-line bg-paper-alt px-3 py-1 text-xs font-medium text-muted transition hover:text-ink"
              >
                {t.studyExamCancel}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit(false)}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-4 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
              >
                <Send aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{t.studyExamSubmit}</span>
              </button>
            </div>
          </div>

          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-paper-alt">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-subtle">{t.studyExamHiddenHint}</p>
        </div>

        {/* Question Cards */}
        {examQuestions.map((q, qIdx) => {
          const userAns = answers[qIdx];
          return (
            <div key={qIdx} className="paper-card p-5">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-[10px] font-bold text-subtle">
                    #{qIdx + 1}
                  </span>
                  <span className="rounded-full border border-hl-yellow-line bg-hl-yellow/75 px-2 py-0.5 text-[10px] font-semibold text-hl-yellow-ink">
                    {q.type === "multiple"
                      ? t.studyTypeMultiple
                      : q.type === "short"
                        ? t.studyTypeShort
                        : t.studyTypeSingle}
                  </span>
                </div>
                <p className="text-sm font-semibold leading-relaxed text-ink">{q.question}</p>
                {q.type === "multiple" && (
                  <p className="text-[11px] text-subtle">{t.studySelectAllApply}</p>
                )}
              </div>

              {q.type === "single" && (
                <div className="mt-3 grid grid-cols-1 gap-2">
                  {(q.options ?? []).map((opt, optIdx) => {
                    const picked = userAns === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        aria-pressed={picked}
                        onClick={() => updateAnswers({ ...answersRef.current, [qIdx]: optIdx })}
                        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${
                          picked
                            ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink font-semibold shadow-2xs"
                            : "border-line bg-canvas text-ink hover:border-line-strong hover:bg-paper-alt"
                        }`}
                      >
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-current/25 font-mono text-[11px] font-bold">
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {q.type === "multiple" && (
                <div className="mt-3 grid grid-cols-1 gap-2">
                  {(q.options ?? []).map((opt, optIdx) => {
                    const picked = Array.isArray(userAns) && userAns.includes(optIdx);
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        aria-pressed={picked}
                        onClick={() => handleToggleMulti(qIdx, optIdx)}
                        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${
                          picked
                            ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink font-semibold shadow-2xs"
                            : "border-line bg-canvas text-ink hover:border-line-strong hover:bg-paper-alt"
                        }`}
                      >
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-current/30">
                          {picked ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : null}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {q.type === "short" && (
                <div className="mt-3">
                  <input
                    type="text"
                    value={typeof userAns === "string" ? userAns : ""}
                    onChange={(e) =>
                      updateAnswers({ ...answersRef.current, [qIdx]: e.target.value })
                    }
                    placeholder={t.studyShortPlaceholder}
                    className="w-full rounded-xl border border-line-strong bg-canvas px-3.5 py-2.5 text-xs text-ink placeholder:text-subtle focus:border-accent"
                  />
                </div>
              )}
            </div>
          );
        })}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit(false)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-6 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
          >
            <Send aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{t.studyExamSubmit}</span>
          </button>
        </div>
      </div>
    );
  }

  // PHASE 3: Results & Full Review
  return (
    <div className="space-y-4">
      <div className="paper-card relative p-6">
        <WashiTape variant="mint" className="-top-2.5 right-10 rotate-2" />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-hl-mint-line bg-hl-mint font-mono text-xl font-bold text-hl-mint-ink">
              {pct}%
            </div>
            <div>
              <h3 className="flex items-center gap-1.5 font-display text-2xl tracking-wide text-ink">
                <Trophy aria-hidden="true" className="h-5 w-5 text-hl-yellow-ink" />
                <span>{t.studyExamResultTitle}</span>
              </h3>
              <p className="mt-0.5 text-xs text-muted">
                <span className="font-semibold text-ink">
                  {t.studyExamCorrectOf(finalScore, examQuestions.length)}
                </span>
                <span className="mx-1.5 text-subtle">·</span>
                <span className="font-mono">{t.studyExamTimeSpent(formatExamClock(elapsedSecs))}</span>
              </p>
              {timedOut && <p className="mt-1 text-[11px] font-medium text-warning">{t.studyExamTimeUp}</p>}
              {scoreSaved && (
                <p className="mt-1 text-[11px] font-medium text-hl-mint-ink">
                  {t.studyExamScoreSaved}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-paper-alt px-3.5 py-1.5 text-xs font-semibold text-ink transition hover:bg-inset"
            >
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t.studyExamBackToReview}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const rebuilt = onRebuildQuestions ? onRebuildQuestions() : examQuestions;
                startExam(rebuilt);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t.studyExamRetake}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Detailed Question Review */}
      {examQuestions.map((q, qIdx) => {
        const userAns = answers[qIdx];
        const isCorrect = gradeStudyQuestion(q, userAns);

        return (
          <div key={qIdx} className="paper-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-[10px] font-bold text-subtle">
                    #{qIdx + 1}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      isCorrect
                        ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                        : "border-danger-line bg-danger-soft text-danger"
                    }`}
                  >
                    {isCorrect ? (
                      <CheckCircle2 aria-hidden="true" className="h-3 w-3" />
                    ) : (
                      <XCircle aria-hidden="true" className="h-3 w-3" />
                    )}
                    <span>{isCorrect ? t.studyCorrectBadge : t.studyIncorrectBadge}</span>
                  </span>
                </div>
                <p className="text-sm font-semibold leading-relaxed text-ink">{q.question}</p>
              </div>

              <button
                type="button"
                onClick={q.jump}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky px-2.5 py-1 font-mono text-[11px] font-semibold text-hl-sky-ink transition hover:brightness-95"
              >
                <ExternalLink aria-hidden="true" className="h-3 w-3" />
                <span>{q.sourceLabel}</span>
              </button>
            </div>

            {q.type === "short" ? (
              <div className="mt-3 space-y-1.5 rounded-xl border border-line bg-canvas/80 px-3.5 py-2.5 text-xs">
                <p>
                  <span className="font-semibold text-muted">{t.studyYourAnswerLabel}:</span>{" "}
                  <span className={isCorrect ? "font-semibold text-hl-mint-ink" : "text-danger"}>
                    {typeof userAns === "string" && userAns.trim() ? userAns : t.studyNoAnswer}
                  </span>
                </p>
                {q.sample_answer && (
                  <p>
                    <span className="font-semibold text-hl-mint-ink">
                      {t.studySampleAnswerLabel}:
                    </span>{" "}
                    <span className="text-ink">{q.sample_answer}</span>
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-1.5">
                {(q.options ?? []).map((opt, optIdx) => {
                  const isRight =
                    q.type === "multiple"
                      ? (q.answer_indices ?? []).includes(optIdx)
                      : optIdx === q.answer_idx;
                  const isPicked =
                    q.type === "multiple"
                      ? Array.isArray(userAns) && userAns.includes(optIdx)
                      : userAns === optIdx;
                  let tone = "border-line bg-canvas/60 text-muted opacity-80";
                  if (isRight) {
                    tone = "border-hl-mint-line bg-hl-mint text-hl-mint-ink font-semibold";
                  } else if (isPicked) {
                    tone = "border-danger-line bg-danger-soft text-danger font-medium";
                  }
                  return (
                    <div
                      key={optIdx}
                      className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${tone}`}
                    >
                      <span className="font-mono font-bold">
                        {String.fromCharCode(65 + optIdx)}.
                      </span>
                      <span>{opt}</span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-3 rounded-xl border border-dashed border-line bg-paper-alt/80 px-3.5 py-2.5 text-xs leading-relaxed text-muted">
              <span className="font-semibold text-ink">{t.explanation}:</span> {q.explanation}
            </div>
          </div>
        );
      })}
    </div>
  );
}
