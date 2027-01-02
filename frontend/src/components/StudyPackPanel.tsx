"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Layers,
  Printer,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAccountId } from "@/components/AccountNav";
import { HandCheckIcon, PaperclipIcon, WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { StudyExamSession, type ExamCompletionPayload } from "@/components/StudyExamSession";
import { StudyQuestionList } from "@/components/StudyQuestionList";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import {
  deleteStudyPack,
  fetchProgress,
  generateStudyPack,
  getApiError,
  getErrorText,
  saveProgress,
  saveQuiz,
  setPackSharing,
  type ErrorMessage,
} from "@/lib/api";
import { exportFlashcardsCsv } from "@/lib/export";
import {
  buildFlashcardExamQuestions,
  type UnifiedFlashcard,
  type UnifiedStudyQuestion,
} from "@/lib/study-exam";
import type {
  CardProgress,
  Citation,
  QuestionType,
  StudyPack,
  TocEntry,
} from "@/lib/types";

interface StudyPackPanelProps {
  documentId: string;
  documentTitle?: string;
  pageCount: number;
  tocJson: TocEntry[];
  initialPack?: StudyPack | null;
  initialCard?: number;
  initialSubTab?: "flashcards" | "questions";
  readOnly?: boolean;
  buildNotificationHref?: (subTab: "flashcards" | "questions") => string | undefined;
  onSelectCitation: (citation: Citation) => void;
  onSelectPage?: (page: number) => void;
}

const SINGLE_PAGE_TITLE_RE = /^(?:slide|page|trang)\s*#?\d+\b/i;
const CARD_COUNT_PRESETS = [5, 10, 15, 20] as const;
const QUESTION_COUNT_PRESETS = [5, 10, 15] as const;

function extractMajorChapters(
  tocJson: TocEntry[],
  pageCount: number,
): Array<{ title: string; startPage: number; endPage: number }> {
  if (!tocJson.length || pageCount <= 0) return [];
  const topLevel = tocJson
    .filter(
      (entry) =>
        entry.level <= 1 &&
        entry.title.trim() &&
        !SINGLE_PAGE_TITLE_RE.test(entry.title.trim()),
    )
    .sort((a, b) => a.page - b.page);

  const unique: TocEntry[] = [];
  for (const entry of topLevel) {
    if (!unique.length || unique[unique.length - 1].page !== entry.page) {
      unique.push(entry);
    }
  }
  if (unique.length < 2) return [];
  let totalSpan = 0;
  for (let i = 0; i < unique.length; i++) {
    const nextStart = i + 1 < unique.length ? unique[i + 1].page : pageCount + 1;
    totalSpan += Math.max(1, nextStart - unique[i].page);
  }
  if (totalSpan / unique.length < 3) return [];

  return unique.slice(0, 4).map((entry, idx) => {
    const nextPage = idx + 1 < unique.length ? unique[idx + 1].page - 1 : pageCount;
    const boundedEnd = Math.min(
      pageCount,
      Math.max(entry.page, Math.min(nextPage, entry.page + 39)),
    );
    return {
      title: entry.title.trim(),
      startPage: entry.page,
      endPage: boundedEnd,
    };
  });
}

export function StudyPackPanel({
  documentId,
  documentTitle,
  pageCount,
  tocJson,
  initialPack = null,
  initialCard = 0,
  initialSubTab = "flashcards",
  readOnly = false,
  buildNotificationHref,
  onSelectCitation,
}: StudyPackPanelProps) {
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const accountId = useAccountId();
  const copy = accountCopy[locale];
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [generatedPack, setGeneratedPack] = useState<StudyPack | null>(initialPack);
  const pack = readOnly ? initialPack : generatedPack;

  const wholeDocEnd = Math.min(Math.max(1, pageCount || 1), 40);
  const [startPage, setStartPage] = useState(initialPack?.start_page ?? 1);
  const [endPage, setEndPage] = useState(
    initialPack?.end_page ? Math.min(pageCount || initialPack.end_page, initialPack.end_page) : wholeDocEnd,
  );

  const [activeTab, setActiveTab] = useState<"flashcards" | "questions">(initialSubTab);
  const [cardCount, setCardCount] = useState<number>(10);
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [questionTypes, setQuestionTypes] = useState<QuestionType[]>([
    "single",
    "multiple",
    "short",
  ]);

  const [loadingTarget, setLoadingTarget] = useState<"flashcards" | "questions" | null>(null);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [copied, setCopied] = useState(false);

  const [cardIdx, setCardIdx] = useState(initialCard);
  const [cardFilter, setCardFilter] = useState<"all" | "review">("all");
  const [flipped, setFlipped] = useState(false);
  const [mastered, setMastered] = useState<Record<number, "mastered" | "review">>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<"saveFailed" | "visibilityFailed" | null>(null);

  const [examMode, setExamMode] = useState<"flashcards" | "questions" | null>(null);
  const [examSessionQuestions, setExamSessionQuestions] = useState<UnifiedStudyQuestion[]>([]);

  const canSave = Boolean(accountId && !readOnly);
  const packId = pack?.id;
  const canManage = canSave && packId !== "00000000-0000-4000-8000-000000000201";

  useEffect(() => {
    if (!canSave || !packId) return;
    let active = true;
    fetchProgress(packId)
      .then((rows) => {
        if (active) {
          setMastered((current) => ({
            ...Object.fromEntries(rows.map((row) => [row.card_index, row.status])),
            ...current,
          }));
        }
      })
      .catch(() => {
        if (active) setSaveError("saveFailed");
      });
    return () => {
      active = false;
    };
  }, [canSave, packId]);

  const toggleQuestionType = (type: QuestionType) => {
    setQuestionTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length <= 1) return prev; // always keep at least 1 selected
        return prev.filter((item) => item !== type);
      }
      return [...prev, type];
    });
  };

  const handleGenerate = async (target: "flashcards" | "questions", regenerate: boolean) => {
    const label = documentTitle || pack?.title || "PDF";
    const notifyHref =
      buildNotificationHref?.(target) ??
      `/workspace/${encodeURIComponent(documentId)}?mode=pack&tab=${target}`;
    setLoadingTarget(target);
    setError("");
    setSaveError(null);
    setExamMode(null);
    try {
      const result = await generateStudyPack(
        {
          document_id: documentId,
          start_page: startPage,
          end_page: endPage,
          regenerate,
          target,
          flashcard_count: cardCount,
          question_count: questionCount,
          question_types: questionTypes,
        },
        locale,
      );
      if (mountedRef.current) {
        setGeneratedPack(result);
        if (target === "flashcards") {
          setCardIdx(0);
          setCardFilter("all");
          setFlipped(false);
          setMastered({});
        }
      }
      if (target === "flashcards") {
        addNotification({
          type: "document",
          title: copy.notifFlashcardsReadyTitle,
          message: copy.notifFlashcardsSingleBody(result.flashcards.length, label),
          href: notifyHref,
        });
      } else {
        addNotification({
          type: "document",
          title: copy.notifQuestionsReadyTitle,
          message: copy.notifQuestionsSingleBody(result.quizzes.length, label),
          href: notifyHref,
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(getApiError(err, "packError"));
      }
      addNotification({
        type: "warning",
        title: copy.notifAiErrorTitle,
        message: copy.notifAiErrorBody(
          target === "flashcards" ? copy.notifTaskFlashcards : copy.notifTaskQuestions,
          label,
        ),
        href: notifyHref,
      });
    } finally {
      if (mountedRef.current) {
        setLoadingTarget(null);
      }
    }
  };

  const handleCopyShareLink = async () => {
    if (!pack) return;
    const shareUrl = `${window.location.origin}/pack/${pack.id}`;
    setError("");
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("copyError");
    }
  };

  const handleDelete = async () => {
    if (!pack || !canManage || saving) return;
    setError("");
    setSaving(true);
    try {
      await deleteStudyPack(pack.id);
      setGeneratedPack(null);
      setExamMode(null);
    } catch (err) {
      setError(getApiError(err, "deleteError"));
    } finally {
      setSaving(false);
    }
  };

  async function changeSharing() {
    if (!pack || !canManage || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await setPackSharing(pack.id, !pack.is_public);
      setGeneratedPack({ ...pack, is_public: result.is_public });
      setCopied(false);
    } catch {
      setSaveError("visibilityFailed");
    } finally {
      setSaving(false);
    }
  }

  async function markCard(index: number, status: CardProgress["status"]) {
    if (!pack || saving) return;
    setSaveError(null);
    if (canSave) setSaving(true);
    try {
      if (canSave) await saveProgress(pack.id, index, status);
      setMastered((current) => ({ ...current, [index]: status }));
    } catch {
      setSaveError("saveFailed");
    } finally {
      setSaving(false);
    }
  }

  const flashcards = useMemo(() => pack?.flashcards ?? [], [pack?.flashcards]);
  const quizzes = useMemo(() => pack?.quizzes ?? [], [pack?.quizzes]);

  const unifiedFlashcards: UnifiedFlashcard[] = useMemo(
    () =>
      flashcards.map((fc) => ({
        q: fc.q,
        a: fc.a,
        sourceLabel: `${t.viewSource} ${t.pageCitation(fc.page)}`,
        jump: () => onSelectCitation(fc.citation),
      })),
    [flashcards, onSelectCitation, t],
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
        sourceLabel: `${t.viewSource} ${t.pageCitation(q.page)}`,
        jump: () => onSelectCitation(q.citation),
      })),
    [quizzes, onSelectCitation, t],
  );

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
    addNotification({
      type: "quiz",
      title: copy.notifQuizDoneTitle,
      message: copy.notifQuizDoneBody(payload.score, payload.total),
      href: "/history",
    });

    if (!canSave || !pack) return false;
    try {
      if (examMode === "flashcards") {
        await saveQuiz(pack.id, {
          mode: "flashcards_exam",
          score: payload.score,
          total_questions: payload.total,
        });
      } else {
        const sanitized = payload.answers.map((val, idx) => {
          const q = quizzes[idx];
          if (!q) return val;
          const qType = q.type ?? "single";
          if (qType === "single") {
            const maxOpt = Math.max(1, (q.options ?? []).length);
            return typeof val === "number" && val >= 0 && val < maxOpt ? val : 0;
          }
          return val;
        });
        // Only send exact answers array when all single-choice answers are valid; otherwise fall back to score recording
        const hasUnansweredSingle = payload.answers.some(
          (val, idx) => (quizzes[idx]?.type ?? "single") === "single" && val === -1,
        );
        if (hasUnansweredSingle) {
          await saveQuiz(pack.id, {
            mode: "flashcards_exam",
            score: payload.score,
            total_questions: payload.total,
          });
        } else {
          await saveQuiz(pack.id, { mode: "questions", answers: sanitized });
        }
      }
      return true;
    } catch {
      return false;
    }
  };

  const visibleCardIndices = flashcards
    .map((_, idx) => idx)
    .filter((idx) => (cardFilter === "review" ? mastered[idx] === "review" : true));
  const activePos = Math.max(0, Math.min(cardIdx, Math.max(0, visibleCardIndices.length - 1)));
  const actualCardIdx = visibleCardIndices[activePos] ?? 0;
  const activeCard = flashcards[actualCardIdx] ?? null;

  const masteredCount = Object.values(mastered).filter((v) => v === "mastered").length;
  const reviewCount = Object.values(mastered).filter((v) => v === "review").length;

  const isWholeDocSelected = startPage === 1 && endPage === wholeDocEnd;
  const majorChapters = extractMajorChapters(tocJson, pageCount);
  const isGenerating = loadingTarget !== null;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-canvas/70 px-4 py-5 sm:px-8 sm:py-6">
      <div className="mx-auto w-full max-w-4xl space-y-5">
        {/* Top Pack Header & Page Scope (when not readOnly) */}
        {!readOnly ? (
          <div className="no-print paper-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers aria-hidden="true" className="h-4 w-4 text-accent" />
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {pack ? pack.title : t.aiTabStudyPack}
                </h2>
              </div>
              <span className="tabular-nums text-xs text-subtle">{t.packLimit}</span>
            </div>

            {/* Compact Page Range Row */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setStartPage(1);
                  setEndPage(wholeDocEnd);
                }}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  isWholeDocSelected
                    ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-2xs"
                    : "border-line bg-paper-alt text-muted hover:border-line-strong hover:text-ink"
                }`}
              >
                <span>{t.summaryWholeDocument}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-85">
                  (1–{wholeDocEnd})
                </span>
              </button>

              {majorChapters.map((chapter, idx) => {
                const active =
                  startPage === chapter.startPage && endPage === chapter.endPage;
                return (
                  <button
                    key={`${chapter.startPage}-${idx}`}
                    type="button"
                    onClick={() => {
                      setStartPage(chapter.startPage);
                      setEndPage(chapter.endPage);
                    }}
                    className={`inline-flex min-h-8 max-w-[220px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink shadow-2xs"
                        : "border-line bg-paper-alt text-muted hover:border-line-strong hover:text-ink"
                    }`}
                  >
                    <span className="truncate">{chapter.title}</span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-80">
                      ({chapter.startPage}–{chapter.endPage})
                    </span>
                  </button>
                );
              })}

              <div className="ml-auto flex items-center gap-1.5 text-xs">
                <label htmlFor="pack-start-page" className="font-medium text-muted">
                  {t.summaryFromPage}
                </label>
                <input
                  id="pack-start-page"
                  type="number"
                  min={1}
                  max={pageCount}
                  value={startPage}
                  onChange={(e) => setStartPage(Number(e.target.value) || 1)}
                  className="w-16 rounded-lg border border-line-strong bg-canvas px-2 py-1 font-mono text-xs tabular-nums text-ink focus:border-accent"
                />
                <span aria-hidden="true" className="text-subtle">
                  →
                </span>
                <label htmlFor="pack-end-page" className="font-medium text-muted">
                  {t.summaryToPage}
                </label>
                <input
                  id="pack-end-page"
                  type="number"
                  min={1}
                  max={pageCount}
                  value={endPage}
                  onChange={(e) => setEndPage(Number(e.target.value) || pageCount)}
                  className="w-16 rounded-lg border border-line-strong bg-canvas px-2 py-1 font-mono text-xs tabular-nums text-ink focus:border-accent"
                />
              </div>
            </div>

            {/* Utility row (Share / Export / Print / Delete) when pack exists */}
            {pack && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line pt-3">
                <span className="tabular-nums text-xs text-subtle">
                  {t.pageRange(pack.start_page, pack.end_page)}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {pack.is_public && (
                    <button
                      type="button"
                      onClick={handleCopyShareLink}
                      className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-accent-line bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent-hover"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                      {copied ? t.copied : t.copyLink}
                    </button>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={changeSharing}
                      className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted transition hover:text-ink disabled:opacity-50"
                    >
                      {pack.is_public ? copy.unpublish : copy.publish}
                    </button>
                  )}
                  {flashcards.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        exportFlashcardsCsv(pack.title, pack.flashcards, t.pageNumber)
                      }
                      className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted transition hover:text-ink"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Anki .csv</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted transition hover:text-ink"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>{t.print}</span>
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDelete}
                      aria-label={t.deletePack}
                      title={t.deletePack}
                      className="inline-flex min-h-7 items-center justify-center rounded-lg border border-danger-line bg-danger-soft px-2 py-1 text-danger transition hover:brightness-95 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : pack ? (
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-line pb-4">
            <div>
              <h1 className="font-display text-3xl tracking-wide text-ink">{pack.title}</h1>
              <p className="mt-1 tabular-nums text-xs text-subtle">
                {t.pageRange(pack.start_page, pack.end_page)}
                {typeof pack.view_count === "number" ? ` · ${t.views(pack.view_count)}` : ""}
              </p>
            </div>
            <div className="no-print flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent-line bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent-hover"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                {copied ? t.copied : t.copyLink}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted transition hover:text-ink"
              >
                <Printer className="h-3.5 w-3.5" />
                {t.print}
              </button>
            </div>
          </div>
        ) : null}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          >
            {getErrorText(error, t)}
          </p>
        )}
        {saveError && (
          <p
            role="alert"
            className="rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          >
            {copy[saveError]}
          </p>
        )}

        {/* Active Timed Exam Mode */}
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
            {/* 2 Independent Sub-tabs: Flashcards | Review Questions */}
            <div
              role="tablist"
              className="no-print flex flex-wrap items-center gap-2 border-b border-line pb-3"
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
                <div className="no-print paper-card flex flex-wrap items-center justify-between gap-3 p-4">
                  {!readOnly ? (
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
                        onClick={() =>
                          void handleGenerate("flashcards", flashcards.length > 0)
                        }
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
                  ) : (
                    <span className="text-xs font-semibold text-muted">
                      {t.studyTabFlashcards} ({flashcards.length})
                    </span>
                  )}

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
                  <div className="sticky-note mx-auto mt-4 max-w-md p-6 text-center">
                    <WashiTape variant="mint" className="-top-2.5 left-1/2 -translate-x-1/2" />
                    <p className="font-display text-xl text-ink">{t.studyTabFlashcards}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted">
                      {t.studyFlashcardsEmpty}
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
                          {t.needsReviewFilter} ({reviewCount})
                        </button>
                      </div>
                      <span className="font-mono text-[11px] text-subtle">
                        {t.mastered}: {masteredCount}/{flashcards.length}
                      </span>
                    </div>

                    {activeCard ? (
                      <div className="paper-card relative p-6 sm:p-7">
                        <PaperclipIcon className="pointer-events-none absolute -top-2.5 right-6 h-6 w-6 text-subtle/70" />
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded-full border border-line bg-paper-alt px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted">
                              {activePos + 1} / {visibleCardIndices.length}
                            </span>
                            {mastered[actualCardIdx] === "mastered" && (
                              <span className="stamp-mastered inline-flex items-center gap-1 rounded-full border border-hl-mint-line bg-hl-mint px-2.5 py-0.5 text-[11px] font-semibold text-hl-mint-ink">
                                <HandCheckIcon className="h-3 w-3" />
                                {t.mastered}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectCitation(activeCard.citation)}
                            className="inline-flex items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky px-2.5 py-1 font-mono text-[11px] font-semibold text-hl-sky-ink transition hover:brightness-95"
                          >
                            <BookOpen aria-hidden="true" className="h-3 w-3" />
                            <span>
                              {t.viewSource} {t.pageCitation(activeCard.page)}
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
                              disabled={visibleCardIndices.length <= 1}
                              onClick={() => {
                                setCardIdx(
                                  (prev) =>
                                    (prev - 1 + visibleCardIndices.length) %
                                    visibleCardIndices.length,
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
                              disabled={visibleCardIndices.length <= 1}
                              onClick={() => {
                                setCardIdx((prev) => (prev + 1) % visibleCardIndices.length);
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
                              disabled={saving}
                              onClick={() => void markCard(actualCardIdx, "review")}
                              className={`inline-flex h-9 items-center rounded-xl border px-3 text-xs font-semibold transition ${
                                mastered[actualCardIdx] === "review"
                                  ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                                  : "border-line bg-paper-alt text-muted hover:text-ink"
                              }`}
                            >
                              {t.review}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void markCard(actualCardIdx, "mastered")}
                              className={`inline-flex h-9 items-center gap-1 rounded-xl border px-3 text-xs font-semibold transition ${
                                mastered[actualCardIdx] === "mastered"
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
                      <div className="paper-card p-6 text-center text-xs text-muted">
                        {t.noReviewCards}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* SUB-TAB 2: REVIEW QUESTIONS */}
            {activeTab === "questions" && (
              <div className="space-y-4">
                <div className="no-print paper-card space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {!readOnly ? (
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
                          onClick={() =>
                            void handleGenerate("questions", quizzes.length > 0)
                          }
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
                    ) : (
                      <span className="text-xs font-semibold text-muted">
                        {t.studyTabQuestions} ({quizzes.length})
                      </span>
                    )}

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

                  {!readOnly && (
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
                  )}
                </div>

                {quizzes.length === 0 ? (
                  <div className="sticky-note mx-auto mt-4 max-w-md p-6 text-center">
                    <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
                    <p className="font-display text-xl text-ink">{t.studyTabQuestions}</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted">
                      {t.studyQuestionsEmpty}
                    </p>
                  </div>
                ) : (
                  <StudyQuestionList
                    key={`${pack?.id ?? documentId}-${quizzes.length}`}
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
