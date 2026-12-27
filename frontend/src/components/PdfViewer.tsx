"use client";

import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import type { Citation } from "@/lib/types";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

interface PdfViewerProps {
  pdfUrl: string;
  activeCitation: Citation | null;
  singlePageOnly?: boolean;
  onPageChange?: (page: number) => void;
}

export function PdfViewer({
  pdfUrl,
  activeCitation,
  singlePageOnly = false,
  onPageChange,
}: PdfViewerProps) {
  const { t } = usePreferences();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firstHighlightRef = useRef<HTMLDivElement | null>(null);

  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageDraft, setPageDraft] = useState<string>("1");
  const [zoom, setZoom] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(560);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(280, Math.floor(el.clientWidth - 32));
      setContainerWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!activeCitation) return;

    const timer = window.setTimeout(() => {
      setCurrentPage(activeCitation.page);
      setPageDraft(String(activeCitation.page));
      onPageChange?.(activeCitation.page);
      window.setTimeout(() => {
        if (firstHighlightRef.current) {
          firstHighlightRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
        const pageEl = containerRef.current?.querySelector(
          `[data-page-number="${activeCitation.page}"]`
        );
        pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [activeCitation, onPageChange]);

  const jumpToPage = (page: number) => {
    if (!numPages) return;
    const bounded = Math.max(1, Math.min(numPages, page));
    setCurrentPage(bounded);
    setPageDraft(String(bounded));
    onPageChange?.(bounded);
    const pageEl = containerRef.current?.querySelector(`[data-page-number="${bounded}"]`);
    pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const commitPageDraft = () => {
    const parsed = Number.parseInt(pageDraft, 10);
    if (Number.isNaN(parsed)) {
      setPageDraft(String(currentPage));
      return;
    }
    jumpToPage(parsed);
  };

  const pagesToRender = singlePageOnly
    ? [currentPage]
    : Array.from({ length: numPages }, (_, i) => i + 1);

  return (
    <div className="flex h-full flex-col bg-paper-alt">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => jumpToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-canvas disabled:opacity-40"
            aria-label={t.previousPage}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitPageDraft();
            }}
            className="flex items-center gap-1.5 font-mono tabular-nums text-muted"
          >
            <input
              type="text"
              inputMode="numeric"
              aria-label={t.jumpPageLabel}
              value={pageDraft}
              onChange={(e) => setPageDraft(e.target.value)}
              onBlur={commitPageDraft}
              className="h-8 w-11 rounded-lg border border-line bg-canvas text-center text-xs font-medium text-ink focus:border-accent"
            />
            <span className="text-subtle">/ {numPages || "–"}</span>
          </form>

          <button
            type="button"
            onClick={() => jumpToPage(currentPage + 1)}
            disabled={!numPages || currentPage >= numPages}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-canvas disabled:opacity-40"
            aria-label={t.nextPage}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-canvas"
            aria-label={t.zoomOut}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            title={t.resetZoom}
            className="min-h-8 min-w-[48px] rounded-lg px-2 font-mono text-xs font-medium tabular-nums text-muted transition hover:bg-inset hover:text-ink"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-canvas"
            aria-label={t.zoomIn}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {activeCitation && (
        <div className="border-b border-warning-line bg-warning-soft px-3.5 py-2 text-xs text-warning">
          <span className="font-semibold">
            {t.citationLabel(activeCitation.match_level, activeCitation.page)}
          </span>{" "}
          {activeCitation.quote ? (
            <span className="italic">&ldquo;{activeCitation.quote}&rdquo;</span>
          ) : null}
        </div>
      )}

      <div ref={containerRef} className="flex-1 overflow-y-auto p-4">
        <Document
          file={pdfUrl}
          onLoadSuccess={({ numPages: total }) => setNumPages(total)}
          loading={
            <div className="flex h-64 items-center justify-center text-sm text-subtle">
              {t.pdfLoading}
            </div>
          }
          error={
            <div className="rounded-xl border border-danger-line bg-danger-soft p-4 text-sm text-danger">
              {t.pdfLoadError}
            </div>
          }
        >
          <div className="flex flex-col items-center gap-4">
            {pagesToRender.map((pageNum) => {
              const isCitedPage = activeCitation?.page === pageNum;
              return (
                <div
                  key={pageNum}
                  data-page-number={pageNum}
                  className="relative overflow-hidden rounded-lg bg-pdf shadow-[2px_4px_14px_rgba(43,43,43,0.1)] ring-1 ring-line"
                >
                  <Page
                    pageNumber={pageNum}
                    width={Math.floor(containerWidth * zoom)}
                    loading={t.pdfLoading}
                    error={t.pdfPageError}
                    renderAnnotationLayer={true}
                    renderTextLayer={true}
                  />

                  {/* Independent BBox Overlay Layer (z-index 10, percentage-based) */}
                  <div className="pointer-events-none absolute inset-0 z-10">
                    {isCitedPage &&
                      activeCitation.match_level !== "page" &&
                      activeCitation.rects.map((r, i) => (
                        <div
                          key={`${activeCitation.id}-${i}`}
                          ref={i === 0 ? firstHighlightRef : undefined}
                          className={
                            activeCitation.match_level === "exact"
                              ? "syllokite-hl-exact absolute rounded-sm"
                              : "syllokite-hl-block absolute rounded-md"
                          }
                          style={{
                            left: `${r.x * 100}%`,
                            top: `${r.y * 100}%`,
                            width: `${r.w * 100}%`,
                            height: `${r.h * 100}%`,
                          }}
                        />
                      ))}
                  </div>

                  {/* Tier 3: Page-level spotlight pulse for visual/unmatched slides */}
                  {isCitedPage && activeCitation.match_level === "page" && (
                    <div className="syllokite-page-pulse pointer-events-none absolute inset-0 z-20 rounded-sm">
                      <span className="absolute right-3 top-3 rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 font-mono text-xs font-semibold text-hl-yellow-ink shadow">
                        {t.pageCitation(pageNum)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Document>
      </div>
    </div>
  );
}
