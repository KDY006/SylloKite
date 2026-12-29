"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  FileText,
  Layers,
  MessageSquare,
  Minimize2,
  Network,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Sparkles,
  StickyNote,
  Users,
  X,
} from "lucide-react";
import { useAccountId } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { BrandLogo } from "@/components/BrandLogo";
import { ChatPanel, type PendingChatPrompt } from "@/components/ChatPanel";
import { GroupSlideNotes } from "@/components/GroupSlideNotes";
import { WashiTape } from "@/components/JournalDecor";
import { MarkdownSummary } from "@/components/MarkdownSummary";
import { MindmapView } from "@/components/MindmapView";
import { usePreferences } from "@/components/Preferences";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import {
  fetchDocument,
  fetchDocumentInsights,
  fetchGroupDetail,
  fetchLatestPack,
  fetchOwnedPack,
  fetchPrivatePdfUrl,
  generateDocumentMindmap,
  generateDocumentSummary,
  generateDocumentToc,
  getApiError,
  getDocumentPdfUrl,
  getErrorText,
  type ErrorMessage,
} from "@/lib/api";
import { groupNotesCopy } from "@/lib/group-notes-copy";
import type {
  AiTocNode,
  Citation,
  DocumentMeta,
  MindmapNode,
  SelectToAskPayload,
  StudyGroupDetail,
  StudyPack,
} from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false },
);

type AiTab = "chat" | "summary" | "mindmap" | "study" | "notes";
type AiPanelMode = "floating" | "docked";

function WorkspaceLoadingFallback() {
  const { t } = usePreferences();
  return (
    <AppShell defaultCollapsed={true}>
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-subtle">
        <p role="status">{t.workspaceLoading}</p>
      </div>
    </AppShell>
  );
}

function WorkspacePageContent() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const groupId = searchParams.get("groupId")?.trim() || null;
  const accountId = useAccountId();
  return (
    <WorkspaceDocument
      key={`${id}:${accountId ?? ""}:${groupId ?? ""}`}
      documentId={id}
      accountId={accountId}
      groupId={groupId}
    />
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<WorkspaceLoadingFallback />}>
      <WorkspacePageContent />
    </Suspense>
  );
}

function WorkspaceDocument({
  documentId,
  accountId,
  groupId,
}: {
  documentId: string;
  accountId?: string;
  groupId: string | null;
}) {
  const { locale, t } = usePreferences();
  const gn = groupNotesCopy[locale];

  const [doc, setDoc] = useState<DocumentMeta | null>(null);
  const [group, setGroup] = useState<StudyGroupDetail | null>(null);
  const [error, setError] = useState<ErrorMessage | "">("");

  // AI Assistant state — closed by default so PDF occupies 100% width
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<AiPanelMode>("floating");
  const [activeTab, setActiveTab] = useState<AiTab>("chat");

  // PDF viewer coordination
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [targetPage, setTargetPage] = useState<{ page: number; seq: number } | null>(null);
  const pageSeqRef = useRef(0);

  const [pdfUrl, setPdfUrl] = useState("");
  const [pdfFailed, setPdfFailed] = useState(false);

  // Study pack deep-link & latest pack
  const [initialPack, setInitialPack] = useState<StudyPack | null>(null);
  const [initialCard, setInitialCard] = useState(0);
  const [packsReady, setPacksReady] = useState(!accountId);

  // Document insights (TOC, Summary, Mindmap)
  const [aiToc, setAiToc] = useState<AiTocNode[] | null>(null);
  const [insightsMigrated, setInsightsMigrated] = useState(true);

  const [summaryScope, setSummaryScope] = useState<"document" | "page">("document");
  const [docSummary, setDocSummary] = useState<string | null>(null);
  const [pageSummaries, setPageSummaries] = useState<Record<number, string>>({});
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<ErrorMessage | "">("");
  const [summaryCopied, setSummaryCopied] = useState(false);

  const [mindmap, setMindmap] = useState<MindmapNode | null>(null);
  const [mindmapLoading, setMindmapLoading] = useState(false);
  const [mindmapError, setMindmapError] = useState<ErrorMessage | "">("");

  // Select-to-Ask -> ChatPanel wiring
  const [pendingPrompt, setPendingPrompt] = useState<PendingChatPrompt | null>(null);
  const promptSeqRef = useRef(0);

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
                  setActiveTab("study");
                  setAiOpen(true);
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

          fetchDocumentInsights(documentId)
            .then((insights) => {
              if (!active) return;
              if (insights.toc) setAiToc(insights.toc);
              if (insights.summary_md) setDocSummary(insights.summary_md);
              if (insights.mindmap) setMindmap(insights.mindmap);
              setInsightsMigrated(insights.migrated);
            })
            .catch(() => {
              // Insights preload is best-effort
            });

          if (groupId) {
            fetchGroupDetail(groupId)
              .then((detail) => {
                if (active) setGroup(detail);
              })
              .catch(() => {
                // Keep workspace usable if group context is unavailable
              });
          }
        }
      })
      .catch((err) => {
        if (active) setError(getApiError(err, "workspaceError"));
      });

    return () => {
      active = false;
      clearTimeout(renewal);
    };
  }, [accountId, documentId, groupId]);

  useEffect(() => {
    if (!aiOpen || aiMode !== "floating") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAiOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aiOpen, aiMode]);

  const jumpToPage = useCallback((page: number) => {
    pageSeqRef.current += 1;
    setCurrentPage(page);
    setTargetPage({ page, seq: pageSeqRef.current });
  }, []);

  const closeOverlayOnSmallScreen = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setAiOpen(false);
    }
  }, []);

  const handleSelectCitation = useCallback(
    (citation: Citation) => {
      setActiveCitation({ ...citation });
      setCurrentPage(citation.page);
      closeOverlayOnSmallScreen();
    },
    [closeOverlayOnSmallScreen],
  );

  const handleMindmapSelectPage = useCallback(
    (page: number) => {
      jumpToPage(page);
      closeOverlayOnSmallScreen();
    },
    [jumpToPage, closeOverlayOnSmallScreen],
  );

  const handleGenerateAiToc = useCallback(
    async (force = false): Promise<AiTocNode[]> => {
      const res = await generateDocumentToc(documentId, { force }, locale);
      setAiToc(res.toc);
      return res.toc;
    },
    [documentId, locale],
  );

  const handleSelectToAsk = useCallback(
    (payload: SelectToAskPayload) => {
      const prompt = t.selectToAskPrompt(payload.action, payload.text, payload.page);
      promptSeqRef.current += 1;
      setPendingPrompt({ id: promptSeqRef.current, text: prompt });
      setActiveTab("chat");
      setAiOpen(true);
    },
    [t],
  );

  const handlePendingPromptHandled = useCallback(() => {
    setPendingPrompt(null);
  }, []);

  const handleGenerateSummary = useCallback(
    async (force = false) => {
      setSummaryLoading(true);
      setSummaryError("");
      try {
        const res = await generateDocumentSummary(
          documentId,
          summaryScope === "page"
            ? { scope: "page", page: currentPage, force }
            : { scope: "document", force },
          locale,
        );
        if (res.scope === "page" && res.page) {
          setPageSummaries((prev) => ({ ...prev, [res.page as number]: res.summary_md }));
        } else {
          setDocSummary(res.summary_md);
        }
      } catch (err) {
        setSummaryError(getApiError(err, "summaryError"));
      } finally {
        setSummaryLoading(false);
      }
    },
    [currentPage, documentId, locale, summaryScope],
  );

  const handleGenerateMindmap = useCallback(
    async (force = false) => {
      setMindmapLoading(true);
      setMindmapError("");
      try {
        const res = await generateDocumentMindmap(documentId, { force }, locale);
        setMindmap(res.mindmap);
      } catch (err) {
        setMindmapError(getApiError(err, "mindmapError"));
      } finally {
        setMindmapLoading(false);
      }
    },
    [documentId, locale],
  );

  const activeSummary =
    summaryScope === "document" ? docSummary : pageSummaries[currentPage] ?? null;

  const handleCopySummary = async () => {
    if (!activeSummary) return;
    try {
      await navigator.clipboard.writeText(activeSummary);
      setSummaryCopied(true);
      window.setTimeout(() => setSummaryCopied(false), 1800);
    } catch {
      // ignore clipboard denial
    }
  };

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

  const isSharedReadOnly = doc.is_owner === false;

  const aiPanelContainerClass =
    aiMode === "docked"
      ? "no-print fixed inset-x-2.5 bottom-22 z-40 flex h-[min(76dvh,600px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:left-auto sm:right-5 sm:w-[440px] lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[440px] lg:shrink-0 lg:rounded-none lg:border-0 lg:border-l lg:border-line lg:shadow-none xl:w-[480px]"
      : "no-print fixed inset-x-2.5 bottom-22 z-40 flex h-[min(76dvh,600px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:left-auto sm:right-5 sm:w-[440px] lg:h-[min(640px,calc(100dvh-9.5rem))]";

  return (
    <AppShell defaultCollapsed={true} fullBleed={true} mobileTitle={doc.title}>
      <div className="flex h-full flex-col overflow-hidden bg-paper-alt">
        {/* Compact Document Context Bar */}
        <header className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
          <div className="min-w-0 flex-1 truncate">
            <h1 className="truncate font-display text-xl leading-tight tracking-wide text-ink">
              {doc.title}
            </h1>
            <p className="tabular-nums text-xs text-subtle">
              {t.pages(doc.page_count)} · {t.tokenCount(doc.token_estimate)}
            </p>
          </div>

          {(isSharedReadOnly || group) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {isSharedReadOnly && (
                <span className="inline-flex items-center rounded-full border border-hl-sky-line bg-hl-sky/80 px-2.5 py-1 text-[11px] font-semibold text-hl-sky-ink">
                  {gn.sharedReadOnlyBadge}
                </span>
              )}
              {group && (
                <>
                  <Link
                    href={`/groups/${group.id}`}
                    title={gn.openGroupTitle}
                    className="inline-flex min-h-8 max-w-[230px] items-center gap-1.5 rounded-full border border-hl-pink-line bg-hl-pink px-3 py-1 text-xs font-semibold text-hl-pink-ink shadow-2xs transition hover:brightness-95"
                  >
                    <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {gn.groupBadgePrefix} {group.name}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("notes");
                      setAiOpen(true);
                    }}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 text-xs font-semibold text-hl-yellow-ink shadow-2xs transition hover:brightness-95"
                  >
                    <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden sm:inline">{gn.openNotesQuickBtn}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </header>

        {doc.is_scanned_like && (
          <div className="no-print border-b border-warning-line bg-warning-soft px-4 py-2 text-xs text-warning">
            {t.scannedNotice}
          </div>
        )}

        {/* Full-Width PDF Workspace + Optional Docked/Floating AI Assistant */}
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <div className="h-full min-w-0 flex-1 overflow-hidden">
            {pdfUrl && !pdfFailed ? (
              <PdfViewer
                pdfUrl={pdfUrl}
                activeCitation={activeCitation}
                targetPage={targetPage}
                onPageChange={setCurrentPage}
                initialAiToc={aiToc}
                onGenerateAiToc={handleGenerateAiToc}
                onSelectToAsk={handleSelectToAsk}
              />
            ) : (
              <p className="p-4 text-sm text-muted">
                {pdfFailed ? t.pdfLoadError : t.pdfLoading}
              </p>
            )}
          </div>

          {aiOpen && (
            <aside
              aria-label={t.aiAssistantTitle}
              className={aiPanelContainerClass}
            >
              {/* AI Assistant Header */}
              <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <BrandLogo size={22} />
                  <span className="truncate font-display text-lg leading-none tracking-wide text-ink">
                    {t.aiAssistantTitle}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setAiMode((m) => (m === "floating" ? "docked" : "floating"))
                    }
                    title={aiMode === "floating" ? t.dockPanel : t.floatPanel}
                    aria-label={aiMode === "floating" ? t.dockPanel : t.floatPanel}
                    className="hidden h-8 items-center gap-1 rounded-lg border border-line bg-paper-alt px-2 text-xs font-medium text-muted transition hover:bg-hl-sky/50 hover:text-ink lg:inline-flex"
                  >
                    {aiMode === "floating" ? (
                      <PanelRight aria-hidden="true" className="h-3.5 w-3.5" />
                    ) : (
                      <Minimize2 aria-hidden="true" className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden xl:inline">
                      {aiMode === "floating" ? t.dockPanel : t.floatPanel}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAiOpen(false)}
                    title={t.closeAiAssistant}
                    aria-label={t.closeAiAssistant}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-paper-alt text-muted transition hover:bg-inset hover:text-ink"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Digital Study-Journal Pastel Tabs (4 core + 5th Group Notes when viewing in a group) */}
              <div
                role="tablist"
                aria-label={t.aiAssistantTitle}
                className={`grid gap-1 border-b border-line bg-paper-alt px-2 pt-2 ${
                  group ? "grid-cols-5" : "grid-cols-4"
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "chat"}
                  title={t.aiTabQa}
                  onClick={() => setActiveTab("chat")}
                  className={`index-tab-top flex min-w-0 items-center justify-center gap-1 rounded-t-xl border border-b-0 px-1.5 py-2 text-[11px] font-semibold sm:text-xs ${
                    activeTab === "chat"
                      ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                      : "border-line bg-surface/65 text-subtle hover:bg-hl-sky/45 hover:text-ink"
                  }`}
                >
                  <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.aiTabQa}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "summary"}
                  title={t.aiTabSummary}
                  onClick={() => setActiveTab("summary")}
                  className={`index-tab-top flex min-w-0 items-center justify-center gap-1 rounded-t-xl border border-b-0 px-1.5 py-2 text-[11px] font-semibold sm:text-xs ${
                    activeTab === "summary"
                      ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                      : "border-line bg-surface/65 text-subtle hover:bg-hl-yellow/45 hover:text-ink"
                  }`}
                >
                  <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.aiTabSummary}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "mindmap"}
                  title={t.aiTabMindmap}
                  onClick={() => setActiveTab("mindmap")}
                  className={`index-tab-top flex min-w-0 items-center justify-center gap-1 rounded-t-xl border border-b-0 px-1.5 py-2 text-[11px] font-semibold sm:text-xs ${
                    activeTab === "mindmap"
                      ? "border-hl-pink-line bg-hl-pink text-hl-pink-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                      : "border-line bg-surface/65 text-subtle hover:bg-hl-pink/45 hover:text-ink"
                  }`}
                >
                  <Network aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.aiTabMindmap}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "study"}
                  title={t.aiTabStudyPack}
                  onClick={() => setActiveTab("study")}
                  className={`index-tab-top flex min-w-0 items-center justify-center gap-1 rounded-t-xl border border-b-0 px-1.5 py-2 text-[11px] font-semibold sm:text-xs ${
                    activeTab === "study"
                      ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                      : "border-line bg-surface/65 text-subtle hover:bg-hl-mint/45 hover:text-ink"
                  }`}
                >
                  <Layers aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t.aiTabStudyPack}</span>
                </button>

                {group && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "notes"}
                    title={gn.groupNotesTab}
                    onClick={() => setActiveTab("notes")}
                    className={`index-tab-top flex min-w-0 items-center justify-center gap-1 rounded-t-xl border border-b-0 px-1.5 py-2 text-[11px] font-semibold sm:text-xs ${
                      activeTab === "notes"
                        ? "border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] text-hl-yellow-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                        : "border-line bg-surface/65 text-subtle hover:bg-hl-pink/45 hover:text-ink"
                    }`}
                  >
                    <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{gn.groupNotesTab}</span>
                  </button>
                )}
              </div>

              {/* Tab Content Panels */}
              <div className="min-h-0 flex-1 overflow-hidden bg-surface">
                {/* Tab 1 — Q&A */}
                <div
                  role="tabpanel"
                  className={activeTab === "chat" ? "h-full" : "hidden"}
                >
                  <ChatPanel
                    documentId={doc.id}
                    documentTitle={doc.title}
                    isSample={doc.is_sample}
                    onSelectCitation={handleSelectCitation}
                    pendingPrompt={pendingPrompt}
                    onPendingPromptHandled={handlePendingPromptHandled}
                  />
                </div>

                {/* Tab 2 — Summary */}
                <div
                  role="tabpanel"
                  className={
                    activeTab === "summary"
                      ? "flex h-full flex-col overflow-hidden bg-canvas/70"
                      : "hidden"
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3.5 py-2.5">
                    <div
                      role="group"
                      aria-label={t.summaryScopeLabel}
                      className="inline-flex rounded-xl border border-line bg-paper-alt p-0.5 text-xs"
                    >
                      <button
                        type="button"
                        aria-pressed={summaryScope === "document"}
                        onClick={() => {
                          setSummaryScope("document");
                          setSummaryError("");
                        }}
                        className={`min-h-7 rounded-lg px-2.5 py-1 font-medium transition ${
                          summaryScope === "document"
                            ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        {t.summaryWholeDocument}
                      </button>
                      <button
                        type="button"
                        aria-pressed={summaryScope === "page"}
                        onClick={() => {
                          setSummaryScope("page");
                          setSummaryError("");
                        }}
                        className={`min-h-7 rounded-lg px-2.5 py-1 font-medium tabular-nums transition ${
                          summaryScope === "page"
                            ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        {t.summaryCurrentPage(currentPage)}
                      </button>
                    </div>

                    {activeSummary && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleCopySummary}
                          className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-line bg-paper-alt px-2 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                        >
                          {summaryCopied ? (
                            <Check aria-hidden="true" className="h-3 w-3 text-success" />
                          ) : (
                            <Copy aria-hidden="true" className="h-3 w-3" />
                          )}
                          <span>{summaryCopied ? t.summaryCopied : t.summaryCopy}</span>
                        </button>
                        <button
                          type="button"
                          disabled={summaryLoading}
                          onClick={() => void handleGenerateSummary(true)}
                          className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 text-xs font-semibold text-hl-yellow-ink transition hover:brightness-95 disabled:opacity-50"
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={`h-3 w-3 ${summaryLoading ? "animate-spin" : ""}`}
                          />
                          {t.summaryRegenerate}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 overflow-y-auto p-4">
                    {!insightsMigrated && summaryScope === "document" && (
                      <p className="mb-3 rounded-xl border border-line bg-paper-alt px-3 py-2 text-[11px] text-subtle">
                        {t.insightsNotMigrated}
                      </p>
                    )}

                    {summaryError && (
                      <div
                        role="alert"
                        className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-3 py-2.5 text-xs text-danger"
                      >
                        <span>{getErrorText(summaryError, t)}</span>
                        <button
                          type="button"
                          onClick={() => void handleGenerateSummary(Boolean(activeSummary))}
                          className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
                        >
                          <RotateCcw aria-hidden="true" className="h-3 w-3" />
                          {t.retry}
                        </button>
                      </div>
                    )}

                    {summaryLoading && !activeSummary ? (
                      <div
                        role="status"
                        className="paper-card flex flex-col items-center gap-2.5 px-6 py-8 text-center"
                      >
                        <FileText className="h-7 w-7 animate-pulse text-accent" />
                        <p className="text-xs font-medium text-muted">{t.summaryLoading}</p>
                      </div>
                    ) : activeSummary ? (
                      <article className="relative rounded-2xl border border-hl-yellow-line/70 bg-warning-soft/75 p-4 shadow-2xs">
                        <WashiTape variant="yellow" className="-top-2.5 right-6 rotate-2" />
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-hl-yellow-line/70 pb-2">
                          <span className="font-display text-lg tracking-wide text-hl-yellow-ink">
                            {summaryScope === "page"
                              ? t.summaryPageNote(currentPage)
                              : t.summaryWholeDocument}
                          </span>
                          <span className="rounded-full border border-hl-yellow-line bg-hl-yellow px-2 py-0.5 text-[10px] font-semibold text-hl-yellow-ink">
                            {summaryLoading ? t.generating : t.summaryCachedBadge}
                          </span>
                        </div>
                        <MarkdownSummary content={activeSummary} />
                      </article>
                    ) : (
                      <div className="sticky-note mx-auto mt-4 max-w-xs p-5 text-center">
                        <WashiTape
                          variant="yellow"
                          className="-top-2.5 left-1/2 -translate-x-1/2"
                        />
                        <FileText
                          aria-hidden="true"
                          className="mx-auto h-7 w-7 text-hl-yellow-ink"
                        />
                        <p className="mt-2 font-display text-xl tracking-wide text-ink">
                          {summaryScope === "page"
                            ? t.summaryCurrentPage(currentPage)
                            : t.summaryWholeDocument}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">
                          {summaryScope === "page"
                            ? t.summaryEmptyPage(currentPage)
                            : t.summaryEmptyDoc}
                        </p>
                        <button
                          type="button"
                          disabled={summaryLoading}
                          onClick={() => void handleGenerateSummary(false)}
                          className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                        >
                          <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                          {t.summaryGenerate}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Tab 3 — Interactive Mindmap */}
                <div
                  role="tabpanel"
                  className={activeTab === "mindmap" ? "h-full" : "hidden"}
                >
                  <MindmapView
                    mindmap={mindmap}
                    loading={mindmapLoading}
                    error={mindmapError}
                    onGenerate={(force) => void handleGenerateMindmap(force)}
                    onSelectPage={handleMindmapSelectPage}
                  />
                </div>

                {/* Tab 4 — Study Pack */}
                <div
                  role="tabpanel"
                  className={activeTab === "study" ? "h-full" : "hidden"}
                >
                  {packsReady ? (
                    isSharedReadOnly && !initialPack ? (
                      <div className="flex h-full items-start justify-center overflow-y-auto bg-canvas/70 p-5">
                        <div className="sticky-note mt-4 max-w-xs p-5 text-center">
                          <WashiTape
                            variant="mint"
                            className="-top-2.5 left-1/2 -translate-x-1/2"
                          />
                          <Layers
                            aria-hidden="true"
                            className="mx-auto h-6 w-6 text-hl-mint-ink"
                          />
                          <p className="mt-2 font-display text-lg tracking-wide text-ink">
                            {gn.sharedNoPackTitle}
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-muted">
                            {gn.sharedNoPackBody}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <StudyPackPanel
                        key={initialPack?.id ?? doc.id}
                        documentId={doc.id}
                        pageCount={doc.page_count}
                        tocJson={doc.toc_json}
                        initialPack={initialPack}
                        initialCard={initialCard}
                        readOnly={isSharedReadOnly}
                        onSelectCitation={handleSelectCitation}
                      />
                    )
                  ) : (
                    <p role="status" className="p-4 text-sm text-muted">
                      {t.workspaceLoading}
                    </p>
                  )}
                </div>

                {/* Tab 5 — Group Slide Notes (shown when viewing in a study group) */}
                {group && (
                  <div
                    role="tabpanel"
                    className={activeTab === "notes" ? "h-full" : "hidden"}
                  >
                    <GroupSlideNotes
                      groupId={group.id}
                      groupName={group.name}
                      documentId={doc.id}
                      currentPage={currentPage}
                      currentUserId={accountId}
                      isGroupOwner={group.role === "owner"}
                      onSelectPage={handleMindmapSelectPage}
                    />
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>

        {/* Floating Circular SylloKite AI Launcher */}
        <button
          type="button"
          onClick={() => setAiOpen((open) => !open)}
          title={t.askSylloKiteAi}
          aria-label={t.askSylloKiteAi}
          aria-expanded={aiOpen}
          className={`no-print fixed bottom-5 right-5 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full border-2 border-hl-yellow-line bg-surface shadow-[var(--sk-paper-shadow-lift)] transition-transform duration-200 hover:-translate-y-0.5 hover:scale-105 active:scale-95 ${
            aiOpen && aiMode === "docked" ? "lg:hidden" : ""
          }`}
        >
          <BrandLogo size={34} />
        </button>
      </div>
    </AppShell>
  );
}
