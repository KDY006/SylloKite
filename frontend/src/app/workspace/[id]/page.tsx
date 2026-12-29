"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BookOpen,
  Check,
  Copy,
  FileText,
  KeyRound,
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
import { accountCopy } from "@/lib/account-copy";
import {
  AI_USED_EVENT,
  createDocumentNote,
  deleteDocumentNote,
  fetchAiQuota,
  fetchDocument,
  fetchDocumentGroups,
  fetchDocumentInsights,
  fetchDocumentNotes,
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
  isGroupsNotMigratedError,
  type ErrorMessage,
} from "@/lib/api";
import { groupNotesCopy } from "@/lib/group-notes-copy";
import { formatAiModelName } from "@/lib/messages";
import type {
  AiQuotaStatus,
  AiTocNode,
  Citation,
  DocumentMeta,
  MindmapNode,
  NoteRect,
  NoteSwatchColor,
  SelectToAskPayload,
  SlideNote,
  StudyGroupDetail,
  StudyGroupSummary,
  StudyPack,
} from "@/lib/types";

const PdfViewer = dynamic(
  () => import("@/components/PdfViewer").then((mod) => mod.PdfViewer),
  { ssr: false },
);

type WorkspaceMode = "pdf" | "summary" | "mindmap" | "study";
type PdfAiTab = "chat" | "notes";
type AiPanelMode = "floating" | "docked";

const AI_MIN_WIDTH = 320;
const AI_MAX_WIDTH = 560;
const AI_DEFAULT_WIDTH = 420;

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
  const [sharedGroups, setSharedGroups] = useState<StudyGroupSummary[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(groupId);
  const [fallbackGroup, setFallbackGroup] = useState<StudyGroupDetail | null>(null);
  const [error, setError] = useState<ErrorMessage | "">("");

  // Primary 4-mode workspace switcher (defaults to Read PDF)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("pdf");

  // SylloKite AI right panel in Read PDF mode (2 lightweight tabs: Q&A + Notes)
  // Default open (docked) on desktop (>= 1024px) once doc loads; closed on mobile (< 1024px).
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<AiPanelMode>("docked");
  const didInitAiOpenRef = useRef(false);
  const [activeTab, setActiveTab] = useState<PdfAiTab>("chat");
  const [aiPanelWidth, setAiPanelWidth] = useState<number>(AI_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const resizeDragRef = useRef<{ startX: number; startWidth: number } | null>(null);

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

  const [summaryScope, setSummaryScope] = useState<"document" | "range">("document");
  const [summaryStartPage, setSummaryStartPage] = useState<number>(1);
  const [summaryEndPage, setSummaryEndPage] = useState<number>(10);
  const [docSummary, setDocSummary] = useState<string | null>(null);
  const [rangeSummaries, setRangeSummaries] = useState<Record<string, string>>({});
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<ErrorMessage | "">("");
  const [summaryCopied, setSummaryCopied] = useState(false);

  const [mindmap, setMindmap] = useState<MindmapNode | null>(null);
  const [mindmapLoading, setMindmapLoading] = useState(false);
  const [mindmapError, setMindmapError] = useState<ErrorMessage | "">("");

  // Select-to-Ask -> ChatPanel wiring
  const [pendingPrompt, setPendingPrompt] = useState<PendingChatPrompt | null>(null);
  const promptSeqRef = useRef(0);

  // Lifted Document Notes (Personal + Group) & PDF highlight sync
  const [notesState, setNotesState] = useState<{
    key: string;
    items: SlideNote[];
    error: boolean;
    notMigrated: boolean;
  }>({
    key: "",
    items: [],
    error: false,
    notMigrated: false,
  });
  const [notesRefreshing, setNotesRefreshing] = useState(false);
  const [highlightedNoteId, setHighlightedNoteId] = useState<string | null>(null);
  const [highlightedNoteSeq, setHighlightedNoteSeq] = useState(0);

  // AI Quota indicator
  const [aiQuota, setAiQuota] = useState<AiQuotaStatus | null>(null);

  const activeGroup =
    sharedGroups.find((g) => g.id === activeGroupId) ??
    (fallbackGroup
      ? { id: fallbackGroup.id, name: fallbackGroup.name, role: fallbackGroup.role }
      : sharedGroups[0] ?? null);
  const effectiveGroupId = activeGroup?.id ?? activeGroupId ?? null;
  const notesKey = accountId ? `${documentId}:${effectiveGroupId ?? "personal"}` : "guest";
  const notesLoading = Boolean(accountId) && notesState.key !== notesKey;
  const documentNotes = accountId && notesState.key === notesKey ? notesState.items : [];
  const notesError = !notesLoading && notesState.error;
  const notesNotMigrated = !notesLoading && notesState.notMigrated;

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
        if (!didInitAiOpenRef.current) {
          didInitAiOpenRef.current = true;
          if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
            setAiMode("docked");
            setAiOpen(true);
          }
        }
        setSummaryEndPage(Math.min(Math.max(1, data.page_count), 10));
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
                  setWorkspaceMode("study");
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

          fetchDocumentGroups(documentId)
            .then((groups) => {
              if (!active) return;
              setSharedGroups(groups);
              if (groupId && groups.some((g) => g.id === groupId)) {
                setActiveGroupId(groupId);
              } else if (!groupId && groups.length > 0) {
                setActiveGroupId(groups[0].id);
              }
            })
            .catch(() => {
              // Group auto-detection is best-effort
            });

          if (groupId) {
            fetchGroupDetail(groupId)
              .then((detail) => {
                if (active) setFallbackGroup(detail);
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
    if (!accountId) return;
    let active = true;

    fetchDocumentNotes(documentId, { groupId: effectiveGroupId })
      .then((rows) => {
        if (!active) return;
        setNotesState({
          key: notesKey,
          items: rows,
          error: false,
          notMigrated: false,
        });
      })
      .catch((err) => {
        if (!active) return;
        if (isGroupsNotMigratedError(err)) {
          setNotesState({
            key: notesKey,
            items: [],
            error: false,
            notMigrated: true,
          });
        } else {
          setNotesState({
            key: notesKey,
            items: [],
            error: true,
            notMigrated: false,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [accountId, documentId, effectiveGroupId, notesKey]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;

    const loadQuota = () => {
      fetchAiQuota()
        .then((data) => {
          if (active) setAiQuota(data);
        })
        .catch(() => {
          // Quota display is best-effort
        });
    };

    loadQuota();
    window.addEventListener(AI_USED_EVENT, loadQuota);
    return () => {
      active = false;
      window.removeEventListener(AI_USED_EVENT, loadQuota);
    };
  }, [accountId]);

  useEffect(() => {
    if (!aiOpen || aiMode !== "floating" || workspaceMode !== "pdf") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAiOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aiOpen, aiMode, workspaceMode]);

  // Desktop resizable splitter drag handling
  useEffect(() => {
    if (!isResizing) return;

    const onPointerMove = (event: PointerEvent) => {
      const drag = resizeDragRef.current;
      if (!drag) return;
      const delta = drag.startX - event.clientX;
      const next = Math.max(AI_MIN_WIDTH, Math.min(AI_MAX_WIDTH, Math.round(drag.startWidth + delta)));
      setAiPanelWidth(next);
    };

    const onPointerUp = () => {
      resizeDragRef.current = null;
      setIsResizing(false);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [isResizing]);

  const handleSplitterPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    resizeDragRef.current = { startX: event.clientX, startWidth: aiPanelWidth };
    setIsResizing(true);
  };

  const handleSplitterKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setAiPanelWidth((w) => Math.min(AI_MAX_WIDTH, w + 24));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setAiPanelWidth((w) => Math.max(AI_MIN_WIDTH, w - 24));
    }
  };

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
      const needsSwitch = workspaceMode !== "pdf";
      if (needsSwitch) {
        setWorkspaceMode("pdf");
        window.setTimeout(() => {
          setActiveCitation({ ...citation });
          setCurrentPage(citation.page);
        }, 60);
      } else {
        setActiveCitation({ ...citation });
        setCurrentPage(citation.page);
      }
      closeOverlayOnSmallScreen();
    },
    [closeOverlayOnSmallScreen, workspaceMode],
  );

  const handleJumpToPdfPage = useCallback(
    (page: number) => {
      const needsSwitch = workspaceMode !== "pdf";
      if (needsSwitch) {
        setWorkspaceMode("pdf");
        window.setTimeout(() => {
          jumpToPage(page);
        }, 60);
      } else {
        jumpToPage(page);
      }
      closeOverlayOnSmallScreen();
    },
    [closeOverlayOnSmallScreen, jumpToPage, workspaceMode],
  );

  const handleRefreshNotes = useCallback(async () => {
    if (!accountId || notesRefreshing) return;
    setNotesRefreshing(true);
    try {
      const rows = await fetchDocumentNotes(documentId, { groupId: effectiveGroupId });
      setNotesState({
        key: notesKey,
        items: rows,
        error: false,
        notMigrated: false,
      });
    } catch (err) {
      if (isGroupsNotMigratedError(err)) {
        setNotesState({
          key: notesKey,
          items: [],
          error: false,
          notMigrated: true,
        });
      } else {
        setNotesState((prev) => ({
          ...prev,
          key: notesKey,
          error: true,
          notMigrated: false,
        }));
      }
    } finally {
      setNotesRefreshing(false);
    }
  }, [accountId, documentId, effectiveGroupId, notesKey, notesRefreshing]);

  const handleCreateHighlightNote = useCallback(
    async (input: {
      page_number: number;
      content: string;
      color: NoteSwatchColor;
      selected_text: string;
      rects_json: NoteRect[];
    }) => {
      const created = await createDocumentNote(documentId, {
        page_number: input.page_number,
        content: input.content,
        color: input.color,
        group_id: effectiveGroupId,
        selected_text: input.selected_text,
        rects_json: input.rects_json,
      });
      setNotesState((prev) => ({
        key: notesKey,
        items: [created, ...(prev.key === notesKey ? prev.items.filter((n) => n.id !== created.id) : [])],
        error: false,
        notMigrated: false,
      }));
    },
    [documentId, effectiveGroupId, notesKey],
  );

  const handleCreateSidebarNote = useCallback(
    async (input: {
      page_number: number;
      content: string;
      color: NoteSwatchColor;
    }) => {
      const created = await createDocumentNote(documentId, {
        page_number: input.page_number,
        content: input.content,
        color: input.color,
        group_id: effectiveGroupId,
      });
      setNotesState((prev) => ({
        key: notesKey,
        items: [created, ...(prev.key === notesKey ? prev.items.filter((n) => n.id !== created.id) : [])],
        error: false,
        notMigrated: false,
      }));
    },
    [documentId, effectiveGroupId, notesKey],
  );

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      await deleteDocumentNote(documentId, noteId);
      setNotesState((prev) => ({
        ...prev,
        items: prev.items.filter((n) => n.id !== noteId),
      }));
      setHighlightedNoteId((curr) => (curr === noteId ? null : curr));
    },
    [documentId],
  );

  const handleFocusNote = useCallback(
    (note: SlideNote) => {
      jumpToPage(note.page_number);
      setHighlightedNoteId(note.id);
      setHighlightedNoteSeq((seq) => seq + 1);
      closeOverlayOnSmallScreen();
    },
    [closeOverlayOnSmallScreen, jumpToPage],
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
      setWorkspaceMode("pdf");
      setActiveTab("chat");
      setAiOpen(true);
    },
    [t],
  );

  const handleToggleAiButton = useCallback(() => {
    if (workspaceMode !== "pdf") {
      setWorkspaceMode("pdf");
      setAiOpen(true);
      return;
    }
    setAiOpen((open) => !open);
  }, [workspaceMode]);

  const handlePendingPromptHandled = useCallback(() => {
    setPendingPrompt(null);
  }, []);

  const maxPageCount = doc?.page_count ?? 1;
  const boundedRangeStart = Math.max(1, Math.min(summaryStartPage, maxPageCount));
  const boundedRangeEnd = Math.max(boundedRangeStart, Math.min(summaryEndPage, maxPageCount));
  const rangeSummaryKey = `${boundedRangeStart}-${boundedRangeEnd}`;

  const handleGenerateSummary = useCallback(
    async (force = false) => {
      setSummaryLoading(true);
      setSummaryError("");
      try {
        const res = await generateDocumentSummary(
          documentId,
          summaryScope === "range"
            ? {
                scope: "range",
                start_page: boundedRangeStart,
                end_page: boundedRangeEnd,
                force,
              }
            : { scope: "document", force },
          locale,
        );
        if (res.scope === "range") {
          const key = `${res.start_page ?? boundedRangeStart}-${res.end_page ?? boundedRangeEnd}`;
          setRangeSummaries((prev) => ({ ...prev, [key]: res.summary_md }));
        } else {
          setDocSummary(res.summary_md);
        }
      } catch (err) {
        setSummaryError(getApiError(err, "summaryError"));
      } finally {
        setSummaryLoading(false);
      }
    },
    [boundedRangeEnd, boundedRangeStart, documentId, locale, summaryScope],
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
    summaryScope === "document" ? docSummary : rangeSummaries[rangeSummaryKey] ?? null;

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
  const quotaRatio =
    aiQuota && aiQuota.rpd_limit > 0 ? aiQuota.rpd_used / aiQuota.rpd_limit : 0;
  const quotaPercent = Math.min(100, Math.max(0, Math.round(quotaRatio * 100)));
  const quotaTone =
    quotaRatio > 0.9 ? "danger" : quotaRatio >= 0.7 ? "warning" : "mint";

  const aiPanelContainerClass =
    aiMode === "docked"
      ? "no-print fixed inset-x-2.5 bottom-3 z-40 flex h-[min(78dvh,620px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:h-[min(640px,calc(100%-1.5rem))] sm:w-[440px] lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[var(--ai-dock-w)] lg:shrink-0 lg:rounded-none lg:border-0 lg:border-l lg:border-line lg:shadow-none"
      : "no-print fixed inset-x-2.5 bottom-3 z-40 flex h-[min(78dvh,620px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:h-[min(640px,calc(100%-1.5rem))] sm:w-[440px]";

  const aiPanelStyle =
    aiMode === "docked"
      ? ({ "--ai-dock-w": `${aiPanelWidth}px` } as CSSProperties)
      : undefined;

  const modePills: Array<{
    id: WorkspaceMode;
    label: string;
    icon: typeof BookOpen;
    activeClass: string;
  }> = [
    {
      id: "pdf",
      label: t.workspaceModePdf,
      icon: BookOpen,
      activeClass: "border-hl-sky-line bg-hl-sky text-hl-sky-ink shadow-2xs",
    },
    {
      id: "summary",
      label: t.aiTabSummary,
      icon: FileText,
      activeClass: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-2xs",
    },
    {
      id: "mindmap",
      label: t.aiTabMindmap,
      icon: Network,
      activeClass: "border-hl-pink-line bg-hl-pink text-hl-pink-ink shadow-2xs",
    },
    {
      id: "study",
      label: t.aiTabStudyPack,
      icon: Layers,
      activeClass: "border-hl-mint-line bg-hl-mint text-hl-mint-ink shadow-2xs",
    },
  ];

  return (
    <AppShell defaultCollapsed={true} fullBleed={true} mobileTitle={doc.title}>
      <div
        className={`flex h-full flex-col overflow-hidden bg-paper-alt ${
          isResizing ? "select-none" : ""
        }`}
      >
        {/* Document Header + 4-Mode Workspace Switcher */}
        <header className="no-print flex flex-col gap-2 border-b border-line bg-surface px-4 py-2 lg:flex-row lg:items-center lg:justify-between lg:gap-3">
          {/* Title & Meta */}
          <div className="flex min-w-0 items-center justify-between gap-2 lg:max-w-[34%] lg:flex-1">
            <div className="min-w-0 flex-1 truncate">
              <h1 className="truncate font-display text-xl leading-tight tracking-wide text-ink">
                {doc.title}
              </h1>
              <p className="tabular-nums text-xs text-subtle">
                {t.pages(doc.page_count)} · {t.tokenCount(doc.token_estimate)}
              </p>
            </div>

            {/* Compact mobile AI button (always visible across all 4 modes) */}
            <button
              type="button"
              onClick={handleToggleAiButton}
              title={t.askSylloKiteAi}
              aria-label={t.askSylloKiteAi}
              aria-expanded={workspaceMode === "pdf" && aiOpen}
              className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold shadow-2xs transition hover:brightness-95 lg:hidden ${
                workspaceMode === "pdf" && aiOpen
                  ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink ring-2 ring-hl-sky-line/40"
                  : "border-hl-sky-line/85 bg-hl-sky/45 text-hl-sky-ink hover:bg-hl-sky/80"
              }`}
            >
              <BrandLogo size={18} />
              <span className="hidden sm:inline">{t.aiAssistantTitle}</span>
            </button>
          </div>

          {/* 4-Pill Mode Switcher (horizontally scrollable on 390px mobile) */}
          <nav
            aria-label={t.workspaceModeNav}
            className="flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:pb-0"
          >
            <div
              role="tablist"
              aria-label={t.workspaceModeNav}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-paper-alt p-0.5"
            >
              {modePills.map((pill) => {
                const Icon = pill.icon;
                const active = workspaceMode === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setWorkspaceMode(pill.id)}
                    className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? pill.activeClass
                        : "border-transparent text-muted hover:bg-surface/80 hover:text-ink"
                    }`}
                  >
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span>{pill.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Right Context Badges & Desktop SylloKite AI Toggle */}
          <div className="hidden shrink-0 items-center gap-1.5 lg:flex">
            {isSharedReadOnly && (
              <span className="inline-flex items-center rounded-full border border-hl-sky-line bg-hl-sky/80 px-2.5 py-1 text-[11px] font-semibold text-hl-sky-ink">
                {gn.sharedReadOnlyBadge}
              </span>
            )}
            {activeGroup && (
              <>
                {sharedGroups.length > 1 ? (
                  <div className="inline-flex min-h-8 items-center gap-1 rounded-full border border-hl-pink-line bg-hl-pink px-2.5 py-0.5 text-xs font-semibold text-hl-pink-ink shadow-2xs">
                    <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <select
                      aria-label={gn.switchGroupLabel}
                      value={activeGroup.id}
                      onChange={(e) => setActiveGroupId(e.target.value)}
                      className="max-w-[150px] cursor-pointer truncate bg-transparent pr-1 text-xs font-semibold text-hl-pink-ink focus:outline-none"
                    >
                      {sharedGroups.map((g) => (
                        <option key={g.id} value={g.id} className="bg-surface text-ink">
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <Link
                    href={`/groups/${activeGroup.id}`}
                    title={gn.openGroupTitle}
                    className="inline-flex min-h-8 max-w-[190px] items-center gap-1.5 rounded-full border border-hl-pink-line bg-hl-pink px-3 py-1 text-xs font-semibold text-hl-pink-ink shadow-2xs transition hover:brightness-95"
                  >
                    <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {gn.groupBadgePrefix} {activeGroup.name}
                    </span>
                  </Link>
                )}
              </>
            )}
            <button
              type="button"
              onClick={handleToggleAiButton}
              title={t.askSylloKiteAi}
              aria-label={t.askSylloKiteAi}
              aria-expanded={workspaceMode === "pdf" && aiOpen}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold shadow-2xs transition hover:brightness-95 ${
                workspaceMode === "pdf" && aiOpen
                  ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink ring-2 ring-hl-sky-line/40"
                  : "border-hl-sky-line/85 bg-hl-sky/45 text-hl-sky-ink hover:bg-hl-sky/80"
              }`}
            >
              <BrandLogo size={18} />
              <span>{t.aiAssistantTitle}</span>
            </button>
          </div>
        </header>

        {doc.is_scanned_like && (
          <div className="no-print border-b border-warning-line bg-warning-soft px-4 py-2 text-xs text-warning">
            {t.scannedNotice}
          </div>
        )}

        {/* MODE 1: Read PDF + Resizable SylloKite AI Pane (Q&A + Notes) */}
        <div
          className={
            workspaceMode === "pdf"
              ? "relative flex min-h-0 flex-1 overflow-hidden"
              : "hidden"
          }
        >
          <div className="h-full min-w-0 flex-1 overflow-hidden">
            {pdfUrl && !pdfFailed ? (
              <PdfViewer
                pdfUrl={pdfUrl}
                activeCitation={activeCitation}
                onClearCitation={() => setActiveCitation(null)}
                targetPage={targetPage}
                onPageChange={setCurrentPage}
                initialAiToc={aiToc}
                onGenerateAiToc={handleGenerateAiToc}
                onSelectToAsk={handleSelectToAsk}
                notes={documentNotes}
                currentUserId={accountId}
                isGroupOwner={activeGroup?.role === "owner"}
                highlightedNoteId={highlightedNoteId}
                highlightedNoteSeq={highlightedNoteSeq}
                onCreateHighlightNote={accountId ? handleCreateHighlightNote : undefined}
                onDeleteHighlightNote={accountId ? handleDeleteNote : undefined}
              />
            ) : (
              <p className="p-4 text-sm text-muted">
                {pdfFailed ? t.pdfLoadError : t.pdfLoading}
              </p>
            )}
          </div>

          {/* Desktop Resizable Splitter (only when docked) */}
          {aiOpen && aiMode === "docked" && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t.workspaceResizeHandle}
              aria-valuemin={AI_MIN_WIDTH}
              aria-valuemax={AI_MAX_WIDTH}
              aria-valuenow={aiPanelWidth}
              tabIndex={0}
              onPointerDown={handleSplitterPointerDown}
              onKeyDown={handleSplitterKeyDown}
              className={`no-print group hidden w-2 shrink-0 cursor-col-resize items-center justify-center bg-paper-alt transition-colors hover:bg-hl-sky/50 focus:outline-none focus-visible:bg-hl-sky/70 lg:flex ${
                isResizing ? "bg-hl-sky/70" : ""
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-10 w-1 rounded-full transition-colors ${
                  isResizing
                    ? "bg-accent"
                    : "bg-line-strong/80 group-hover:bg-accent"
                }`}
              />
            </div>
          )}

          {/* Keep AI panel mounted across open/close and mode switches so chat history & notes state stay intact */}
          <aside
            aria-label={t.aiAssistantTitle}
            style={aiOpen ? aiPanelStyle : undefined}
            className={aiOpen ? aiPanelContainerClass : "hidden"}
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

              {/* Focused 2-Tab Bar: Q&A + Notes */}
              <div
                role="tablist"
                aria-label={t.aiAssistantTitle}
                className="grid grid-cols-2 gap-1.5 border-b border-line bg-paper-alt px-2.5 pt-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "chat"}
                  onClick={() => setActiveTab("chat")}
                  className={`index-tab-top flex items-center justify-center gap-1.5 rounded-t-xl border border-b-0 px-3 py-2 text-xs font-semibold ${
                    activeTab === "chat"
                      ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                      : "border-line bg-surface/65 text-subtle hover:bg-hl-sky/45 hover:text-ink"
                  }`}
                >
                  <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.aiTabQa}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "notes"}
                  onClick={() => setActiveTab("notes")}
                  className={`index-tab-top flex items-center justify-center gap-1.5 rounded-t-xl border border-b-0 px-3 py-2 text-xs font-semibold ${
                    activeTab === "notes"
                      ? "border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] text-hl-yellow-ink shadow-[1px_-2px_6px_rgba(43,43,43,0.05)]"
                      : "border-line bg-surface/65 text-subtle hover:bg-hl-yellow/45 hover:text-ink"
                  }`}
                >
                  <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>{activeGroup ? gn.groupNotesTab : gn.notesTabPersonal}</span>
                  {documentNotes.length > 0 && (
                    <span className="rounded-full bg-surface/80 px-1.5 py-0.25 font-mono text-[10px] font-bold tabular-nums text-ink">
                      {documentNotes.length}
                    </span>
                  )}
                </button>
              </div>

              {/* 2-Tab Body */}
              <div className="min-h-0 flex-1 overflow-hidden bg-surface">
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
                    isVisible={workspaceMode === "pdf" && aiOpen && activeTab === "chat"}
                  />
                </div>

                <div
                  role="tabpanel"
                  className={activeTab === "notes" ? "h-full" : "hidden"}
                >
                  {accountId ? (
                    <GroupSlideNotes
                      key={notesKey}
                      groupId={activeGroup?.id ?? null}
                      groupName={activeGroup?.name ?? null}
                      currentPage={currentPage}
                      currentUserId={accountId}
                      isGroupOwner={activeGroup?.role === "owner"}
                      notes={documentNotes}
                      loading={notesLoading}
                      loadError={notesError}
                      notMigrated={notesNotMigrated}
                      refreshing={notesRefreshing}
                      activeNoteId={highlightedNoteId}
                      onRefresh={handleRefreshNotes}
                      onCreateNote={handleCreateSidebarNote}
                      onDeleteNote={handleDeleteNote}
                      onSelectPage={handleJumpToPdfPage}
                      onFocusNote={handleFocusNote}
                    />
                  ) : (
                    <div className="flex h-full items-start justify-center overflow-y-auto bg-canvas/70 p-5">
                      <div className="sticky-note mt-4 max-w-xs p-5 text-center">
                        <WashiTape
                          variant="yellow"
                          className="-top-2.5 left-1/2 -translate-x-1/2"
                        />
                        <StickyNote
                          aria-hidden="true"
                          className="mx-auto h-6 w-6 text-hl-yellow-ink"
                        />
                        <p className="mt-2 font-display text-lg tracking-wide text-ink">
                          {gn.notesTabPersonal}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">
                          {accountCopy[locale].loginRequired}
                        </p>
                        <Link
                          href="/?auth=login"
                          className="mt-4 inline-flex min-h-9 items-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                        >
                          {accountCopy[locale].login}
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Compact AI Quota Footer Strip */}
              {aiQuota && (
                <div
                  aria-label={t.aiQuotaAriaLabel}
                  className="border-t border-dashed border-line bg-paper-alt/90 px-3.5 py-2"
                >
                  {aiQuota.is_byok ? (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex shrink-0 items-center rounded-full border border-hl-mint-line bg-hl-mint px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide text-hl-mint-ink">
                          {t.aiQuotaByokBadge}
                        </span>
                        <span className="truncate font-medium text-ink">
                          {formatAiModelName(aiQuota.model)}
                        </span>
                      </div>
                      <span className="shrink-0 text-subtle">{t.aiQuotaByokHint}</span>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
                        <span className="min-w-0 truncate font-medium text-muted">
                          <span className="text-ink">{formatAiModelName(aiQuota.model)}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={`font-mono tabular-nums ${
                              quotaTone === "danger"
                                ? "font-semibold text-danger"
                                : quotaTone === "warning"
                                  ? "font-semibold text-warning"
                                  : "text-muted"
                            }`}
                          >
                            {t.aiQuotaToday(aiQuota.rpd_used, aiQuota.rpd_limit)}
                          </span>
                        </span>

                        {quotaTone === "danger" && (
                          <Link
                            href="/settings"
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-danger-line bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger transition hover:opacity-90"
                          >
                            <KeyRound aria-hidden="true" className="h-2.5 w-2.5" />
                            <span>{t.aiQuotaAddKey}</span>
                          </Link>
                        )}
                      </div>

                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-inset">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            quotaTone === "danger"
                              ? "bg-danger"
                              : quotaTone === "warning"
                                ? "bg-warning"
                                : "bg-success"
                          }`}
                          style={{ width: `${quotaPercent}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </aside>
        </div>

        {/* MODE 2: Full-Screen Summary Study Sheet */}
        {workspaceMode === "summary" && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas/70">
            {/* Summary Controls Bar */}
            <div className="no-print border-b border-line bg-surface px-4 py-3 sm:px-8">
              <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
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
                      className={`min-h-8 rounded-lg px-3 py-1 font-semibold transition ${
                        summaryScope === "document"
                          ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      {t.summaryWholeDocument}
                    </button>
                    <button
                      type="button"
                      aria-pressed={summaryScope === "range"}
                      onClick={() => {
                        setSummaryScope("range");
                        setSummaryError("");
                      }}
                      className={`min-h-8 rounded-lg px-3 py-1 font-semibold transition ${
                        summaryScope === "range"
                          ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                          : "text-muted hover:text-ink"
                      }`}
                    >
                      {t.summaryPageRangeMode}
                    </button>
                  </div>

                  {summaryScope === "range" && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label htmlFor="summary-start-page" className="font-medium text-muted">
                        {t.summaryFromPage}
                      </label>
                      <input
                        id="summary-start-page"
                        type="number"
                        min={1}
                        max={doc.page_count}
                        value={summaryStartPage}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(doc.page_count, Number(e.target.value) || 1));
                          setSummaryStartPage(v);
                          if (v > summaryEndPage) setSummaryEndPage(v);
                        }}
                        className="w-18 rounded-lg border border-line-strong bg-canvas px-2 py-1 font-mono text-xs tabular-nums text-ink focus:border-accent"
                      />
                      <span aria-hidden="true" className="text-subtle">
                        →
                      </span>
                      <label htmlFor="summary-end-page" className="font-medium text-muted">
                        {t.summaryToPage}
                      </label>
                      <input
                        id="summary-end-page"
                        type="number"
                        min={boundedRangeStart}
                        max={doc.page_count}
                        value={summaryEndPage}
                        onChange={(e) => {
                          const v = Math.max(
                            boundedRangeStart,
                            Math.min(doc.page_count, Number(e.target.value) || doc.page_count),
                          );
                          setSummaryEndPage(v);
                        }}
                        className="w-18 rounded-lg border border-line-strong bg-canvas px-2 py-1 font-mono text-xs tabular-nums text-ink focus:border-accent"
                      />
                      <button
                        type="button"
                        disabled={summaryLoading}
                        onClick={() => void handleGenerateSummary(false)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                      >
                        <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{summaryLoading ? t.generating : t.summaryGenerate}</span>
                      </button>
                    </div>
                  )}
                </div>

                {activeSummary && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopySummary}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-line bg-paper-alt px-3 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                    >
                      {summaryCopied ? (
                        <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                      ) : (
                        <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                      <span>{summaryCopied ? t.summaryCopied : t.summaryCopy}</span>
                    </button>
                    <button
                      type="button"
                      disabled={summaryLoading}
                      onClick={() => void handleGenerateSummary(true)}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-hl-yellow-line bg-hl-yellow px-3 py-1 text-xs font-semibold text-hl-yellow-ink transition hover:brightness-95 disabled:opacity-50"
                    >
                      <RefreshCw
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 ${summaryLoading ? "animate-spin" : ""}`}
                      />
                      <span>{t.summaryRegenerate}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Summary Notebook Sheet */}
            <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
              <div className="mx-auto max-w-4xl">
                {!insightsMigrated && summaryScope === "document" && (
                  <p className="mb-4 rounded-xl border border-line bg-paper-alt px-3.5 py-2 text-xs text-subtle">
                    {t.insightsNotMigrated}
                  </p>
                )}

                {summaryError && (
                  <div
                    role="alert"
                    className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger"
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
                    className="paper-card mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-12 text-center"
                  >
                    <FileText className="h-8 w-8 animate-pulse text-accent" />
                    <p className="text-sm font-medium text-muted">{t.summaryLoading}</p>
                  </div>
                ) : activeSummary ? (
                  <article className="paper-card relative p-6 sm:p-8">
                    <WashiTape variant="yellow" className="-top-2.5 right-10 rotate-2" />
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-line pb-3">
                      <span className="font-display text-2xl tracking-wide text-ink">
                        {summaryScope === "range"
                          ? t.summaryRangeNote(boundedRangeStart, boundedRangeEnd)
                          : t.summaryWholeDocument}
                      </span>
                      <span className="rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 text-xs font-semibold text-hl-yellow-ink">
                        {summaryLoading ? t.generating : t.summaryCachedBadge}
                      </span>
                    </div>
                    <MarkdownSummary
                      content={activeSummary}
                      onSelectPage={handleJumpToPdfPage}
                    />
                  </article>
                ) : (
                  <div className="sticky-note mx-auto mt-6 max-w-md p-7 text-center">
                    <WashiTape
                      variant="yellow"
                      className="-top-2.5 left-1/2 -translate-x-1/2"
                    />
                    <FileText
                      aria-hidden="true"
                      className="mx-auto h-8 w-8 text-hl-yellow-ink"
                    />
                    <p className="mt-2.5 font-display text-2xl tracking-wide text-ink">
                      {summaryScope === "range"
                        ? t.summaryRangeNote(boundedRangeStart, boundedRangeEnd)
                        : t.summaryWholeDocument}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted">
                      {summaryScope === "range"
                        ? t.summaryEmptyRange(boundedRangeStart, boundedRangeEnd)
                        : t.summaryEmptyDoc}
                    </p>
                    <button
                      type="button"
                      disabled={summaryLoading}
                      onClick={() => void handleGenerateSummary(false)}
                      className="mt-5 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                      {t.summaryGenerate}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* MODE 3: Full-Screen Interactive SVG Mindmap */}
        {workspaceMode === "mindmap" && (
          <div className="min-h-0 flex-1 overflow-hidden bg-surface">
            <MindmapView
              mindmap={mindmap}
              loading={mindmapLoading}
              error={mindmapError}
              onGenerate={(force) => void handleGenerateMindmap(force)}
              onSelectPage={handleJumpToPdfPage}
            />
          </div>
        )}

        {/* MODE 4: Full-Screen Study Pack (Summary, Flashcards, Quizzes) */}
        {workspaceMode === "study" && (
          <div className="min-h-0 flex-1 overflow-hidden">
            {packsReady ? (
              isSharedReadOnly && !initialPack ? (
                <div className="flex h-full items-start justify-center overflow-y-auto bg-canvas/70 p-6">
                  <div className="sticky-note mt-8 max-w-sm p-6 text-center">
                    <WashiTape
                      variant="mint"
                      className="-top-2.5 left-1/2 -translate-x-1/2"
                    />
                    <Layers
                      aria-hidden="true"
                      className="mx-auto h-7 w-7 text-hl-mint-ink"
                    />
                    <p className="mt-2.5 font-display text-xl tracking-wide text-ink">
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
                  onSelectPage={handleJumpToPdfPage}
                />
              )
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-muted">
                <p role="status">{t.workspaceLoading}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
