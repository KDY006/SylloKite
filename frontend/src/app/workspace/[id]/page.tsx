"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Layers, MessageSquare } from "lucide-react";
import { useAccountId } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { ChatPanel } from "@/components/ChatPanel";
import { usePreferences } from "@/components/Preferences";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import {
  fetchDocument,
  fetchLatestPack,
  fetchOwnedPack,
  fetchPrivatePdfUrl,
  getApiError,
  getDocumentPdfUrl,
  getErrorText,
  type ErrorMessage,
} from "@/lib/api";
import type { Citation, DocumentMeta, StudyPack } from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false }
);

export default function WorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const accountId = useAccountId();
  return <WorkspaceDocument key={`${id}:${accountId ?? ""}`} documentId={id} accountId={accountId} />;
}

function WorkspaceDocument({ documentId, accountId }: { documentId: string; accountId?: string }) {
  const { t } = usePreferences();

  const [doc, setDoc] = useState<DocumentMeta | null>(null);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [rightTab, setRightTab] = useState<"chat" | "study">("chat");
  const [mobileTab, setMobileTab] = useState<"pdf" | "chat" | "study">("chat");
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [pdfUrl, setPdfUrl] = useState("");
  const [pdfFailed, setPdfFailed] = useState(false);
  const [initialPack, setInitialPack] = useState<StudyPack | null>(null);
  const [initialCard, setInitialCard] = useState(0);
  const [packsReady, setPacksReady] = useState(!accountId);

  useEffect(() => {
    let active = true;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    const loadTicket = async () => {
      try {
        const pdf = await fetchPrivatePdfUrl(documentId);
        if (!active) return;
        setPdfUrl(pdf.url);
        renewal = setTimeout(loadTicket, Math.max(10, pdf.expiresIn - 60) * 1000);
      } catch {
        if (active) setPdfFailed(true);
      }
    };
    fetchDocument(documentId)
      .then((data) => {
        if (!active) return;
        setDoc(data);
        if (data.is_sample) setPdfUrl(getDocumentPdfUrl(data.id));
        else void loadTicket();
        if (accountId) {
          const query = new URLSearchParams(window.location.search);
          const packId = query.get("pack");
          (packId ? fetchOwnedPack(packId) : fetchLatestPack(documentId))
            .then((pack) => {
              if (active && pack?.document_id === documentId) {
                setInitialPack(pack);
                if (packId) {
                  setRightTab("study");
                  setMobileTab("study");
                  const card = Number(query.get("card")) || 0;
                  if (Number.isInteger(card) && card >= 0 && card < pack.flashcards.length) {
                    setInitialCard(card);
                  }
                }
              }
            })
            .catch(() => {})
            .finally(() => {
              if (active) setPacksReady(true);
            });
        }
      })
      .catch((err) => {
        if (active) setError(getApiError(err, "workspaceError"));
      });
    return () => {
      active = false;
      clearTimeout(renewal);
    };
  }, [accountId, documentId]);

  const handleSelectCitation = useCallback((citation: Citation) => {
    setActiveCitation({ ...citation });
    setMobileTab("pdf");
  }, []);

  if (error) {
    return (
      <AppShell defaultCollapsed={true}>
        <main className="mx-auto max-w-md px-6 pt-16 text-center">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
            <p role="alert" className="text-sm font-medium text-danger">
              {getErrorText(error, t)}
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex min-h-9 items-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
            >
              {t.backHome}
            </Link>
          </div>
        </main>
      </AppShell>
    );
  }

  if (!doc) {
    return (
      <AppShell defaultCollapsed={true}>
        <div className="flex min-h-[60vh] items-center justify-center text-sm text-subtle">
          <p role="status">{t.workspaceLoading}</p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell defaultCollapsed={true} fullBleed={true} mobileTitle={doc.title}>
      <div className="flex h-full flex-col overflow-hidden bg-inset">
        {/* Compact Document Context Bar */}
        <header className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
          <div className="min-w-0 truncate">
            <h1 className="truncate text-sm font-bold text-ink">{doc.title}</h1>
            <p className="tabular-nums text-xs text-subtle">
              {t.pages(doc.page_count)} · {t.tokenCount(doc.token_estimate)}
              {doc.is_sample ? ` · ${t.sample}` : ""}
            </p>
          </div>
        </header>

        {doc.is_scanned_like && (
          <div className="no-print border-b border-warning-line bg-warning-soft px-4 py-2 text-xs text-warning">
            {t.scannedNotice}
          </div>
        )}

        {/* Mobile Tab Switcher */}
        <div className="no-print grid grid-cols-3 border-b border-line bg-surface text-xs font-semibold lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab("pdf")}
            className={`flex min-h-11 items-center justify-center gap-1.5 ${
              mobileTab === "pdf" ? "border-b-2 border-accent text-accent" : "text-muted"
            }`}
          >
            <BookOpen aria-hidden="true" className="h-3.5 w-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("chat")}
            className={`flex min-h-11 items-center justify-center gap-1.5 ${
              mobileTab === "chat" ? "border-b-2 border-accent text-accent" : "text-muted"
            }`}
          >
            <MessageSquare aria-hidden="true" className="h-3.5 w-3.5" />
            {t.chat}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("study")}
            className={`flex min-h-11 items-center justify-center gap-1.5 ${
              mobileTab === "study" ? "border-b-2 border-accent text-accent" : "text-muted"
            }`}
          >
            <Layers aria-hidden="true" className="h-3.5 w-3.5" />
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
            {pdfUrl && !pdfFailed ? (
              <PdfViewer pdfUrl={pdfUrl} activeCitation={activeCitation} />
            ) : (
              <p className="p-4 text-sm text-muted">
                {pdfFailed ? t.pdfLoadError : t.pdfLoading}
              </p>
            )}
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
                className={`inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-xs font-semibold transition ${
                  rightTab === "chat"
                    ? "border-b-2 border-accent text-accent"
                    : "text-subtle hover:text-ink"
                }`}
              >
                <MessageSquare aria-hidden="true" className="h-3.5 w-3.5" />
                {t.citedQa}
              </button>
              <button
                type="button"
                onClick={() => setRightTab("study")}
                className={`inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-xs font-semibold transition ${
                  rightTab === "study"
                    ? "border-b-2 border-accent text-accent"
                    : "text-subtle hover:text-ink"
                }`}
              >
                <Layers aria-hidden="true" className="h-3.5 w-3.5" />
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
                {packsReady ? (
                  <StudyPackPanel
                    key={initialPack?.id ?? doc.id}
                    documentId={doc.id}
                    pageCount={doc.page_count}
                    tocJson={doc.toc_json}
                    initialPack={initialPack}
                    initialCard={initialCard}
                    onSelectCitation={handleSelectCitation}
                  />
                ) : (
                  <p role="status" className="p-4 text-sm text-muted">
                    {t.workspaceLoading}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
