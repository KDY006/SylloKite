"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, BookOpen, ExternalLink, X } from "lucide-react";
import { PreferenceControls, usePreferences } from "@/components/Preferences";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import { getDocumentPdfUrl } from "@/lib/api";
import type { Citation, StudyPack } from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false }
);

export function PackClient({ pack }: { pack: StudyPack | null }) {
  const { t } = usePreferences();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

  if (!pack) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <PreferenceControls />
        <h1 className="text-lg font-bold">{t.packNotFound}</h1>
        <p className="text-sm text-muted">{t.packNotFoundInfo}</p>
        <Link href="/" className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white">
          {t.backHome}
        </Link>
      </main>
    );
  }

  const handleSelectCitation = (citation: Citation) => {
    setActiveCitation({ ...citation });
    setDrawerOpen(true);
  };

  return (
    <div className="min-h-screen bg-canvas">
      <header className="no-print border-b border-line bg-surface px-4 py-3">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted hover:bg-canvas"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              SylloKite
            </Link>
            <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success">
              {t.sharedReadOnly}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <PreferenceControls />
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-muted hover:bg-canvas"
            >
              <BookOpen className="h-3.5 w-3.5" />
              {t.viewPdf}
            </button>

            <Link
              href={`/workspace/${pack.document_id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              {t.openWorkspace}
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl p-4 sm:p-6">
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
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
        <div className="no-print fixed inset-0 z-50 flex justify-end bg-scrim/65 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-2xl flex-col bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold text-ink">{t.sourcePreview}</h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-subtle hover:bg-inset"
                aria-label={t.closePreview}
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
