"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { StudyExamSession, type ExamCompletionPayload } from "@/components/StudyExamSession";
import { StudyQuestionList } from "@/components/StudyQuestionList";
import { getErrorText, type ErrorMessage } from "@/lib/api";
import {
  buildFlashcardExamQuestions,
  shortSourceFileName,
  type UnifiedFlashcard,
  type UnifiedStudyQuestion,
} from "@/lib/study-exam";
import type { FolderStudyPackResponse, QuestionType } from "@/lib/types";

export interface FolderStudyGenerateOptions {
  target: "flashcards" | "questions";
  flashcard_count: number;
  question_count: number;
  question_types: QuestionType[];
  force: boolean;
}

interface FolderStudyPackViewProps {
  pack: FolderStudyPackResponse | null;
  selectedCount: number;
  loadingTarget: "flashcards" | "questions" | null;
  error: ErrorMessage | "";
  initialSubTab?: "flashcards" | "questions";
  onGenerate: (options: FolderStudyGenerateOptions) => void;
  onJumpToSource: (documentId: string, page: number) => void;
  onRecordExam: (payload: {
    mode: "flashcards_exam" | "questions";
    score: number;
    total: number;
  }) => Promise<boolean>;
}

const CARD_COUNT_PRESETS = [5, 10, 15, 20] as const;
const QUESTION_COUNT_PRESETS = [5, 10, 15] as const;

export function FolderStudyPackView({
  pack,
  selectedCount,
  loadingTarget,
  error,
  initialSubTab = "flashcards",
  onGenerate,
  onJumpToSource,
  onRecordExam,
}: FolderStudyPackViewProps) {
  const { locale, t } = usePreferences();
  const [activeTab, setActiveTab] = useState<"flashcards" | "questions">(initialSubTab);
  const [cardCount, setCardCount] = useState<number>(10);
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [questionTypes, setQuestionTypes] = useState<QuestionType[]>([
    "single",
    "multiple",
    "short",
  ]);

  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [cardFilter, setCardFilter] = useState<"all" | "review">("all");
  const [cardStatus, setCardStatus] = useState<Record<number, "mastered" | "review">>({});

  const [examMode, setExamMode] = useState<"flashcards" | "questions" | null>(null);
  const [examSessionQuestions, setExamSessionQuestions] = useState<UnifiedStudyQuestion[]>([]);

  const flashcards = useMemo(() => pack?.flashcards ?? [], [pack?.flashcards]);
  const quizzes = useMemo(() => pack?.quizzes ?? [], [pack?.quizzes]);
  const isGenerating = loadingTarget !== null;

  const toggleQuestionType = (type: QuestionType) => {
    setQuestionTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length <= 1) return prev;
        return prev.filter((item) => item !== type);
      }
      return [...prev, type];
    });
  };

  const unifiedFlashcards: UnifiedFlashcard[] = useMemo(
    () =>
      flashcards.map((fc) => ({
        q: fc.q,
        a: fc.a,
        sourceLabel: t.multiStudyViewSource(
          shortSourceFileName(fc.citation.document_title),
          fc.citation.page,
        ),
        jump: () => onJumpToSource(fc.citation.document_id, fc.citation.page),
      })),
    [flashcards, onJumpToSource, t],
  );

  const unifiedQuestions: UnifiedStudyQuestion[] = useMemo(
    () =>
      quizzes.map((q) => ({
        type: q.type ?? "single",
        question: q.question,
        options: q.options,
        answer_idx: q.answer_idx,
        answer_indices: q.answer_indices,
        sample_answer: q.sample_answer,
        accepted_answers: q.accepted_answers,
        explanation: q.explanation,
        sourceLabel: t.multiStudyViewSource(
          shortSourceFileName(q.citation.document_title),
          q.citation.page,
        ),
        jump: () => onJumpToSource(q.citation.document_id, q.citation.page),
      })),
    [quizzes, onJumpToSource, t],
  );

  const triggerGenerate = (target: "flashcards" | "questions") => {
    setExamMode(null);
    if (target === "flashcards") {
      setCardIdx(0);
      setFlipped(false);
      setCardFilter("all");
      setCardStatus({});
    }
    onGenerate({
      target,
      flashcard_count: cardCount,
      question_count: questionCount,
      question_types: questionTypes,
      force: target === "flashcards" ? flashcards.length > 0 : quizzes.length > 0,
    });
  };

  const openFlashcardsExam = () => {
    if (unifiedFlashcards.length < 4) return;
    setExamSessionQuestions(buildFlashcardExamQuestions(unifiedFlashcards));
    setExamMode("flashcards");
  };

  const openQuestionsExam = () => {
    if (unifiedQuestions.length < 1) return;
    setExamSessionQuestions(unifiedQuestions);
    setExamMode("questions");
  };

  const handleExamComplete = async (payload: ExamCompletionPayload): Promise<boolean> => {
    return onRecordExam({
      mode: examMode === "flashcards" ? "flashcards_exam" : "questions",
      score: payload.score,
      total: payload.total,
    });
  };

  const filteredCardIndices = flashcards
    .map((_, idx) => idx)
    .filter((idx) => (cardFilter === "review" ? cardStatus[idx] !== "mastered" : true));
  const safeCardPos =
    filteredCardIndices.length > 0
      ? Math.max(0, Math.min(cardIdx, filteredCardIndices.length - 1))
      : 0;
  const activeCardIndex = filteredCardIndices[safeCardPos] ?? 0;
  const activeCard = flashcards[activeCardIndex] ?? null;
  const masteredCount = flashcards.filter((_, idx) => cardStatus[idx] === "mastered").length;

  return (
    <div className="flex flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-8 sm:py-6">
      <div className="mx-auto w-full max-w-4xl space-y-4">
        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger"
          >
            <span>{getErrorText(error, t)}</span>
            <button
              type="button"
              onClick={() => triggerGenerate(activeTab)}
              className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              {t.retry}
            </button>
          </div>
        )}

        {pack?.ai_fallback && pack.fallback_reason && (
          <div className="rounded-xl border border-warning-line bg-warning-soft px-4 py-2.5 text-xs font-medium text-warning">
            {pack.fallback_reason}
          </div>
        )}

        {examMode ? (
          <StudyExamSession
            sourceKind={examMode}
            questions={examSessionQuestions}
            onClose={() => setExamMode(null)}
            onRebuildQuestions={
              examMode === "flashcards"
                ? () => buildFlashcardExamQuestions(unifiedFlashcards)
                : () => unifiedQuestions
            }
            onComplete={handleExamComplete}
          />
        ) : (
          <>
            {/* 2 Independent Sub-tabs */}
            <div
              role="tablist"
              className="flex flex-wrap items-center gap-2 border-b border-line pb-3"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "flashcards"}
                onClick={() => setActiveTab("flashcards")}
                className={`inline-flex min-h-9 items-center gap-2 rounded-xl border px-4 py-1.5 text-xs font-semibold transition ${
                  activeTab === "flashcards"
                    ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-2xs"
                    : "border-line bg-surface text-muted hover:text-ink"
                }`}
              >
                <span>{t.studyTabFlashcards}</span>
                <span className="rounded-full bg-surface/80 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                  {flashcards.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "questions"}
                onClick={() => setActiveTab("questions")}
                className={`inline-flex min-h-9 items-center gap-2 rounded-xl border px-4 py-1.5 text-xs font-semibold transition ${
                  activeTab === "questions"
                    ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                    : "border-line bg-surface text-muted hover:text-ink"
                }`}
              >
                <span>{t.studyTabQuestions}</span>
                <span className="rounded-full bg-surface/80 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                  {quizzes.length}
                </span>
              </button>
            </div>

            {/* SUB-TAB 1: FLASHCARDS */}
            {activeTab === "flashcards" && (
              <div className="space-y-4">
                <div className="paper-card flex flex-wrap items-center justify-between gap-3 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-muted">
                      {t.studyCardCountLabel}:
                    </span>
                    <div className="inline-flex rounded-xl border border-line bg-paper-alt p-0.5">
                      {CARD_COUNT_PRESETS.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setCardCount(n)}
                          className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition ${
                            cardCount === n
                              ? "bg-hl-mint text-hl-mint-ink shadow-2xs"
                              : "text-muted hover:text-ink"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={isGenerating}
                      onClick={() => triggerGenerate("flashcards")}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {flashcards.length > 0 ? (
                        <RefreshCw
                          aria-hidden="true"
                          className={`h-3.5 w-3.5 ${
                            loadingTarget === "flashcards" ? "animate-spin" : ""
                          }`}
                        />
                      ) : (
                        <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {loadingTarget === "flashcards"
                          ? t.generating
                          : flashcards.length > 0
                            ? t.studyRegenerateCards
                            : t.studyGenerateCards}
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      disabled={flashcards.length < 4 || isGenerating}
                      onClick={openFlashcardsExam}
                      title={flashcards.length < 4 ? t.studyExamNeedFourCards : undefined}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-hl-mint-line bg-hl-mint px-3.5 py-1.5 text-xs font-semibold text-hl-mint-ink transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{t.studyStartExam}</span>
                    </button>
                    {flashcards.length > 0 && flashcards.length < 4 && (
                      <span className="text-[11px] text-subtle">{t.studyExamNeedFourCards}</span>
                    )}
                  </div>
                </div>

                {flashcards.length === 0 ? (
                  <div className="sticky-note mx-auto mt-4 max-w-md p-7 text-center">
                    <WashiTape variant="mint" className="-top-2.5 left-1/2 -translate-x-1/2" />
                    <p className="font-display text-2xl tracking-wide text-ink">
                      {t.studyTabFlashcards}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted">
                      {t.multiStudyPackEmpty(selectedCount)}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="inline-flex rounded-xl border border-line bg-paper-alt p-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCardFilter("all");
                            setCardIdx(0);
                            setFlipped(false);
                          }}
                          className={`rounded-lg px-3 py-1 font-semibold transition ${
                            cardFilter === "all"
                              ? "bg-surface text-ink shadow-2xs"
                              : "text-muted hover:text-ink"
                          }`}
                        >
                          {t.allCards} ({flashcards.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCardFilter("review");
                            setCardIdx(0);
                            setFlipped(false);
                          }}
                          className={`rounded-lg px-3 py-1 font-semibold transition ${
                            cardFilter === "review"
                              ? "bg-surface text-ink shadow-2xs"
                              : "text-muted hover:text-ink"
                          }`}
                        >
                          {t.needsReviewFilter} ({flashcards.length - masteredCount})
                        </button>
                      </div>
                      <span className="font-mono text-[11px] text-subtle">
                        {t.mastered}: {masteredCount}/{flashcards.length}
                      </span>
                    </div>

                    {activeCard ? (
                      <div className="paper-card p-6 sm:p-8">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="rounded-full border border-line bg-paper-alt px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted">
                            {safeCardPos + 1} / {filteredCardIndices.length}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToSource(
                                activeCard.citation.document_id,
                                activeCard.citation.page,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky px-2.5 py-1 font-mono text-[11px] font-semibold text-hl-sky-ink transition hover:brightness-95"
                          >
                            <BookOpen aria-hidden="true" className="h-3 w-3" />
                            <span>
                              {t.multiStudyViewSource(
                                shortSourceFileName(activeCard.citation.document_title),
                                activeCard.citation.page,
                              )}
                            </span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setFlipped((f) => !f)}
                          className="flex min-h-[190px] w-full flex-col justify-between rounded-2xl border border-dashed border-line-strong bg-canvas/80 p-6 text-left transition hover:border-accent"
                        >
                          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-subtle">
                            {flipped ? t.answerFlip : t.questionFlip}
                          </span>
                          <p className="my-4 text-base font-medium leading-relaxed text-ink">
                            {flipped ? activeCard.a : activeCard.q}
                          </p>
                          <span className="text-[11px] text-subtle">
                            {flipped ? t.answerFlip : t.questionFlip}
                          </span>
                        </button>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={filteredCardIndices.length <= 1}
                              onClick={() => {
                                setCardIdx(
                                  (prev) =>
                                    (prev - 1 + filteredCardIndices.length) %
                                    filteredCardIndices.length,
                                );
                                setFlipped(false);
                              }}
                              className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-paper-alt px-3 text-xs font-semibold text-ink transition hover:bg-inset disabled:opacity-45"
                            >
                              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                              <span>{t.previous}</span>
                            </button>
                            <button
                              type="button"
                              disabled={filteredCardIndices.length <= 1}
                              onClick={() => {
                                setCardIdx((prev) => (prev + 1) % filteredCardIndices.length);
                                setFlipped(false);
                              }}
                              className="inline-flex h-9 items-center gap-1 rounded-xl border border-line bg-paper-alt px-3 text-xs font-semibold text-ink transition hover:bg-inset disabled:opacity-45"
                            >
                              <span>{t.next}</span>
                              <ChevronRight aria-hidden="true" className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setCardStatus((prev) => ({
                                  ...prev,
                                  [activeCardIndex]: "review",
                                }))
                              }
                              className={`inline-flex h-9 items-center rounded-xl border px-3 text-xs font-semibold transition ${
                                cardStatus[activeCardIndex] === "review"
                                  ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                                  : "border-line bg-paper-alt text-muted hover:text-ink"
                              }`}
                            >
                              {t.review}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setCardStatus((prev) => ({
                                  ...prev,
                                  [activeCardIndex]: "mastered",
                                }))
                              }
                              className={`inline-flex h-9 items-center gap-1 rounded-xl border px-3 text-xs font-semibold transition ${
                                cardStatus[activeCardIndex] === "mastered"
                                  ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                                  : "border-line bg-paper-alt text-muted hover:text-ink"
                              }`}
                            >
                              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>{t.mastered}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="paper-card p-6 text-center text-sm text-muted">
                        {locale === "vi"
                          ? "Bạn đã đánh dấu thuộc hết thẻ nhớ trong phiên này!"
                          : "You marked every flashcard as mastered in this session!"}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SUB-TAB 2: REVIEW QUESTIONS */}
            {activeTab === "questions" && (
              <div className="space-y-4">
                <div className="paper-card space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-muted">
                        {t.studyQuestionCountLabel}:
                      </span>
                      <div className="inline-flex rounded-xl border border-line bg-paper-alt p-0.5">
                        {QUESTION_COUNT_PRESETS.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setQuestionCount(n)}
                            className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition ${
                              questionCount === n
                                ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                                : "text-muted hover:text-ink"
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={isGenerating}
                        onClick={() => triggerGenerate("questions")}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                      >
                        {quizzes.length > 0 ? (
                          <RefreshCw
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 ${
                              loadingTarget === "questions" ? "animate-spin" : ""
                            }`}
                          />
                        ) : (
                          <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {loadingTarget === "questions"
                            ? t.generating
                            : quizzes.length > 0
                              ? t.studyRegenerateQuestions
                              : t.studyGenerateQuestions}
                        </span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={quizzes.length < 1 || isGenerating}
                      onClick={openQuestionsExam}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-hl-mint-line bg-hl-mint px-3.5 py-1.5 text-xs font-semibold text-hl-mint-ink transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{t.studyStartExam}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-2.5 text-xs">
                    <span className="font-semibold text-muted">
                      {t.studyQuestionTypesLabel}:
                    </span>
                    {(
                      [
                        { id: "single", label: t.studyTypeSingle },
                        { id: "multiple", label: t.studyTypeMultiple },
                        { id: "short", label: t.studyTypeShort },
                      ] as const
                    ).map((item) => {
                      const checked = questionTypes.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                            checked
                              ? "border-hl-yellow-line bg-hl-yellow/80 text-hl-yellow-ink"
                              : "border-line bg-paper-alt text-muted hover:text-ink"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleQuestionType(item.id)}
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>{item.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {quizzes.length === 0 ? (
                  <div className="sticky-note mx-auto mt-4 max-w-md p-7 text-center">
                    <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
                    <p className="font-display text-2xl tracking-wide text-ink">
                      {t.studyTabQuestions}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted">
                      {t.studyQuestionsEmpty}
                    </p>
                  </div>
                ) : (
                  <StudyQuestionList
                    key={`folder-q-${quizzes.length}`}
                    questions={unifiedQuestions}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
