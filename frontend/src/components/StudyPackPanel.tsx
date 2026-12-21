"use client";

import { useState } from "react";
import { Check, Download, FileText, Layers, Printer, Share2, Trash2 } from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import { deleteStudyPack, generateStudyPack, getApiError, getErrorText, type ErrorMessage } from "@/lib/api";
import { exportFlashcardsCsv, exportSummaryMarkdown } from "@/lib/export";
import type { Citation, StudyPack, TocEntry } from "@/lib/types";

interface StudyPackPanelProps {
  documentId: string;
  pageCount: number;
  tocJson: TocEntry[];
  initialPack?: StudyPack | null;
  readOnly?: boolean;
  onSelectCitation: (citation: Citation) => void;
}

export function StudyPackPanel({
  documentId,
  pageCount,
  tocJson,
  initialPack = null,
  readOnly = false,
  onSelectCitation,
}: StudyPackPanelProps) {
  const { locale, t } = usePreferences();
  const [generatedPack, setGeneratedPack] = useState<StudyPack | null>(initialPack);
  const pack = readOnly ? initialPack : generatedPack;
  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(Math.min(30, pageCount || 30));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [copied, setCopied] = useState(false);

  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [mastered, setMastered] = useState<Record<number, "mastered" | "review">>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});

  const editTokenKey = pack ? `syllokite_edit_token_${pack.id}` : "";

  const handleGenerate = async (regenerate = false) => {
    setLoading(true);
    setError("");
    try {
      const result = await generateStudyPack({
        document_id: documentId,
        start_page: startPage,
        end_page: endPage,
        regenerate,
      }, locale);
      setGeneratedPack(result);
      setCardIdx(0);
      setFlipped(false);
      setMastered({});
      setQuizAnswers({});
      if (result.edit_token) {
        window.localStorage.setItem(`syllokite_edit_token_${result.id}`, result.edit_token);
      }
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
    if (!pack) return;
    const token = window.localStorage.getItem(editTokenKey) || "";
    if (!token) return;
    setError("");
    try {
      await deleteStudyPack(pack.id, token);
      window.localStorage.removeItem(editTokenKey);
      setGeneratedPack(null);
    } catch (err) {
      setError(getApiError(err, "deleteError"));
    }
  };

  const storedToken =
    !readOnly && typeof window !== "undefined" && pack ? window.localStorage.getItem(editTokenKey) : null;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-surface p-4">
      {!readOnly && (
        <div className="rounded-2xl border border-line bg-canvas p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Layers className="h-4 w-4 text-accent" />
              {t.packGenerator}
            </h3>
            <span className="text-xs text-subtle">{t.packLimit}</span>
          </div>

          {tocJson.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {tocJson.slice(0, 4).map((entry, idx) => (
                <button
                  key={`${entry.page}-${idx}`}
                  type="button"
                  onClick={() => {
                    setStartPage(entry.page);
                    setEndPage(Math.min(pageCount, entry.page + 29));
                  }}
                  className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs text-muted hover:border-accent"
                >
                  {entry.title} {t.pageCitation(entry.page)}
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="pack-start-page" className="block text-xs font-medium text-muted">{t.startPage}</label>
              <input
                id="pack-start-page"
                type="number"
                min={1}
                max={pageCount}
                value={startPage}
                onChange={(e) => setStartPage(Number(e.target.value) || 1)}
                className="mt-1 w-20 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label htmlFor="pack-end-page" className="block text-xs font-medium text-muted">{t.endPage}</label>
              <input
                id="pack-end-page"
                type="number"
                min={1}
                max={pageCount}
                value={endPage}
                onChange={(e) => setEndPage(Number(e.target.value) || pageCount)}
                className="mt-1 w-20 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs"
              />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleGenerate(false)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? t.generating : t.generatePack}
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-danger">{getErrorText(error, t)}</p>}

      {!pack ? (
        <div className="mt-6 rounded-2xl border border-dashed border-line p-6 text-center text-sm text-subtle">
          {t.packIntro}
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="text-base font-bold text-ink">{pack.title}</h2>
              <p className="text-xs text-subtle">
                {t.pageRange(pack.start_page, pack.end_page)}
                {typeof pack.view_count === "number" ? ` · ${t.views(pack.view_count)}` : ""}
              </p>
            </div>
            <div className="no-print flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1 rounded-lg border border-accent-line bg-accent-soft px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent-hover"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                {copied ? t.copied : t.copyLink}
              </button>
              <button
                type="button"
                onClick={() => exportFlashcardsCsv(pack.title, pack.flashcards, t.pageNumber)}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-canvas"
              >
                <Download className="h-3.5 w-3.5" />
                Anki .CSV
              </button>
              <button
                type="button"
                onClick={() => exportSummaryMarkdown(pack.title, pack.summary_md)}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-canvas"
              >
                <FileText className="h-3.5 w-3.5" />
                .MD
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-canvas"
              >
                <Printer className="h-3.5 w-3.5" />
                {t.print}
              </button>
              {storedToken && !readOnly && (
                <button
                  type="button"
                  onClick={handleDelete}
                  aria-label={t.deletePack}
                  className="inline-flex items-center gap-1 rounded-lg border border-danger-line px-2.5 py-1.5 text-xs font-medium text-danger hover:bg-danger-soft"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {copied && (
            <p className="rounded-lg bg-inset px-3 py-1.5 text-xs text-muted">
              {t.shareNote}
            </p>
          )}

          {/* Summary */}
          <section className="rounded-2xl border border-line bg-canvas/70 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">{t.summary}</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">
              {pack.summary_md}
            </p>
          </section>

          {/* Flashcards */}
          {pack.flashcards.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">
                  {t.flashcards} ({cardIdx + 1} / {pack.flashcards.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onSelectCitation(pack.flashcards[cardIdx].citation)}
                  className="rounded-full bg-warning-hover px-2.5 py-0.5 text-xs font-semibold text-warning ring-1 ring-warning-line hover:bg-warning-soft"
                >
                  {t.viewSource} {t.pageCitation(pack.flashcards[cardIdx].page)}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="w-full cursor-pointer rounded-2xl border border-accent-line bg-gradient-to-br from-accent-soft/80 to-surface p-6 text-center shadow-xs transition hover:border-accent"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  {flipped ? t.answerFlip : t.questionFlip}
                </span>
                <p className="mt-2 text-sm font-medium text-ink">
                  {flipped ? pack.flashcards[cardIdx].a : pack.flashcards[cardIdx].q}
                </p>
              </button>

              <div className="flex items-center justify-between text-xs">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setMastered((m) => ({ ...m, [cardIdx]: "mastered" }))}
                    className={`rounded-lg px-2.5 py-1 font-medium ${
                      mastered[cardIdx] === "mastered"
                        ? "bg-emerald-700 text-white"
                        : "bg-success-soft text-success"
                    }`}
                  >
                    {t.mastered}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMastered((m) => ({ ...m, [cardIdx]: "review" }))}
                    className={`rounded-lg px-2.5 py-1 font-medium ${
                      mastered[cardIdx] === "review"
                        ? "bg-amber-700 text-white"
                        : "bg-warning-soft text-warning"
                    }`}
                  >
                    {t.review}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={cardIdx <= 0}
                    onClick={() => {
                      setCardIdx((i) => i - 1);
                      setFlipped(false);
                    }}
                    className="rounded-lg border border-line px-2.5 py-1 disabled:opacity-40"
                  >
                    {t.previous}
                  </button>
                  <button
                    type="button"
                    disabled={cardIdx >= pack.flashcards.length - 1}
                    onClick={() => {
                      setCardIdx((i) => i + 1);
                      setFlipped(false);
                    }}
                    className="rounded-lg border border-line px-2.5 py-1 disabled:opacity-40"
                  >
                    {t.next}
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Quizzes */}
          {pack.quizzes.length > 0 && (
            <section className="space-y-3 pb-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-subtle">
                {t.quickQuiz} ({t.questions(pack.quizzes.length)})
              </h3>
              {pack.quizzes.map((q, qIdx) => {
                const chosen = quizAnswers[qIdx];
                const isAnswered = typeof chosen === "number";
                return (
                  <div key={qIdx} className="rounded-2xl border border-line p-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-ink">
                        {qIdx + 1}. {q.question}
                      </p>
                      <button
                        type="button"
                        onClick={() => onSelectCitation(q.citation)}
                        className="shrink-0 rounded-full bg-warning-hover px-2 py-0.5 text-xs font-semibold text-warning ring-1 ring-warning-line"
                      >
                        {t.pageCitation(q.page)}
                      </button>
                    </div>
                    <div className="mt-2.5 space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        let style = "border-line hover:bg-canvas";
                        if (isAnswered) {
                          if (optIdx === q.answer_idx) style = "border-emerald-500 bg-success-soft text-success";
                          else if (optIdx === chosen) style = "border-danger-line bg-danger-soft text-danger";
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => setQuizAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                            className={`w-full rounded-xl border px-3 py-2 text-left text-xs transition ${style}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && (
                      <p className="mt-2 text-xs text-muted">
                        <strong>{t.explanation}</strong> · {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
