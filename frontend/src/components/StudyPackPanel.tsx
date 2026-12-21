"use client";

import { useState } from "react";
import { Check, Download, FileText, Layers, Printer, Share2, Trash2 } from "lucide-react";
import { deleteStudyPack, generateStudyPack } from "@/lib/api";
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
  const [pack, setPack] = useState<StudyPack | null>(initialPack);
  const [startPage, setStartPage] = useState(1);
  const [endPage, setEndPage] = useState(Math.min(30, pageCount || 30));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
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
      });
      setPack(result);
      setCardIdx(0);
      setFlipped(false);
      if (result.edit_token) {
        window.localStorage.setItem(`syllokite_edit_token_${result.id}`, result.edit_token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate study pack.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!pack) return;
    const shareUrl = `${window.location.origin}/pack/${pack.id}`;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDelete = async () => {
    if (!pack) return;
    const token = window.localStorage.getItem(editTokenKey) || "";
    if (!token) return;
    try {
      await deleteStudyPack(pack.id, token);
      window.localStorage.removeItem(editTokenKey);
      setPack(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete pack.");
    }
  };

  const storedToken =
    typeof window !== "undefined" && pack ? window.localStorage.getItem(editTokenKey) : null;

  return (
    <div className="flex h-full flex-col overflow-y-auto bg-white p-4">
      {!readOnly && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Layers className="h-4 w-4 text-indigo-600" />
              Scoped Study Pack Generator
            </h3>
            <span className="text-xs text-slate-500">Max 40 pages / pack</span>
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
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs text-slate-700 hover:border-indigo-300"
                >
                  {entry.title} (p.{entry.page})
                </button>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Start Page</label>
              <input
                type="number"
                min={1}
                max={pageCount}
                value={startPage}
                onChange={(e) => setStartPage(Number(e.target.value) || 1)}
                className="mt-1 w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600">End Page</label>
              <input
                type="number"
                min={1}
                max={pageCount}
                value={endPage}
                onChange={(e) => setEndPage(Number(e.target.value) || pageCount)}
                className="mt-1 w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => handleGenerate(false)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? "Generating..." : pack ? "Load / Generate" : "Generate Study Pack"}
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
        </div>
      )}

      {!pack ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">
          Select a page range above and click <strong>Generate Study Pack</strong> to create a summary,
          flashcards, and quiz with clickable source citations.
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">{pack.title}</h2>
              <p className="text-xs text-slate-500">
                Pages {pack.start_page}–{pack.end_page}
                {typeof pack.view_count === "number" ? ` · ${pack.view_count} views` : ""}
              </p>
            </div>
            <div className="no-print flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
                {copied ? "Link Copied!" : "Share Link"}
              </button>
              <button
                type="button"
                onClick={() => exportFlashcardsCsv(pack.title, pack.flashcards)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Anki .CSV
              </button>
              <button
                type="button"
                onClick={() => exportSummaryMarkdown(pack.title, pack.summary_md)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <FileText className="h-3.5 w-3.5" />
                .MD
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              {storedToken && !readOnly && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {copied && (
            <p className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-600">
              Note: Shared pack links include access to the source PDF for cited page previews.
            </p>
          )}

          {/* Summary */}
          <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Summary</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
              {pack.summary_md}
            </p>
          </section>

          {/* Flashcards */}
          {pack.flashcards.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Flashcards ({cardIdx + 1} / {pack.flashcards.length})
                </h3>
                <button
                  type="button"
                  onClick={() => onSelectCitation(pack.flashcards[cardIdx].citation)}
                  className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-200"
                >
                  View source [p. {pack.flashcards[cardIdx].page}]
                </button>
              </div>

              <div
                onClick={() => setFlipped((f) => !f)}
                className="cursor-pointer rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/80 to-white p-6 text-center shadow-xs transition hover:border-indigo-300"
              >
                <span className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600">
                  {flipped ? "Answer (Click to flip)" : "Question (Click to reveal)"}
                </span>
                <p className="mt-2 text-sm font-medium text-slate-900">
                  {flipped ? pack.flashcards[cardIdx].a : pack.flashcards[cardIdx].q}
                </p>
              </div>

              <div className="flex items-center justify-between text-xs">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setMastered((m) => ({ ...m, [cardIdx]: "mastered" }))}
                    className={`rounded-lg px-2.5 py-1 font-medium ${
                      mastered[cardIdx] === "mastered"
                        ? "bg-emerald-600 text-white"
                        : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    Mastered
                  </button>
                  <button
                    type="button"
                    onClick={() => setMastered((m) => ({ ...m, [cardIdx]: "review" }))}
                    className={`rounded-lg px-2.5 py-1 font-medium ${
                      mastered[cardIdx] === "review"
                        ? "bg-amber-600 text-white"
                        : "bg-amber-50 text-amber-700"
                    }`}
                  >
                    Review again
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
                    className="rounded-lg border border-slate-200 px-2.5 py-1 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={cardIdx >= pack.flashcards.length - 1}
                    onClick={() => {
                      setCardIdx((i) => i + 1);
                      setFlipped(false);
                    }}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Quizzes */}
          {pack.quizzes.length > 0 && (
            <section className="space-y-3 pb-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Quick Quiz ({pack.quizzes.length} Questions)
              </h3>
              {pack.quizzes.map((q, qIdx) => {
                const chosen = quizAnswers[qIdx];
                const isAnswered = typeof chosen === "number";
                return (
                  <div key={qIdx} className="rounded-2xl border border-slate-200 p-4 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-slate-900">
                        {qIdx + 1}. {q.question}
                      </p>
                      <button
                        type="button"
                        onClick={() => onSelectCitation(q.citation)}
                        className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-300"
                      >
                        [p. {q.page}]
                      </button>
                    </div>
                    <div className="mt-2.5 space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        let style = "border-slate-200 hover:bg-slate-50";
                        if (isAnswered) {
                          if (optIdx === q.answer_idx) style = "border-emerald-500 bg-emerald-50 text-emerald-900";
                          else if (optIdx === chosen) style = "border-rose-400 bg-rose-50 text-rose-900";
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
                      <p className="mt-2 text-xs text-slate-600">
                        <strong>Explanation:</strong> {q.explanation}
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
