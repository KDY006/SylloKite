"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, BookOpen, ExternalLink, X } from "lucide-react";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import { getDocumentPdfUrl } from "@/lib/api";
import type { Citation, StudyPack } from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false }
);

export function PackClient({ pack }: { pack: StudyPack }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

  const handleSelectCitation = (citation: Citation) => {
    setActiveCitation({ ...citation });
    setDrawerOpen(true);
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="no-print border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              SylloKite
            </Link>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              Shared Study Pack · Read-Only
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveCitation(
                  pack.flashcards[0]?.citation || {
                    id: "preview",
                    page: pack.start_page,
                    quote: "",
                    match_level: "page",
                    rects: [],
                  }
                );
                setDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <BookOpen className="h-3.5 w-3.5" />
              View source PDF
            </button>

            <Link
              href={`/workspace/${pack.document_id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Open in Workspace
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl p-4 sm:p-6">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <StudyPackPanel
            documentId={pack.document_id}
            pageCount={pack.end_page}
            tocJson={[]}
            initialPack={pack}
            readOnly={true}
            onSelectCitation={handleSelectCitation}
          />
        </div>
      </main>

      {/* Lazy Slide-over PDF Drawer (loads PDF only when user clicks [p. X] or View source PDF) */}
      {drawerOpen && (
        <div className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Source PDF Citation Preview</h2>
                <p className="text-xs text-slate-500">
                  Lazy-loaded on demand · Precomputed highlight overlay
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                aria-label="Close PDF preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <PdfViewer
                pdfUrl={getDocumentPdfUrl(pack.document_id)}
                activeCitation={activeCitation}
                singlePageOnly={true}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
