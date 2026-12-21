"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BookOpen, Layers, MessageSquare, Settings } from "lucide-react";
import { PreferenceControls, usePreferences } from "@/components/Preferences";
import { ByokModal } from "@/components/ByokModal";
import { ChatPanel } from "@/components/ChatPanel";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import { fetchDocument, getApiError, getDocumentPdfUrl, getErrorText, type ErrorMessage } from "@/lib/api";
import type { Citation, DocumentMeta } from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false }
);

export default function WorkspacePage() {
  const { t } = usePreferences();
  const params = useParams<{ id: string }>();
  const documentId = params.id;

  const [doc, setDoc] = useState<DocumentMeta | null>(null);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [rightTab, setRightTab] = useState<"chat" | "study">("chat");
  const [mobileTab, setMobileTab] = useState<"pdf" | "chat" | "study">("chat");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    fetchDocument(documentId)
      .then(setDoc)
      .catch((err) => setError(getApiError(err, "workspaceError")));
  }, [documentId]);

  const handleSelectCitation = useCallback((citation: Citation) => {
    setActiveCitation({ ...citation });
    setMobileTab("pdf");
  }, []);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <PreferenceControls />
        <p className="mt-4 text-sm font-medium text-danger">{getErrorText(error, t)}</p>
        <Link href="/" className="mt-4 text-xs font-semibold text-accent hover:underline">
          {t.backHome}
        </Link>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-sm text-subtle">
        <PreferenceControls />
        <p role="status">{t.workspaceLoading}</p>
      </div>
    );
  }

  const pdfUrl = getDocumentPdfUrl(doc.id);

  return (
    <div className="flex h-screen flex-col bg-inset">
      <header className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
        <div className="flex items-center gap-3 overflow-hidden">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted hover:bg-canvas"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t.home}
          </Link>
          <div className="truncate">
            <h1 className="truncate text-sm font-bold text-ink">{doc.title}</h1>
            <p className="text-[11px] text-subtle">
              {t.pages(doc.page_count)} · {t.tokenCount(doc.token_estimate)}
              {doc.is_sample ? ` · ${t.sample}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PreferenceControls />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label={t.apiSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-canvas"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.settings}</span>
          </button>
        </div>
      </header>

      {doc.is_scanned_like && (
        <div className="no-print border-b border-warning-line bg-warning-soft px-4 py-2 text-xs text-warning">
          {t.scannedNotice}
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="no-print grid grid-cols-3 border-b border-line bg-surface text-xs font-medium lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("pdf")}
          className={`flex items-center justify-center gap-1 py-2.5 ${
            mobileTab === "pdf" ? "border-b-2 border-accent text-accent" : "text-muted"
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          PDF
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={`flex items-center justify-center gap-1 py-2.5 ${
            mobileTab === "chat" ? "border-b-2 border-accent text-accent" : "text-muted"
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          {t.chat}
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("study")}
          className={`flex items-center justify-center gap-1 py-2.5 ${
            mobileTab === "study" ? "border-b-2 border-accent text-accent" : "text-muted"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          {t.study}
        </button>
      </div>

      {/* Desktop Split-Screen / Mobile Tab View */}
      <div className="flex flex-1 overflow-hidden">
        <div
          className={`h-full w-full border-r border-line lg:block lg:w-1/2 ${
            mobileTab === "pdf" ? "block" : "hidden"
          }`}
        >
          <PdfViewer pdfUrl={pdfUrl} activeCitation={activeCitation} />
        </div>

        <div
          className={`h-full w-full flex-col bg-surface lg:flex lg:w-1/2 ${
            mobileTab !== "pdf" ? "flex" : "hidden"
          }`}
        >
          <div className="no-print hidden border-b border-line px-3 pt-2 lg:flex lg:gap-1">
            <button
              type="button"
              onClick={() => setRightTab("chat")}
              className={`inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-xs font-semibold ${
                rightTab === "chat"
                  ? "border-b-2 border-accent text-accent"
                  : "text-subtle hover:text-ink"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {t.citedQa}
            </button>
            <button
              type="button"
              onClick={() => setRightTab("study")}
              className={`inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-xs font-semibold ${
                rightTab === "study"
                  ? "border-b-2 border-accent text-accent"
                  : "text-subtle hover:text-ink"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              {t.studyPack}
            </button>
          </div>

          <div className="flex-1 overflow-hidden">
            <div
              className={`h-full ${mobileTab === "chat" ? "block" : "hidden"} ${
                rightTab === "chat" ? "lg:block" : "lg:hidden"
              }`}
            >
              <ChatPanel
                documentId={doc.id}
                documentTitle={doc.title}
                isSample={doc.is_sample}
                onSelectCitation={handleSelectCitation}
              />
            </div>

            <div
              className={`h-full ${mobileTab === "study" ? "block" : "hidden"} ${
                rightTab === "study" ? "lg:block" : "lg:hidden"
              }`}
            >
              <StudyPackPanel
                documentId={doc.id}
                pageCount={doc.page_count}
                tocJson={doc.toc_json}
                onSelectCitation={handleSelectCitation}
              />
            </div>
          </div>
        </div>
      </div>

      <ByokModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
