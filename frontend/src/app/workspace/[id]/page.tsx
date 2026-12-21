"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BookOpen, Layers, MessageSquare, Settings } from "lucide-react";
import { ByokModal } from "@/components/ByokModal";
import { ChatPanel } from "@/components/ChatPanel";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import { fetchDocument, getDocumentPdfUrl } from "@/lib/api";
import type { Citation, DocumentMeta } from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false }
);

export default function WorkspacePage() {
  const params = useParams<{ id: string }>();
  const documentId = params.id;

  const [doc, setDoc] = useState<DocumentMeta | null>(null);
  const [error, setError] = useState("");
  const [rightTab, setRightTab] = useState<"chat" | "study">("chat");
  const [mobileTab, setMobileTab] = useState<"pdf" | "chat" | "study">("chat");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    fetchDocument(documentId)
      .then(setDoc)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load document."));
  }, [documentId]);

  const handleSelectCitation = useCallback((citation: Citation) => {
    setActiveCitation({ ...citation });
    setMobileTab("pdf");
  }, []);

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-medium text-rose-600">{error}</p>
        <Link href="/" className="mt-4 text-xs font-semibold text-indigo-600 hover:underline">
          Back to Home
        </Link>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  const pdfUrl = getDocumentPdfUrl(doc.id);

  return (
    <div className="flex h-screen flex-col bg-slate-100">
      <header className="no-print flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-3 overflow-hidden">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
          <div className="truncate">
            <h1 className="truncate text-sm font-bold text-slate-900">{doc.title}</h1>
            <p className="text-[11px] text-slate-500">
              {doc.page_count} pages · ~{doc.token_estimate.toLocaleString()} tokens
              {doc.is_sample ? " · Sample Deck" : ""}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Settings className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">BYOK</span>
        </button>
      </header>

      {doc.is_scanned_like && (
        <div className="no-print border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          This PDF appears to be image/scan-heavy. Extract pages on demand (up to 15 pages per batch)
          in Stage 2 to enable full text search and Study Packs.
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="no-print grid grid-cols-3 border-b border-slate-200 bg-white text-xs font-medium lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab("pdf")}
          className={`flex items-center justify-center gap-1 py-2.5 ${
            mobileTab === "pdf" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-600"
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          PDF
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={`flex items-center justify-center gap-1 py-2.5 ${
            mobileTab === "chat" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-600"
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Chat
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("study")}
          className={`flex items-center justify-center gap-1 py-2.5 ${
            mobileTab === "study" ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-600"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Study
        </button>
      </div>

      {/* Desktop Split-Screen / Mobile Tab View */}
      <div className="flex flex-1 overflow-hidden">
        <div
          className={`h-full w-full border-r border-slate-200 lg:block lg:w-1/2 ${
            mobileTab === "pdf" ? "block" : "hidden"
          }`}
        >
          <PdfViewer pdfUrl={pdfUrl} activeCitation={activeCitation} />
        </div>

        <div
          className={`flex h-full w-full flex-col bg-white lg:flex lg:w-1/2 ${
            mobileTab !== "pdf" ? "flex" : "hidden"
          }`}
        >
          <div className="no-print hidden border-b border-slate-200 px-3 pt-2 lg:flex lg:gap-1">
            <button
              type="button"
              onClick={() => setRightTab("chat")}
              className={`inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-xs font-semibold ${
                rightTab === "chat"
                  ? "border-b-2 border-indigo-600 text-indigo-700"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Cited Q&amp;A
            </button>
            <button
              type="button"
              onClick={() => setRightTab("study")}
              className={`inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-xs font-semibold ${
                rightTab === "study"
                  ? "border-b-2 border-indigo-600 text-indigo-700"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Study Pack
            </button>
          </div>

          <div className="flex-1 overflow-hidden">
            <div
              className={`h-full ${
                rightTab === "chat" && mobileTab !== "study" ? "block" : "hidden"
              } ${mobileTab === "chat" ? "lg:block" : ""}`}
            >
              <ChatPanel
                documentId={doc.id}
                documentTitle={doc.title}
                onSelectCitation={handleSelectCitation}
              />
            </div>

            <div
              className={`h-full ${
                rightTab === "study" || mobileTab === "study" ? "block" : "hidden"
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
