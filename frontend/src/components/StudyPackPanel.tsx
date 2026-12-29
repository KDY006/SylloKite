"use client";

import { useEffect, useState } from "react";
import { Check, Download, FileText, Layers, Printer, RotateCcw, Share2, Trash2 } from "lucide-react";
import { HandCheckIcon, PaperclipIcon, WashiTape } from "@/components/JournalDecor";
import { MarkdownSummary } from "@/components/MarkdownSummary";
import { usePreferences } from "@/components/Preferences";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { useAccountId } from "@/components/AccountNav";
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
import { exportFlashcardsCsv, exportSummaryMarkdown } from "@/lib/export";
import type { CardProgress, Citation, QuizAttempt, StudyPack, TocEntry } from "@/lib/types";

interface StudyPackPanelProps {
  documentId: string;
  pageCount: number;
  tocJson: TocEntry[];
  initialPack?: StudyPack | null;
  initialCard?: number;
  readOnly?: boolean;
  onSelectCitation: (citation: Citation) => void;
  onSelectPage?: (page: number) => void;
}

const SINGLE_PAGE_TITLE_RE = /^(?:slide|page|trang)\s*#?\d+\b/i;

function extractMajorChapters(tocJson: TocEntry[], pageCount: number): Array<{
  title: string;
  startPage: number;
  endPage: number;
}> {
  if (!tocJson.length || pageCount <= 0) return [];
  const topLevel = tocJson
    .filter((entry) => entry.level <= 1 && entry.title.trim() && !SINGLE_PAGE_TITLE_RE.test(entry.title.trim()))
    .sort((a, b) => a.page - b.page);

  // Deduplicate entries pointing to the same page
  const unique: TocEntry[] = [];
  for (const entry of topLevel) {
    if (!unique.length || unique[unique.length - 1].page !== entry.page) {
      unique.push(entry);
    }
  }

  // Only treat as real chapters if there are at least 2 entries with meaningful page spans (>= 3 pages avg)
  if (unique.length < 2) return [];
  let totalSpan = 0;
  for (let i = 0; i < unique.length; i++) {
    const nextStart = i + 1 < unique.length ? unique[i + 1].page : pageCount + 1;
    totalSpan += Math.max(1, nextStart - unique[i].page);
  }
  if (totalSpan / unique.length < 3) return [];

  return unique.slice(0, 4).map((entry, idx) => {
    const nextPage = idx + 1 < unique.length ? unique[idx + 1].page - 1 : pageCount;
    const boundedEnd = Math.min(pageCount, Math.max(entry.page, Math.min(nextPage, entry.page + 39)));
    return {
      title: entry.title.trim(),
      startPage: entry.page,
      endPage: boundedEnd,
    };
  });
}

export function StudyPackPanel({
  documentId,
  pageCount,
  tocJson,
  initialPack = null,
  initialCard = 0,
  readOnly = false,
  onSelectCitation,
  onSelectPage,
}: StudyPackPanelProps) {
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const accountId = useAccountId();
  const copy = accountCopy[locale];
  const [generatedPack, setGeneratedPack] = useState<StudyPack | null>(initialPack);
  const pack = readOnly ? initialPack : generatedPack;
  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(Math.min(40, pageCount || 40));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [copied, setCopied] = useState(false);

  const [cardIdx, setCardIdx] = useState(initialCard);
  const [cardFilter, setCardFilter] = useState<"all" | "review">("all");
  const [flipped, setFlipped] = useState(false);
  const [mastered, setMastered] = useState<Record<number, "mastered" | "review">>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [attempt, setAttempt] = useState<QuizAttempt | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<"saveFailed" | "visibilityFailed" | null>(null);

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

  const handleGenerate = async (regenerate = false) => {
    setLoading(true);
    setError("");
    setSaveError(null);
    try {
      const result = await generateStudyPack(
        {
          document_id: documentId,
          start_page: startPage,
          end_page: endPage,
          regenerate,
        },
        locale
      );
      setGeneratedPack(result);
      setCardIdx(0);
      setCardFilter("all");
      setFlipped(false);
      setMastered({});
      setQuizAnswers({});
      setAttempt(null);
      addNotification({
        type: "document",
        title: copy.notifPackReadyTitle,
        message: copy.notifPackReadyBody(result.start_page, result.end_page),
        href: `/workspace/${documentId}?pack=${result.id}`,
      });
    } catch (err) {
      setError(getApiError(err, "packError"));
    } finally {
      setLoading(false);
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

  async function submitQuiz() {
    if (
      !pack ||
      !canSave ||
      saving ||
      attempt ||
      Object.keys(quizAnswers).length !== pack.quizzes.length
    ) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const answers = pack.quizzes.map((_, index) => quizAnswers[index]);
      const saved = await saveQuiz(pack.id, answers);
      setAttempt(saved);
      addNotification({
        type: "quiz",
        title: copy.notifQuizDoneTitle,
        message: copy.notifQuizDoneBody(saved.score, saved.total_questions),
        href: "/history",
      });
    } catch {
      setSaveError("saveFailed");
    } finally {
      setSaving(false);
    }
  }

  const visibleCardIndices = pack
    ? pack.flashcards
        .map((_, idx) => idx)
        .filter((idx) => (cardFilter === "review" ? mastered[idx] === "review" : true))
    : [];
  const activePos = Math.max(0, Math.min(cardIdx, Math.max(0, visibleCardIndices.length - 1)));
  const actualCardIdx = visibleCardIndices[activePos] ?? 0;

  const masteredCount = Object.values(mastered).filter((v) => v === "mastered").length;
  const reviewCount = Object.values(mastered).filter((v) => v === "review").length;

  const allQuizAnswered = pack ? Object.keys(quizAnswers).length === pack.quizzes.length : false;
  const localCorrectCount =
    pack && allQuizAnswered
      ? pack.quizzes.reduce((acc, q, idx) => acc + (quizAnswers[idx] === q.answer_idx ? 1 : 0), 0)
      : 0;

  const SectionHeading = readOnly ? "h2" : "h3";
  const wholeDocEnd = Math.min(Math.max(1, pageCount || 1), 40);
  const isWholeDocSelected = startPage === 1 && endPage === wholeDocEnd;
  const majorChapters = extractMajorChapters(tocJson, pageCount);

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-canvas/70 px-4 py-5 sm:px-8 sm:py-6">
      <div className="mx-auto w-full max-w-4xl">
      {!readOnly && (
        <div className="paper-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 font-display text-xl tracking-wide text-ink">
              <Layers aria-hidden="true" className="h-4 w-4 text-accent" />
              {t.packGenerator}
            </h3>
            <span className="tabular-nums text-xs text-subtle">{t.packLimit}</span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
                  className={`inline-flex min-h-8 max-w-[240px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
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
          </div>

          <div className="mt-3.5 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="pack-start-page" className="block text-xs font-medium text-muted">
                {t.startPage}
              </label>
              <input
                id="pack-start-page"
                type="number"
                min={1}
                max={pageCount}
                value={startPage}
                onChange={(e) => setStartPage(Number(e.target.value) || 1)}
                className="mt-1 w-22 rounded-xl border border-line-strong bg-canvas px-2.5 py-1.5 font-mono text-xs tabular-nums text-ink focus:border-accent"
              />
            </div>
            <div>
              <label htmlFor="pack-end-page" className="block text-xs font-medium text-muted">
                {t.endPage}
              </label>
              <input
                id="pack-end-page"
                type="number"
                min={1}
                max={pageCount}
                value={endPage}
                onChange={(e) => setEndPage(Number(e.target.value) || pageCount)}
                className="mt-1 w-22 rounded-xl border border-line-strong bg-canvas px-2.5 py-1.5 font-mono text-xs tabular-nums text-ink focus:border-accent"
              />
            </div>
            <button
              type="button"
              disabled={loading || saving}
              onClick={() => handleGenerate(false)}
              className="min-h-9 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
            >
              {loading ? t.generating : t.generatePack}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger">
          {getErrorText(error, t)}
        </p>
      )}
      {saveError && (
        <p role="alert" className="mt-3 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger">
          {copy[saveError]}
        </p>
      )}

      {!pack ? (
        <div className="sticky-note mt-6 p-6 text-center text-sm text-muted">
          <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
          <p className="font-display text-lg text-ink">{t.packIntro}</p>
        </div>
      ) : (
        <div className="mt-5 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-line pb-4">
            <div>
              {readOnly ? (
                <h1 className="font-display text-3xl tracking-wide text-ink">
                  {pack.title}
                </h1>
              ) : (
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {pack.title}
                </h2>
              )}
              <p className="mt-1 tabular-nums text-xs text-subtle">
                {t.pageRange(pack.start_page, pack.end_page)}
                {typeof pack.view_count === "number" ? ` · ${t.views(pack.view_count)}` : ""}
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              {(pack.is_public || readOnly) && (
                <button
                  type="button"
                  onClick={handleCopyShareLink}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent-line bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent-hover"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                  {copied ? t.copied : t.copyLink}
                </button>
              )}

              {canManage && (
                <button
                  type="button"
                  onClick={changeSharing}
                  disabled={saving || loading}
                  className="min-h-8 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-accent transition hover:bg-inset disabled:opacity-50"
                >
                  {pack.is_public ? copy.unpublish : copy.publish}
                </button>
              )}

              <div className="inline-flex overflow-hidden rounded-lg border border-line bg-surface">
                <button
                  type="button"
                  onClick={() => exportFlashcardsCsv(pack.title, pack.flashcards, t.pageNumber)}
                  className="inline-flex min-h-8 items-center gap-1 px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  <Download aria-hidden="true" className="h-3.5 w-3.5" />
                  Anki .CSV
                </button>
                <button
                  type="button"
                  onClick={() => exportSummaryMarkdown(pack.title, pack.summary_md)}
                  className="inline-flex min-h-8 items-center gap-1 border-l border-line px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  <FileText aria-hidden="true" className="h-3.5 w-3.5" />
                  .MD
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex min-h-8 items-center gap-1 border-l border-line px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  <Printer aria-hidden="true" className="h-3.5 w-3.5" />
                  {t.print}
                </button>
              </div>

              {canManage && (
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving || loading}
                  aria-label={t.deletePack}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-danger-line text-danger transition hover:bg-danger-soft disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {(copied || (canManage && !pack.is_public)) && (
            <p className="rounded-xl bg-inset px-3.5 py-2 text-xs text-muted">{t.shareNote}</p>
          )}

          {/* Summary — Warm Study Note Sheet */}
          <section className="relative rounded-2xl bg-warning-soft/75 p-4 sm:p-5">
            <WashiTape variant="yellow" className="-top-2.5 right-8 rotate-2" />
            <SectionHeading className="font-display text-lg tracking-wide text-hl-yellow-ink">
              {t.summary}
            </SectionHeading>
            <div className="mt-2">
              <MarkdownSummary content={pack.summary_md} onSelectPage={onSelectPage} />
            </div>
          </section>

          {/* Flashcards */}
          {pack.flashcards.length > 0 && (
            <section
              className="space-y-3 border-t border-dashed border-line pt-5"
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft" && activePos > 0) {
                  setCardIdx(activePos - 1);
                  setFlipped(false);
                } else if (e.key === "ArrowRight" && activePos < visibleCardIndices.length - 1) {
                  setCardIdx(activePos + 1);
                  setFlipped(false);
                }
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <SectionHeading className="font-display text-lg tracking-wide text-ink">
                    {t.flashcards}{" "}
                    <span className="font-mono text-xs tabular-nums text-subtle">
                      ({visibleCardIndices.length ? activePos + 1 : 0} / {visibleCardIndices.length})
                    </span>
                  </SectionHeading>
                  {(masteredCount > 0 || reviewCount > 0) && (
                    <span className="tabular-nums text-xs text-subtle">
                      <span className="font-medium text-success">
                        {masteredCount} {t.mastered.toLowerCase()}
                      </span>
                      {" · "}
                      <span className="font-medium text-warning">
                        {reviewCount} {t.review.toLowerCase()}
                      </span>
                    </span>
                  )}
                </div>

                <div className="no-print flex items-center gap-2">
                  <div className="inline-flex rounded-lg bg-inset p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setCardFilter("all");
                        setCardIdx(0);
                        setFlipped(false);
                      }}
                      className={`rounded-md px-2 py-1 font-medium ${
                        cardFilter === "all" ? "bg-surface text-ink shadow-2xs" : "text-muted"
                      }`}
                    >
                      {t.allCards}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCardFilter("review");
                        setCardIdx(0);
                        setFlipped(false);
                      }}
                      className={`rounded-md px-2 py-1 font-medium ${
                        cardFilter === "review" ? "bg-surface text-warning shadow-2xs" : "text-muted"
                      }`}
                    >
                      {t.needsReviewFilter}
                    </button>
                  </div>

                  {visibleCardIndices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSelectCitation(pack.flashcards[actualCardIdx].citation)}
                      className="inline-flex min-h-7 items-center gap-1 rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                    >
                      {t.viewSource} {t.pageCitation(pack.flashcards[actualCardIdx].page)}
                    </button>
                  )}
                </div>
              </div>

              {visibleCardIndices.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line p-6 text-center text-xs text-subtle">
                  {t.noReviewCards}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setFlipped((f) => !f)}
                    className={`relative w-full cursor-pointer rounded-2xl p-6 text-center transition ${
                      flipped
                        ? "bg-hl-mint/65 hover:bg-hl-mint/85"
                        : "bg-hl-sky/55 hover:bg-hl-sky/75"
                    }`}
                  >
                    <PaperclipIcon className="pointer-events-none absolute right-4 top-3.5 h-4 w-4 rotate-12 text-subtle/75" />
                    <span
                      className={`font-display text-sm tracking-wide ${
                        flipped ? "text-hl-mint-ink" : "text-hl-sky-ink"
                      }`}
                    >
                      {flipped ? t.answerFlip : t.questionFlip}
                    </span>
                    <p className="mx-auto mt-2.5 max-w-[54ch] text-sm font-medium leading-relaxed text-ink">
                      {flipped ? pack.flashcards[actualCardIdx].a : pack.flashcards[actualCardIdx].q}
                    </p>
                  </button>

                  <div className="no-print flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void markCard(actualCardIdx, "mastered")}
                        disabled={saving || loading}
                        className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1 font-medium transition ${
                          mastered[actualCardIdx] === "mastered"
                            ? "stamp-mastered border-hl-mint-line bg-hl-mint font-semibold text-hl-mint-ink"
                            : "border-transparent bg-inset text-muted hover:text-ink"
                        }`}
                      >
                        {mastered[actualCardIdx] === "mastered" && (
                          <HandCheckIcon className="h-3.5 w-3.5 shrink-0" />
                        )}
                        {t.mastered}
                      </button>
                      <button
                        type="button"
                        onClick={() => void markCard(actualCardIdx, "review")}
                        disabled={saving || loading}
                        className={`min-h-8 rounded-lg border px-3 py-1 font-medium transition ${
                          mastered[actualCardIdx] === "review"
                            ? "border-hl-yellow-line bg-hl-yellow font-semibold text-hl-yellow-ink"
                            : "border-transparent bg-inset text-muted hover:text-ink"
                        }`}
                      >
                        {t.review}
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={activePos <= 0}
                        onClick={() => {
                          setCardIdx(activePos - 1);
                          setFlipped(false);
                        }}
                        className="min-h-8 rounded-lg border border-line px-3 py-1 font-medium text-muted transition hover:bg-inset disabled:opacity-40"
                      >
                        {t.previous}
                      </button>
                      <button
                        type="button"
                        disabled={activePos >= visibleCardIndices.length - 1}
                        onClick={() => {
                          setCardIdx(activePos + 1);
                          setFlipped(false);
                        }}
                        className="min-h-8 rounded-lg border border-line px-3 py-1 font-medium text-muted transition hover:bg-inset disabled:opacity-40"
                      >
                        {t.next}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* Quizzes */}
          {pack.quizzes.length > 0 && (
            <section className="space-y-4 border-t border-dashed border-line pt-5 pb-4">
              <div className="flex items-center justify-between gap-2">
                <SectionHeading className="font-display text-lg tracking-wide text-ink">
                  {t.quickQuiz}{" "}
                  <span className="font-sans text-xs font-medium text-subtle">
                    ({t.questions(pack.quizzes.length)})
                  </span>
                </SectionHeading>
                {Object.keys(quizAnswers).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuizAnswers({});
                      setAttempt(null);
                    }}
                    className="no-print inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"
                  >
                    <RotateCcw aria-hidden="true" className="h-3 w-3" />
                    {t.retakeQuiz}
                  </button>
                )}
              </div>

              <div className="divide-y divide-line">
              {pack.quizzes.map((q, qIdx) => {
                const chosen = quizAnswers[qIdx];
                const isAnswered = typeof chosen === "number";
                return (
                  <div key={qIdx} className="py-4 text-sm first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium leading-snug text-ink">
                        <span className="font-mono text-subtle">{qIdx + 1}.</span> {q.question}
                      </p>
                      <button
                        type="button"
                        onClick={() => onSelectCitation(q.citation)}
                        className="no-print inline-flex min-h-7 shrink-0 items-center rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                      >
                        {t.pageCitation(q.page)}
                      </button>
                    </div>
                    <div className="mt-3 space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        let style = "border-line text-ink hover:bg-canvas";
                        if (isAnswered) {
                          if (optIdx === q.answer_idx) {
                            style = "border-success-line bg-success-soft text-success font-medium";
                          } else if (optIdx === chosen) {
                            style = "border-danger-line bg-danger-soft text-danger";
                          }
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={saving || Boolean(attempt)}
                            onClick={() => setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                            className={`min-h-9 w-full rounded-xl border px-3 py-2 text-left text-xs leading-relaxed transition ${style}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && (
                      <p className="mt-2.5 text-xs leading-relaxed text-muted">
                        <strong className="text-ink">{t.explanation}:</strong> {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
              </div>

              {allQuizAnswered && (
                <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hl-mint-line bg-hl-mint/65 px-4 py-3">
                  <p
                    role="status"
                    className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums text-hl-mint-ink"
                  >
                    <HandCheckIcon className="h-4 w-4 shrink-0" />
                    {attempt
                      ? `${copy.score}: ${attempt.score}/${attempt.total_questions}`
                      : t.localScore(localCorrectCount, pack.quizzes.length)}
                  </p>
                  {canSave && !attempt && (
                    <button
                      type="button"
                      onClick={() => void submitQuiz()}
                      disabled={saving || loading}
                      className="min-h-8 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {copy.saveQuiz}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
