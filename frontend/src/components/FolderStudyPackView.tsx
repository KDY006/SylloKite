"use client";

import { useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Layers,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { MarkdownSummary } from "@/components/MarkdownSummary";
import { usePreferences } from "@/components/Preferences";
import { getErrorText, type ErrorMessage } from "@/lib/api";
import type { FolderStudyPackResponse, FolderStudySource } from "@/lib/types";

interface FolderStudyPackViewProps {
  pack: FolderStudyPackResponse | null;
  sources: FolderStudySource[];
  selectedCount: number;
  loading: boolean;
  error: ErrorMessage | "";
  onGenerate: (force?: boolean) => void;
  onJumpToSource: (documentId: string, page: number) => void;
}

type MultiPackTab = "summary" | "flashcards" | "quiz";
type CardFilter = "all" | "review";

function shortFileName(title: string, maxLen = 22): string {
  const clean = title.replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function FolderStudyPackView({
  pack,
  sources,
  selectedCount,
  loading,
  error,
  onGenerate,
  onJumpToSource,
}: FolderStudyPackViewProps) {
  const { locale, t } = usePreferences();
  const [tab, setTab] = useState<MultiPackTab>("flashcards");
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [cardFilter, setCardFilter] = useState<CardFilter>("all");
  const [cardStatus, setCardStatus] = useState<Record<number, "mastered" | "review">>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  const handleSelectDocPage = (docIndex: number, page: number) => {
    const src = sources.find((s) => s.index === docIndex);
    if (src) {
      onJumpToSource(src.document_id, page);
    }
  };

  if (loading && !pack) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div
          role="status"
          className="paper-card mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-12 text-center"
        >
          <Layers className="h-8 w-8 animate-pulse text-hl-mint-ink" />
          <p className="text-sm font-medium text-muted">{t.multiStudyPackLoading}</p>
        </div>
      </div>
    );
  }

  if (!pack) {
    return (
      <div className="flex flex-1 items-start justify-center overflow-y-auto p-6">
        <div className="w-full max-w-md space-y-4">
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger"
            >
              <span>{getErrorText(error, t)}</span>
              <button
                type="button"
                onClick={() => onGenerate(false)}
                className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
              >
                <RotateCcw aria-hidden="true" className="h-3 w-3" />
                {t.retry}
              </button>
            </div>
          )}

          <div className="sticky-note mx-auto mt-4 p-7 text-center">
            <WashiTape variant="mint" className="-top-2.5 left-1/2 -translate-x-1/2" />
            <Layers aria-hidden="true" className="mx-auto h-8 w-8 text-hl-mint-ink" />
            <p className="mt-2.5 font-display text-2xl tracking-wide text-ink">
              {t.aiTabStudyPack}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              {t.multiStudyPackEmpty(selectedCount)}
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={() => onGenerate(false)}
              className="mt-5 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
            >
              <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t.multiStudyGenerate}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const flashcards = pack.flashcards ?? [];
  const quizzes = pack.quizzes ?? [];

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

  const answeredCount = Object.keys(quizAnswers).length;
  const correctCount = quizzes.reduce(
    (sum, q, idx) => sum + (quizAnswers[idx] === q.answer_idx ? 1 : 0),
    0,
  );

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
              onClick={() => onGenerate(true)}
              className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              {t.retry}
            </button>
          </div>
        )}

        {pack.ai_fallback && pack.fallback_reason && (
          <div className="rounded-xl border border-warning-line bg-warning-soft px-4 py-2.5 text-xs font-medium text-warning">
            {pack.fallback_reason}
          </div>
        )}

        {/* Pack Header Card */}
        <div className="paper-card relative p-5">
          <WashiTape variant="mint" className="-top-2.5 right-8 rotate-2" />
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-2xl tracking-wide text-ink">{pack.title}</h2>
              <p className="mt-1 text-xs text-muted">
                {`${t.flashcards} (${flashcards.length})`} · {t.questions(quizzes.length)}
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => onGenerate(true)}
              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl border border-hl-mint-line bg-hl-mint px-3 py-1.5 text-xs font-semibold text-hl-mint-ink transition hover:brightness-95 disabled:opacity-50"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              <span>{loading ? t.generating : t.multiStudyRegenerate}</span>
            </button>
          </div>

          {/* Sub-tabs */}
          <div
            role="tablist"
            className="mt-4 flex flex-wrap gap-1.5 border-t border-dashed border-line pt-3"
          >
            {(
              [
                { id: "summary", label: t.summary },
                { id: "flashcards", label: `${t.flashcards} (${flashcards.length})` },
                { id: "quiz", label: `${t.quickQuiz} (${quizzes.length})` },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(item.id)}
                  className={`min-h-8 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "border border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-2xs"
                      : "border border-line bg-paper-alt text-muted hover:text-ink"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-tab 1: Summary */}
        {tab === "summary" && (
          <article className="paper-card p-6 sm:p-7">
            <MarkdownSummary
              content={pack.summary}
              sources={sources}
              onSelectDocPage={handleSelectDocPage}
            />
            {sources.length > 0 && (
              <div className="mt-5 border-t border-dashed border-line pt-3.5">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">
                  {t.multiStudySourcesHeading}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {sources.map((src) => (
                    <button
                      key={src.document_id}
                      type="button"
                      onClick={() => onJumpToSource(src.document_id, 1)}
                      className="inline-flex items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky/75 px-2.5 py-1 text-[11px] font-semibold text-hl-sky-ink transition hover:brightness-95"
                    >
                      <span className="font-mono">[{src.index}]</span>
                      <span className="max-w-[200px] truncate">{src.document_title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </article>
        )}

        {/* Sub-tab 2: Flashcards */}
        {tab === "flashcards" && (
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
                        shortFileName(activeCard.citation.document_title),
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
                        setCardStatus((prev) => ({ ...prev, [activeCardIndex]: "review" }))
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
                        setCardStatus((prev) => ({ ...prev, [activeCardIndex]: "mastered" }))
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

        {/* Sub-tab 3: Quizzes */}
        {tab === "quiz" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-xs">
              <span className="font-semibold text-ink">
                {answeredCount > 0
                  ? t.localScore(correctCount, quizzes.length)
                  : t.questions(quizzes.length)}
              </span>
              {answeredCount > 0 && (
                <button
                  type="button"
                  onClick={() => setQuizAnswers({})}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-paper-alt px-2.5 py-1 font-semibold text-muted transition hover:text-ink"
                >
                  <RotateCcw aria-hidden="true" className="h-3 w-3" />
                  <span>{t.retakeQuiz}</span>
                </button>
              )}
            </div>

            {quizzes.map((q, qIdx) => {
              const picked = quizAnswers[qIdx];
              const isAnswered = typeof picked === "number";
              return (
                <div key={qIdx} className="paper-card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-sm font-semibold leading-relaxed text-ink">
                      <span className="mr-1.5 font-mono text-xs text-subtle">
                        {qIdx + 1}.
                      </span>
                      {q.question}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToSource(q.citation.document_id, q.citation.page)
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky px-2.5 py-1 font-mono text-[11px] font-semibold text-hl-sky-ink transition hover:brightness-95"
                    >
                      <ExternalLink aria-hidden="true" className="h-3 w-3" />
                      <span>
                        {t.multiStudyViewSource(
                          shortFileName(q.citation.document_title),
                          q.citation.page,
                        )}
                      </span>
                    </button>
                  </div>

                  <div className="mt-3.5 grid grid-cols-1 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = optIdx === q.answer_idx;
                      const isPicked = picked === optIdx;
                      let optionTone =
                        "border-line bg-canvas text-ink hover:border-line-strong hover:bg-paper-alt";
                      if (isAnswered) {
                        if (isCorrect) {
                          optionTone =
                            "border-hl-mint-line bg-hl-mint text-hl-mint-ink font-semibold";
                        } else if (isPicked) {
                          optionTone =
                            "border-danger-line bg-danger-soft text-danger font-medium";
                        } else {
                          optionTone = "border-line bg-canvas/60 text-muted opacity-80";
                        }
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() =>
                            setQuizAnswers((prev) =>
                              typeof prev[qIdx] === "number"
                                ? prev
                                : { ...prev, [qIdx]: optIdx },
                            )
                          }
                          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs leading-relaxed transition ${optionTone}`}
                        >
                          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-current/25 font-mono text-[11px] font-bold">
                            {String.fromCharCode(65 + optIdx)}
                          </span>
                          <span>{opt}</span>
                        </button>
                      );
                    })}
                  </div>

                  {isAnswered && (
                    <div className="mt-3 rounded-xl border border-dashed border-line bg-paper-alt/80 px-3.5 py-2.5 text-xs leading-relaxed text-muted">
                      <span className="font-semibold text-ink">{t.explanation}:</span>{" "}
                      {q.explanation}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
