"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, ExternalLink, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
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

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  if (!pack) {
    return (
      <AppShell>
        <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
          <h1 className="font-display text-xl font-bold text-ink">{t.packNotFound}</h1>
          <p className="text-sm text-muted">{t.packNotFoundInfo}</p>
          <Link
            href="/"
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
          >
            {t.backHome}
          </Link>
        </main>
      </AppShell>
    );
  }

  const handleSelectCitation = (citation: Citation) => {
    setActiveCitation({ ...citation });
    setDrawerOpen(true);
  };

  return (
    <AppShell mobileTitle={pack.title}>
      <div className="no-print border-b border-line bg-surface px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2.5">
          <span className="rounded-full border border-hl-mint-line bg-hl-mint px-3 py-0.5 text-xs font-semibold text-hl-mint-ink">
            {t.sharedReadOnly}
          </span>

          <div className="flex flex-wrap items-center gap-2">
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
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
            >
              <BookOpen aria-hidden="true" className="h-3.5 w-3.5" />
              {t.viewPdf}
            </button>

            <Link
              href={`/workspace/${pack.document_id}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
            >
              {t.openWorkspace}
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-4xl p-4 sm:p-6">
        <div className="paper-card relative mt-2">
          <WashiTape variant="mint" className="-top-2.5 left-1/2 -translate-x-1/2 rotate-1" />
          <div className="overflow-hidden rounded-[15px]">
            <StudyPackPanel
              documentId={pack.document_id}
              pageCount={pack.end_page}
              tocJson={[]}
              initialPack={pack}
              readOnly={true}
              onSelectCitation={handleSelectCitation}
            />
          </div>
        </div>
      </main>

      {/* Lazy Slide-over PDF Drawer */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="source-pdf-drawer-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
          className="no-print fixed inset-0 z-50 flex justify-end bg-scrim/65 backdrop-blur-xs"
        >
          <div className="flex h-full w-full max-w-2xl flex-col bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 id="source-pdf-drawer-title" className="text-sm font-semibold text-ink">
                {t.sourcePreview}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                aria-label={t.closePreview}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">
              <PdfViewer
                pdfUrl={getDocumentPdfUrl(pack.document_id, pack.id)}
                activeCitation={activeCitation}
                onClearCitation={() => setActiveCitation(null)}
                singlePageOnly={true}
              />
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
