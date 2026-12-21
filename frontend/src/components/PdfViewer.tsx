"use client";

import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firstHighlightRef = useRef<HTMLDivElement | null>(null);

  const [numPages, setNumPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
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
    onPageChange?.(bounded);
    const pageEl = containerRef.current?.querySelector(`[data-page-number="${bounded}"]`);
    pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const pagesToRender = singlePageOnly
    ? [currentPage]
    : Array.from({ length: numPages }, (_, i) => i + 1);

  return (
    <div className="flex h-full flex-col bg-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => jumpToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[82px] text-center font-medium text-slate-700">
            Page {currentPage} / {numPages || "–"}
          </span>
          <button
            type="button"
            onClick={() => jumpToPage(currentPage + 1)}
            disabled={!numPages || currentPage >= numPages}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            aria-label="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-medium text-slate-600">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {activeCitation && (
        <div className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          <span className="font-semibold">
            {activeCitation.match_level === "exact"
              ? `Highlighted on p. ${activeCitation.page}:`
              : activeCitation.match_level === "block"
                ? `Closest matching passage on p. ${activeCitation.page}:`
                : `Visual / Page Reference · p. ${activeCitation.page}:`}
          </span>{" "}
          {activeCitation.quote ? (
            <span className="italic">&ldquo;{activeCitation.quote}&rdquo;</span>
          ) : (
            <span>Slide graphic highlighted</span>
          )}
        </div>
      )}

      <div ref={containerRef} className="flex-1 overflow-y-auto p-4">
        <Document
          file={pdfUrl}
          onLoadSuccess={({ numPages: total }) => setNumPages(total)}
          loading={
            <div className="flex h-64 items-center justify-center text-sm text-slate-500">
              Loading PDF document...
            </div>
          }
          error={
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              Unable to load PDF preview. Please ensure the backend server is running.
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
                  className="relative overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-slate-200"
                >
                  <Page
                    pageNumber={pageNum}
                    width={Math.floor(containerWidth * zoom)}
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
                      <span className="absolute right-3 top-3 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white shadow">
                        Referenced · p. {pageNum}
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
