"use client";

import { useState } from "react";
import { Check, CheckCircle2, ExternalLink, RotateCcw, XCircle } from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import {
  gradeStudyQuestion,
  type UnifiedStudyQuestion,
} from "@/lib/study-exam";
import type { ExamAnswerValue } from "@/lib/types";

interface StudyQuestionListProps {
  questions: UnifiedStudyQuestion[];
}

export function StudyQuestionList({ questions }: StudyQuestionListProps) {
  const { t } = usePreferences();
  const [answers, setAnswers] = useState<Record<number, ExamAnswerValue>>({});
  const [checked, setChecked] = useState<Record<number, boolean>>({});

  const checkedCount = Object.values(checked).filter(Boolean).length;
  const correctCount = questions.reduce(
    (sum, q, idx) => sum + (checked[idx] && gradeStudyQuestion(q, answers[idx]) ? 1 : 0),
    0,
  );

  const typeLabel = (q: UnifiedStudyQuestion) => {
    if (q.type === "multiple") return t.studyTypeMultiple;
    if (q.type === "short") return t.studyTypeShort;
    return t.studyTypeSingle;
  };

  const handleToggleMulti = (qIdx: number, optIdx: number) => {
    if (checked[qIdx]) return;
    setAnswers((prev) => {
      const current = Array.isArray(prev[qIdx]) ? (prev[qIdx] as number[]) : [];
      const exists = current.includes(optIdx);
      const next = exists
        ? current.filter((v) => v !== optIdx)
        : [...current, optIdx].sort((a, b) => a - b);
      return { ...prev, [qIdx]: next };
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-xs">
        <span className="font-semibold text-ink">
          {checkedCount > 0
            ? t.localScore(correctCount, questions.length)
            : t.questions(questions.length)}
        </span>
        {checkedCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setAnswers({});
              setChecked({});
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-paper-alt px-2.5 py-1 font-semibold text-muted transition hover:text-ink"
          >
            <RotateCcw aria-hidden="true" className="h-3 w-3" />
            <span>{t.studyResetPractice}</span>
          </button>
        )}
      </div>

      {questions.map((q, qIdx) => {
        const isChecked = Boolean(checked[qIdx]);
        const userAns = answers[qIdx];
        const isCorrect = isChecked ? gradeStudyQuestion(q, userAns) : false;

        return (
          <div key={qIdx} className="paper-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-[10px] font-bold text-subtle">
                    #{qIdx + 1}
                  </span>
                  <span className="rounded-full border border-hl-yellow-line bg-hl-yellow/75 px-2 py-0.5 text-[10px] font-semibold text-hl-yellow-ink">
                    {typeLabel(q)}
                  </span>
                  {isChecked && (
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
                  )}
                </div>
                <p className="text-sm font-semibold leading-relaxed text-ink">{q.question}</p>
                {q.type === "multiple" && !isChecked && (
                  <p className="text-[11px] text-subtle">{t.studySelectAllApply}</p>
                )}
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

            {/* Single choice */}
            {q.type === "single" && (
              <div className="mt-3.5 grid grid-cols-1 gap-2">
                {(q.options ?? []).map((opt, optIdx) => {
                  const picked = userAns === optIdx;
                  const right = optIdx === q.answer_idx;
                  let tone =
                    "border-line bg-canvas text-ink hover:border-line-strong hover:bg-paper-alt";
                  if (isChecked) {
                    if (right) {
                      tone = "border-hl-mint-line bg-hl-mint text-hl-mint-ink font-semibold";
                    } else if (picked) {
                      tone = "border-danger-line bg-danger-soft text-danger font-medium";
                    } else {
                      tone = "border-line bg-canvas/60 text-muted opacity-80";
                    }
                  }
                  return (
                    <button
                      key={optIdx}
                      type="button"
                      disabled={isChecked}
                      onClick={() => {
                        setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }));
                        setChecked((prev) => ({ ...prev, [qIdx]: true }));
                      }}
                      className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${tone}`}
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

            {/* Multiple select */}
            {q.type === "multiple" && (
              <div className="mt-3.5 space-y-2.5">
                <div className="grid grid-cols-1 gap-2">
                  {(q.options ?? []).map((opt, optIdx) => {
                    const selectedArr = Array.isArray(userAns) ? userAns : [];
                    const picked = selectedArr.includes(optIdx);
                    const right = (q.answer_indices ?? []).includes(optIdx);
                    let tone = picked
                      ? "border-hl-sky-line bg-hl-sky/80 text-hl-sky-ink font-medium"
                      : "border-line bg-canvas text-ink hover:border-line-strong hover:bg-paper-alt";
                    if (isChecked) {
                      if (right) {
                        tone = "border-hl-mint-line bg-hl-mint text-hl-mint-ink font-semibold";
                      } else if (picked) {
                        tone = "border-danger-line bg-danger-soft text-danger font-medium";
                      } else {
                        tone = "border-line bg-canvas/60 text-muted opacity-80";
                      }
                    }
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={isChecked}
                        aria-pressed={picked}
                        onClick={() => handleToggleMulti(qIdx, optIdx)}
                        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${tone}`}
                      >
                        <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-current/30">
                          {picked ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : null}
                        </span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
                {!isChecked && (
                  <button
                    type="button"
                    disabled={!Array.isArray(userAns) || userAns.length === 0}
                    onClick={() => setChecked((prev) => ({ ...prev, [qIdx]: true }))}
                    className="inline-flex min-h-8 items-center rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-45"
                  >
                    {t.studyCheckAnswer}
                  </button>
                )}
              </div>
            )}

            {/* Short answer */}
            {q.type === "short" && (
              <div className="mt-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    disabled={isChecked}
                    value={typeof userAns === "string" ? userAns : ""}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [qIdx]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        !isChecked &&
                        typeof userAns === "string" &&
                        userAns.trim()
                      ) {
                        e.preventDefault();
                        setChecked((prev) => ({ ...prev, [qIdx]: true }));
                      }
                    }}
                    placeholder={t.studyShortPlaceholder}
                    className="min-w-[220px] flex-1 rounded-xl border border-line-strong bg-canvas px-3 py-2 text-xs text-ink placeholder:text-subtle focus:border-accent disabled:opacity-75"
                  />
                  {!isChecked && (
                    <button
                      type="button"
                      disabled={typeof userAns !== "string" || !userAns.trim()}
                      onClick={() => setChecked((prev) => ({ ...prev, [qIdx]: true }))}
                      className="inline-flex min-h-9 items-center rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-45"
                    >
                      {t.studyCheckAnswer}
                    </button>
                  )}
                </div>
                {isChecked && q.sample_answer && (
                  <p className="text-xs text-ink">
                    <span className="font-semibold text-hl-mint-ink">
                      {t.studySampleAnswerLabel}:
                    </span>{" "}
                    {q.sample_answer}
                  </p>
                )}
              </div>
            )}

            {/* Concise explanation */}
            {isChecked && (
              <div className="mt-3 rounded-xl border border-dashed border-line bg-paper-alt/80 px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                <span className="font-semibold text-ink">{t.explanation}:</span> {q.explanation}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
