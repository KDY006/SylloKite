"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  FileText,
  Layers,
  MessageSquare,
  Minimize2,
  Network,
  PanelLeft,
  PanelRight,
  RefreshCw,
  RotateCcw,
  Sparkles,
  StickyNote,
  Users,
  X,
} from "lucide-react";
import { AiQuotaStrip } from "@/components/AiQuotaStrip";
import { AppShell } from "@/components/AppShell";
import { BrandLogo } from "@/components/BrandLogo";
import { ChatPanel, type PendingChatPrompt } from "@/components/ChatPanel";
import { GroupSlideNotes } from "@/components/GroupSlideNotes";
import { WashiTape } from "@/components/JournalDecor";
import { MarkdownSummary } from "@/components/MarkdownSummary";
import { MindmapView } from "@/components/MindmapView";
import { usePreferences } from "@/components/Preferences";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import { WorkspaceMultiChat } from "@/components/WorkspaceMultiChat";
import { accountCopy } from "@/lib/account-copy";
import {
  createDocumentNote,
  deleteDocumentNote,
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
import type {
  AiTocNode,
  Citation,
  DocumentMeta,
  Folder,
  FolderColor,
  LibraryDocument,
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

const FOLDER_DOT_TONE: Record<FolderColor, string> = {
  yellow: "bg-hl-yellow border-hl-yellow-line",
  mint: "bg-hl-mint border-hl-mint-line",
  pink: "bg-hl-pink border-hl-pink-line",
  sky: "bg-hl-sky border-hl-sky-line",
};

interface PendingCrossDocJump {
  docId: string;
  page?: number;
  citation?: Citation;
}

export interface FolderWorkspaceContext {
  folder: Folder;
  documents: LibraryDocument[];
  selectedDocIds: string[];
  leftSidebarOpen: boolean;
  onToggleLeftSidebar: () => void;
  leftSidebarNode: ReactNode;
  emptyCenterNode: ReactNode;
  onSelectActiveDoc: (docId: string) => void;
  onEnsureDocSelectedForAi: (docId: string) => void;
  onActivePageChange?: (docId: string, page: number) => void;
}

export interface WorkspaceCoreProps {
  activeDocumentId: string | null;
  accountId?: string;
  groupId?: string | null;
  initialPage?: number | null;
  initialPackId?: string | null;
  initialCardIndex?: number;
  preloadedDocument?: DocumentMeta | null;
  folderContext?: FolderWorkspaceContext;
}

export function WorkspaceCore({
  activeDocumentId,
  accountId,
  groupId = null,
  initialPage = null,
  initialPackId = null,
  initialCardIndex = 0,
  preloadedDocument = null,
  folderContext,
}: WorkspaceCoreProps) {
  const { locale, t } = usePreferences();
  const gn = groupNotesCopy[locale];

  // Active document state keyed by loadedDocId so switching PDFs never requires sync reset in effects
  const [loadedDocId, setLoadedDocId] = useState<string | null>(
    preloadedDocument?.id ?? null,
  );
  const [docData, setDocData] = useState<DocumentMeta | null>(preloadedDocument);
  const [docError, setDocError] = useState<{ forId: string; err: ErrorMessage | "" } | null>(null);
  const [pdfState, setPdfState] = useState<{ forId: string; url: string; failed: boolean }>({
    forId: "",
    url: "",
    failed: false,
  });

  const [sharedGroups, setSharedGroups] = useState<{ forId: string; items: StudyGroupSummary[] }>({
    forId: "",
    items: [],
  });
  const [activeGroupId, setActiveGroupId] = useState<string | null>(groupId);
  const [fallbackGroup, setFallbackGroup] = useState<StudyGroupDetail | null>(null);

  // Primary 4-mode workspace switcher (defaults to Read PDF)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>("pdf");

  // SylloKite AI right panel in Read PDF mode (2 tabs: Q&A + Notes)
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<AiPanelMode>("docked");
  const didInitAiOpenRef = useRef(false);
  const [activeTab, setActiveTab] = useState<PdfAiTab>("chat");
  const [aiPanelWidth, setAiPanelWidth] = useState<number>(AI_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const resizeDragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // PDF viewer coordination (keyed by activeDocumentId)
  const [activeCitationState, setActiveCitationState] = useState<{
    forId: string;
    citation: Citation | null;
  }>({ forId: "", citation: null });
  const [currentPageState, setCurrentPageState] = useState<{ forId: string; page: number }>({
    forId: activeDocumentId ?? "",
    page: initialPage ?? 1,
  });
  const [targetPageState, setTargetPageState] = useState<{
    forId: string;
    page: number;
    seq: number;
  } | null>(null);
  const pageSeqRef = useRef(0);
  const didApplyInitialPageRef = useRef(false);
  const pendingCrossDocJumpRef = useRef<PendingCrossDocJump | null>(null);

  // Study pack deep-link & latest pack (keyed by docId)
  const [packState, setPackState] = useState<{
    forId: string;
    pack: StudyPack | null;
    card: number;
    ready: boolean;
  }>({
    forId: "",
    pack: null,
    card: 0,
    ready: !accountId,
  });

  // Document insights (TOC, Summary, Mindmap — keyed by docId)
  const [insightsState, setInsightsState] = useState<{
    forId: string;
    toc: AiTocNode[] | null;
    docSummary: string | null;
    rangeSummaries: Record<string, string>;
    mindmap: MindmapNode | null;
    migrated: boolean;
  }>({
    forId: "",
    toc: null,
    docSummary: null,
    rangeSummaries: {},
    mindmap: null,
    migrated: true,
  });

  const [summaryScope, setSummaryScope] = useState<"document" | "range">("document");
  const [summaryStartPage, setSummaryStartPage] = useState<number>(1);
  const [summaryEndPage, setSummaryEndPage] = useState<number>(10);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<ErrorMessage | "">("");
  const [summaryCopied, setSummaryCopied] = useState(false);
  const summaryCopyTimerRef = useRef<number | null>(null);

  const [mindmapLoading, setMindmapLoading] = useState(false);
  const [mindmapError, setMindmapError] = useState<ErrorMessage | "">("");

  // Select-to-Ask -> Chat wiring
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

  // Derived active-document values (never leak stale data from previous PDF)
  const doc = activeDocumentId && loadedDocId === activeDocumentId ? docData : null;
  const error = activeDocumentId && docError?.forId === activeDocumentId ? docError.err : "";
  const pdfUrl = activeDocumentId && pdfState.forId === activeDocumentId ? pdfState.url : "";
  const pdfFailed =
    Boolean(activeDocumentId) && pdfState.forId === activeDocumentId && pdfState.failed;
  const activeCitation =
    activeDocumentId && activeCitationState.forId === activeDocumentId
      ? activeCitationState.citation
      : null;
  const currentPage =
    activeDocumentId && currentPageState.forId === activeDocumentId ? currentPageState.page : 1;
  const targetPage =
    activeDocumentId && targetPageState?.forId === activeDocumentId
      ? { page: targetPageState.page, seq: targetPageState.seq }
      : null;

  const docSharedGroups =
    activeDocumentId && sharedGroups.forId === activeDocumentId ? sharedGroups.items : [];
  const activeGroup =
    docSharedGroups.find((g) => g.id === activeGroupId) ??
    (fallbackGroup
      ? { id: fallbackGroup.id, name: fallbackGroup.name, role: fallbackGroup.role }
      : docSharedGroups[0] ?? null);
  const effectiveGroupId = activeGroup?.id ?? activeGroupId ?? null;

  const notesKey =
    accountId && activeDocumentId
      ? `${activeDocumentId}:${effectiveGroupId ?? "personal"}`
      : "guest";
  const notesLoading = Boolean(accountId && activeDocumentId) && notesState.key !== notesKey;
  const documentNotes =
    accountId && activeDocumentId && notesState.key === notesKey ? notesState.items : [];
  const notesError = !notesLoading && notesState.error;
  const notesNotMigrated = !notesLoading && notesState.notMigrated;

  const aiToc = activeDocumentId && insightsState.forId === activeDocumentId ? insightsState.toc : null;
  const docSummary =
    activeDocumentId && insightsState.forId === activeDocumentId ? insightsState.docSummary : null;
  const rangeSummaries =
    activeDocumentId && insightsState.forId === activeDocumentId
      ? insightsState.rangeSummaries
      : {};
  const mindmap =
    activeDocumentId && insightsState.forId === activeDocumentId ? insightsState.mindmap : null;
  const insightsMigrated =
    activeDocumentId && insightsState.forId === activeDocumentId ? insightsState.migrated : true;

  const initialPack =
    activeDocumentId && packState.forId === activeDocumentId ? packState.pack : null;
  const initialCard =
    activeDocumentId && packState.forId === activeDocumentId ? packState.card : 0;
  const packsReady =
    !accountId || (Boolean(activeDocumentId) && packState.forId === activeDocumentId && packState.ready);

  const onActivePageChangeRef = useRef(folderContext?.onActivePageChange);
  useEffect(() => {
    onActivePageChangeRef.current = folderContext?.onActivePageChange;
  });

  // Auto-open docked AI panel on desktop (>= 1024px) once on initial mount
  useEffect(() => {
    if (didInitAiOpenRef.current) return;
    if (!doc && !folderContext) return;
    didInitAiOpenRef.current = true;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches) {
      const timer = window.setTimeout(() => {
        setAiMode("docked");
        setAiOpen(true);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [doc, folderContext]);

  // Load active document metadata, signed PDF URL, study packs, insights & groups
  useEffect(() => {
    if (!activeDocumentId) return;
    let active = true;
    let renewal: ReturnType<typeof setTimeout> | undefined;

    const loadTicket = async (docId: string) => {
      try {
        const pdf = await fetchPrivatePdfUrl(docId);
        if (!active) return;
        setPdfState({ forId: docId, url: pdf.url, failed: false });
        renewal = setTimeout(() => void loadTicket(docId), Math.max(10, pdf.expiresIn - 60) * 1000);
      } catch {
        if (active) setPdfState({ forId: docId, url: "", failed: true });
      }
    };

    const docPromise =
      preloadedDocument && preloadedDocument.id === activeDocumentId
        ? Promise.resolve(preloadedDocument)
        : fetchDocument(activeDocumentId);

    docPromise
      .then((data) => {
        if (!active) return;
        setLoadedDocId(data.id);
        setDocData(data);
        setDocError(null);
        setSummaryStartPage(1);
        setSummaryEndPage(Math.min(Math.max(1, data.page_count), 10));
        setSummaryError("");
        setMindmapError("");

        // Handle cross-document citation/page jump queued before this doc loaded
        const pendingJump = pendingCrossDocJumpRef.current;
        if (pendingJump && pendingJump.docId === data.id) {
          pendingCrossDocJumpRef.current = null;
          if (pendingJump.citation) {
            setActiveCitationState({ forId: data.id, citation: { ...pendingJump.citation } });
            setCurrentPageState({ forId: data.id, page: pendingJump.citation.page });
          } else if (
            typeof pendingJump.page === "number" &&
            pendingJump.page >= 1 &&
            pendingJump.page <= data.page_count
          ) {
            pageSeqRef.current += 1;
            setCurrentPageState({ forId: data.id, page: pendingJump.page });
            setTargetPageState({
              forId: data.id,
              page: pendingJump.page,
              seq: pageSeqRef.current,
            });
          }
        } else if (
          !didApplyInitialPageRef.current &&
          initialPage !== null &&
          initialPage >= 1 &&
          initialPage <= data.page_count &&
          !initialPackId
        ) {
          didApplyInitialPageRef.current = true;
          pageSeqRef.current += 1;
          setCurrentPageState({ forId: data.id, page: initialPage });
          setTargetPageState({
            forId: data.id,
            page: initialPage,
            seq: pageSeqRef.current,
          });
        } else {
          setCurrentPageState({ forId: data.id, page: 1 });
        }

        if (data.is_sample) {
          setPdfState({ forId: data.id, url: getDocumentPdfUrl(data.id), failed: false });
        } else {
          void loadTicket(data.id);
        }

        if (accountId) {
          (initialPackId ? fetchOwnedPack(initialPackId) : fetchLatestPack(data.id))
            .then((pack) => {
              if (!active) return;
              if (pack && pack.document_id === data.id) {
                const boundedCard =
                  initialPackId &&
                  Number.isInteger(initialCardIndex) &&
                  initialCardIndex >= 0 &&
                  initialCardIndex < pack.flashcards.length
                    ? initialCardIndex
                    : 0;
                setPackState({ forId: data.id, pack, card: boundedCard, ready: true });
                if (initialPackId) {
                  setWorkspaceMode("study");
                }
              } else {
                setPackState({ forId: data.id, pack: null, card: 0, ready: true });
              }
            })
            .catch(() => {
              if (active) setPackState({ forId: data.id, pack: null, card: 0, ready: true });
            });

          fetchDocumentInsights(data.id)
            .then((insights) => {
              if (!active) return;
              setInsightsState({
                forId: data.id,
                toc: insights.toc ?? null,
                docSummary: insights.summary_md ?? null,
                rangeSummaries: {},
                mindmap: insights.mindmap ?? null,
                migrated: insights.migrated,
              });
            })
            .catch(() => {
              if (!active) return;
              setInsightsState({
                forId: data.id,
                toc: null,
                docSummary: null,
                rangeSummaries: {},
                mindmap: null,
                migrated: true,
              });
            });

          fetchDocumentGroups(data.id)
            .then((groups) => {
              if (!active) return;
              setSharedGroups({ forId: data.id, items: groups });
              if (groupId && groups.some((g) => g.id === groupId)) {
                setActiveGroupId(groupId);
              } else if (!groupId && groups.length > 0) {
                setActiveGroupId(groups[0].id);
              } else if (!groupId) {
                setActiveGroupId(null);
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
        if (active) {
          setDocError({ forId: activeDocumentId, err: getApiError(err, "workspaceError") });
        }
      });

    return () => {
      active = false;
      clearTimeout(renewal);
    };
  }, [
    accountId,
    activeDocumentId,
    groupId,
    initialCardIndex,
    initialPackId,
    initialPage,
    preloadedDocument,
  ]);

  // Load personal + group notes for active document
  useEffect(() => {
    if (!accountId || !activeDocumentId) return;
    let active = true;

    fetchDocumentNotes(activeDocumentId, { groupId: effectiveGroupId })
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
  }, [accountId, activeDocumentId, effectiveGroupId, notesKey]);

  useEffect(() => {
    return () => {
      if (summaryCopyTimerRef.current !== null) {
        window.clearTimeout(summaryCopyTimerRef.current);
      }
    };
  }, []);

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
      const next = Math.max(
        AI_MIN_WIDTH,
        Math.min(AI_MAX_WIDTH, Math.round(drag.startWidth + delta)),
      );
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

  const handlePageChange = useCallback(
    (page: number) => {
      if (!activeDocumentId) return;
      setCurrentPageState({ forId: activeDocumentId, page });
      onActivePageChangeRef.current?.(activeDocumentId, page);
    },
    [activeDocumentId],
  );

  const jumpToPage = useCallback(
    (page: number) => {
      if (!activeDocumentId) return;
      pageSeqRef.current += 1;
      setCurrentPageState({ forId: activeDocumentId, page });
      setTargetPageState({ forId: activeDocumentId, page, seq: pageSeqRef.current });
      onActivePageChangeRef.current?.(activeDocumentId, page);
    },
    [activeDocumentId],
  );

  const closeOverlayOnSmallScreen = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setAiOpen(false);
    }
  }, []);

  const handleSelectCitation = useCallback(
    (citation: Citation) => {
      if (!activeDocumentId) return;
      const needsSwitch = workspaceMode !== "pdf";
      if (needsSwitch) {
        setWorkspaceMode("pdf");
        window.setTimeout(() => {
          setActiveCitationState({ forId: activeDocumentId, citation: { ...citation } });
          setCurrentPageState({ forId: activeDocumentId, page: citation.page });
          onActivePageChangeRef.current?.(activeDocumentId, citation.page);
        }, 60);
      } else {
        setActiveCitationState({ forId: activeDocumentId, citation: { ...citation } });
        setCurrentPageState({ forId: activeDocumentId, page: citation.page });
        onActivePageChangeRef.current?.(activeDocumentId, citation.page);
      }
      closeOverlayOnSmallScreen();
    },
    [activeDocumentId, closeOverlayOnSmallScreen, workspaceMode],
  );

  const handleSingleCheckedDocCitation = useCallback(
    (checkedDocId: string, citation: Citation) => {
      if (checkedDocId === activeDocumentId) {
        handleSelectCitation(citation);
        return;
      }
      if (folderContext) {
        pendingCrossDocJumpRef.current = { docId: checkedDocId, citation };
        setWorkspaceMode("pdf");
        folderContext.onSelectActiveDoc(checkedDocId);
        closeOverlayOnSmallScreen();
      }
    },
    [activeDocumentId, closeOverlayOnSmallScreen, folderContext, handleSelectCitation],
  );

  const handleMultiDocJump = useCallback(
    (targetDocId: string, page: number) => {
      if (targetDocId === activeDocumentId) {
        const needsSwitch = workspaceMode !== "pdf";
        if (needsSwitch) {
          setWorkspaceMode("pdf");
          window.setTimeout(() => jumpToPage(page), 60);
        } else {
          jumpToPage(page);
        }
        closeOverlayOnSmallScreen();
        return;
      }
      if (folderContext) {
        pendingCrossDocJumpRef.current = { docId: targetDocId, page };
        setWorkspaceMode("pdf");
        folderContext.onSelectActiveDoc(targetDocId);
        closeOverlayOnSmallScreen();
      }
    },
    [activeDocumentId, closeOverlayOnSmallScreen, folderContext, jumpToPage, workspaceMode],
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
    if (!accountId || !activeDocumentId || notesRefreshing) return;
    setNotesRefreshing(true);
    try {
      const rows = await fetchDocumentNotes(activeDocumentId, { groupId: effectiveGroupId });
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
  }, [accountId, activeDocumentId, effectiveGroupId, notesKey, notesRefreshing]);

  const handleCreateHighlightNote = useCallback(
    async (input: {
      page_number: number;
      content: string;
      color: NoteSwatchColor;
      selected_text: string;
      rects_json: NoteRect[];
    }) => {
      if (!activeDocumentId) return;
      const created = await createDocumentNote(activeDocumentId, {
        page_number: input.page_number,
        content: input.content,
        color: input.color,
        group_id: effectiveGroupId,
        selected_text: input.selected_text,
        rects_json: input.rects_json,
      });
      setNotesState((prev) => ({
        key: notesKey,
        items: [
          created,
          ...(prev.key === notesKey ? prev.items.filter((n) => n.id !== created.id) : []),
        ],
        error: false,
        notMigrated: false,
      }));
    },
    [activeDocumentId, effectiveGroupId, notesKey],
  );

  const handleCreateSidebarNote = useCallback(
    async (input: {
      page_number: number;
      content: string;
      color: NoteSwatchColor;
    }) => {
      if (!activeDocumentId) return;
      const created = await createDocumentNote(activeDocumentId, {
        page_number: input.page_number,
        content: input.content,
        color: input.color,
        group_id: effectiveGroupId,
      });
      setNotesState((prev) => ({
        key: notesKey,
        items: [
          created,
          ...(prev.key === notesKey ? prev.items.filter((n) => n.id !== created.id) : []),
        ],
        error: false,
        notMigrated: false,
      }));
    },
    [activeDocumentId, effectiveGroupId, notesKey],
  );

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      if (!activeDocumentId) return;
      await deleteDocumentNote(activeDocumentId, noteId);
      setNotesState((prev) => ({
        ...prev,
        items: prev.items.filter((n) => n.id !== noteId),
      }));
      setHighlightedNoteId((curr) => (curr === noteId ? null : curr));
    },
    [activeDocumentId],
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
      if (!activeDocumentId) return [];
      const res = await generateDocumentToc(activeDocumentId, { force }, locale);
      setInsightsState((prev) => ({
        forId: activeDocumentId,
        toc: res.toc,
        docSummary: prev.forId === activeDocumentId ? prev.docSummary : null,
        rangeSummaries: prev.forId === activeDocumentId ? prev.rangeSummaries : {},
        mindmap: prev.forId === activeDocumentId ? prev.mindmap : null,
        migrated: prev.forId === activeDocumentId ? prev.migrated : true,
      }));
      return res.toc;
    },
    [activeDocumentId, locale],
  );

  const handleSelectToAsk = useCallback(
    (payload: SelectToAskPayload) => {
      if (folderContext && activeDocumentId) {
        folderContext.onEnsureDocSelectedForAi(activeDocumentId);
      }
      const prompt = t.selectToAskPrompt(payload.action, payload.text, payload.page);
      promptSeqRef.current += 1;
      setPendingPrompt({ id: promptSeqRef.current, text: prompt });
      setWorkspaceMode("pdf");
      setActiveTab("chat");
      setAiOpen(true);
    },
    [activeDocumentId, folderContext, t],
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
      if (!activeDocumentId) return;
      setSummaryLoading(true);
      setSummaryError("");
      try {
        const res = await generateDocumentSummary(
          activeDocumentId,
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
        setInsightsState((prev) => {
          const base =
            prev.forId === activeDocumentId
              ? prev
              : {
                  forId: activeDocumentId,
                  toc: null,
                  docSummary: null,
                  rangeSummaries: {},
                  mindmap: null,
                  migrated: true,
                };
          if (res.scope === "range") {
            const key = `${res.start_page ?? boundedRangeStart}-${res.end_page ?? boundedRangeEnd}`;
            return {
              ...base,
              rangeSummaries: { ...base.rangeSummaries, [key]: res.summary_md },
            };
          }
          return { ...base, docSummary: res.summary_md };
        });
      } catch (err) {
        setSummaryError(getApiError(err, "summaryError"));
      } finally {
        setSummaryLoading(false);
      }
    },
    [activeDocumentId, boundedRangeEnd, boundedRangeStart, locale, summaryScope],
  );

  const handleGenerateMindmap = useCallback(
    async (force = false) => {
      if (!activeDocumentId) return;
      setMindmapLoading(true);
      setMindmapError("");
      try {
        const res = await generateDocumentMindmap(activeDocumentId, { force }, locale);
        setInsightsState((prev) => ({
          forId: activeDocumentId,
          toc: prev.forId === activeDocumentId ? prev.toc : null,
          docSummary: prev.forId === activeDocumentId ? prev.docSummary : null,
          rangeSummaries: prev.forId === activeDocumentId ? prev.rangeSummaries : {},
          mindmap: res.mindmap,
          migrated: prev.forId === activeDocumentId ? prev.migrated : true,
        }));
      } catch (err) {
        setMindmapError(getApiError(err, "mindmapError"));
      } finally {
        setMindmapLoading(false);
      }
    },
    [activeDocumentId, locale],
  );

  const activeSummary =
    summaryScope === "document" ? docSummary : rangeSummaries[rangeSummaryKey] ?? null;

  const handleCopySummary = async () => {
    if (!activeSummary) return;
    try {
      await navigator.clipboard.writeText(activeSummary);
      setSummaryCopied(true);
      if (summaryCopyTimerRef.current !== null) {
        window.clearTimeout(summaryCopyTimerRef.current);
      }
      summaryCopyTimerRef.current = window.setTimeout(() => {
        summaryCopyTimerRef.current = null;
        setSummaryCopied(false);
      }, 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  // Standalone error / loading states (when NOT in folder workspace)
  if (!folderContext && error) {
    return (
      <AppShell>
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

  if (!folderContext && !doc) {
    return (
      <AppShell>
        <div className="flex min-h-[60vh] items-center justify-center text-sm text-subtle">
          <p role="status">{t.workspaceLoading}</p>
        </div>
      </AppShell>
    );
  }

  const isSharedReadOnly = doc?.is_owner === false;

  const aiPanelContainerClass =
    aiMode === "docked"
      ? "no-print fixed inset-x-2.5 bottom-3 z-40 flex h-[min(78dvh,620px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:h-[min(640px,calc(100%-1.5rem))] sm:w-[440px] lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[var(--ai-dock-w)] lg:shrink-0 lg:rounded-none lg:border-0 lg:border-l lg:border-line lg:shadow-none"
      : "no-print fixed inset-x-2.5 bottom-3 z-40 flex h-[min(78dvh,620px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:h-[min(640px,calc(100%-1.5rem))] sm:w-[440px]";

  const aiPanelStyle =
    aiMode === "docked"
      ? ({ "--ai-dock-w": `${aiPanelWidth}px` } as CSSProperties)
      : undefined;

  const backHref = folderContext ? "/dashboard" : groupId ? `/groups/${groupId}` : "/dashboard";
  const backLabel =
    !folderContext && groupId
      ? accountCopy[locale].backToGroup
      : accountCopy[locale].backToLibrary;

  const modeTabs: Array<{
    id: WorkspaceMode;
    label: string;
    icon: typeof BookOpen;
    tone: "sky" | "yellow" | "pink" | "mint";
    iconTone: string;
  }> = [
    {
      id: "pdf",
      label: t.workspaceModePdf,
      icon: BookOpen,
      tone: "sky",
      iconTone: "text-hl-sky-ink",
    },
    {
      id: "summary",
      label: t.aiTabSummary,
      icon: FileText,
      tone: "yellow",
      iconTone: "text-hl-yellow-ink",
    },
    {
      id: "mindmap",
      label: t.aiTabMindmap,
      icon: Network,
      tone: "pink",
      iconTone: "text-hl-pink-ink",
    },
    {
      id: "study",
      label: t.aiTabStudyPack,
      icon: Layers,
      tone: "mint",
      iconTone: "text-hl-mint-ink",
    },
  ];

  const workspaceHeaderLeft = folderContext ? (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Link
        href="/dashboard"
        aria-label={backLabel}
        title={backLabel}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted transition hover:border-line-strong hover:bg-canvas hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      </Link>

      <button
        type="button"
        onClick={folderContext.onToggleLeftSidebar}
        aria-label={t.workspaceSourcesToggle}
        aria-pressed={folderContext.leftSidebarOpen}
        title={t.workspaceSourcesToggle}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition ${
          folderContext.leftSidebarOpen
            ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-2xs"
            : "border-line bg-surface text-muted hover:border-line-strong hover:bg-canvas hover:text-ink"
        }`}
      >
        <PanelLeft aria-hidden="true" className="h-4 w-4" />
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 shrink-0 rounded-full border ${
              FOLDER_DOT_TONE[folderContext.folder.color] ?? FOLDER_DOT_TONE.yellow
            }`}
          />
          <h1
            title={`${folderContext.folder.name} · ${t.workspaceDocsCount(folderContext.documents.length)}`}
            className="truncate font-display text-lg leading-tight tracking-wide text-ink lg:text-xl"
          >
            {folderContext.folder.name}
          </h1>
          <span className="hidden shrink-0 rounded-full border border-line bg-surface/80 px-2 py-0.5 font-mono text-[11px] tabular-nums text-subtle xl:inline-flex">
            {t.workspaceDocsCount(folderContext.documents.length)}
          </span>
        </div>
      </div>
    </div>
  ) : doc ? (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <Link
        href={backHref}
        aria-label={backLabel}
        title={backLabel}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-muted transition hover:border-line-strong hover:bg-canvas hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1
            title={`${doc.title} · ${t.pages(doc.page_count)} · ${t.tokenCount(doc.token_estimate)}`}
            className="truncate font-display text-lg leading-tight tracking-wide text-ink lg:text-xl"
          >
            {doc.title}
          </h1>
          <span className="hidden shrink-0 rounded-full border border-line bg-surface/80 px-2 py-0.5 font-mono text-[11px] tabular-nums text-subtle xl:inline-flex">
            {t.pages(doc.page_count)}
          </span>
        </div>
      </div>

      {isSharedReadOnly && (
        <span className="hidden shrink-0 items-center rounded-full border border-hl-sky-line bg-hl-sky/80 px-2 py-0.5 text-[11px] font-semibold text-hl-sky-ink xl:inline-flex">
          {gn.sharedReadOnlyBadge}
        </span>
      )}

      {activeGroup && (
        <div className="hidden shrink-0 items-center xl:flex">
          {docSharedGroups.length > 1 ? (
            <div className="inline-flex h-7 items-center gap-1 rounded-full border border-hl-pink-line bg-hl-pink px-2 text-[11px] font-semibold text-hl-pink-ink shadow-2xs">
              <Users aria-hidden="true" className="h-3 w-3 shrink-0" />
              <select
                aria-label={gn.switchGroupLabel}
                value={activeGroup.id}
                onChange={(e) => setActiveGroupId(e.target.value)}
                className="max-w-[110px] cursor-pointer truncate bg-transparent pr-1 text-[11px] font-semibold text-hl-pink-ink focus:outline-none"
              >
                {docSharedGroups.map((g) => (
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
              className="inline-flex h-7 max-w-[140px] items-center gap-1 rounded-full border border-hl-pink-line bg-hl-pink px-2.5 text-[11px] font-semibold text-hl-pink-ink shadow-2xs transition hover:brightness-95"
            >
              <Users aria-hidden="true" className="h-3 w-3 shrink-0" />
              <span className="truncate">{activeGroup.name}</span>
            </Link>
          )}
        </div>
      )}
    </div>
  ) : null;

  const hasActiveDoc = Boolean(activeDocumentId);

  const renderModeTabList = (compactMobile = false) => (
    <div
      role="tablist"
      aria-label={t.workspaceModeNav}
      className={
        compactMobile
          ? "binder-bar flex items-end gap-1 overflow-x-auto px-3 pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          : "flex h-full items-end gap-1"
      }
    >
      {modeTabs.map((tab) => {
        const Icon = tab.icon;
        const active = workspaceMode === tab.id;
        const disabled = !hasActiveDoc && tab.id !== "pdf";
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            disabled={disabled}
            aria-selected={active}
            onClick={() => setWorkspaceMode(tab.id)}
            className={`binder-tab binder-tab-${tab.tone} shrink-0 whitespace-nowrap text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45 ${
              compactMobile ? "h-9 px-3" : "h-[42px] px-3.5 xl:px-4"
            } ${active ? "binder-tab-active" : ""}`}
          >
            <Icon
              aria-hidden="true"
              className={`h-3.5 w-3.5 shrink-0 ${active ? tab.iconTone : "opacity-80"}`}
            />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );

  const workspaceHeaderRight = (
    <button
      type="button"
      onClick={handleToggleAiButton}
      title={t.askSylloKiteAi}
      aria-label={t.askSylloKiteAi}
      aria-expanded={workspaceMode === "pdf" && aiOpen}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-semibold shadow-2xs transition hover:brightness-95 sm:px-3 ${
        workspaceMode === "pdf" && aiOpen
          ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink ring-2 ring-hl-sky-line/40"
          : "border-hl-sky-line/85 bg-surface text-hl-sky-ink hover:bg-hl-sky/60"
      }`}
    >
      <BrandLogo size={17} />
      <span className="hidden sm:inline">{t.aiAssistantTitle}</span>
    </button>
  );

  // Determine adaptive Q&A chat panel for Folder Workspace vs Standalone
  const selectedIds = folderContext?.selectedDocIds ?? [];
  const singleCheckedDoc =
    folderContext && selectedIds.length === 1
      ? folderContext.documents.find((d) => d.id === selectedIds[0]) ?? null
      : null;

  const renderChatTabContent = () => {
    if (folderContext) {
      if (selectedIds.length === 0) {
        return (
          <div className="flex h-full items-start justify-center overflow-y-auto bg-canvas/70 p-5">
            <div className="sticky-note mt-4 max-w-xs p-5 text-center">
              <WashiTape variant="sky" className="-top-2.5 left-1/2 -translate-x-1/2" />
              <MessageSquare aria-hidden="true" className="mx-auto h-6 w-6 text-hl-sky-ink" />
              <p className="mt-2 font-display text-xl tracking-wide text-ink">
                {t.workspaceNoDocsSelectedTitle}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {t.workspaceNoDocsSelectedBody}
              </p>
              {!folderContext.leftSidebarOpen && (
                <button
                  type="button"
                  onClick={folderContext.onToggleLeftSidebar}
                  className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                >
                  <PanelLeft aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{t.workspaceSourcesTitle}</span>
                </button>
              )}
            </div>
          </div>
        );
      }

      if (selectedIds.length === 1 && singleCheckedDoc) {
        return (
          <div className="flex h-full flex-col">
            <div className="flex items-center gap-1.5 border-b border-dashed border-line bg-paper-alt/80 px-3.5 py-2 text-[11px] font-semibold text-hl-sky-ink">
              <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.workspaceSingleSourceBadge(singleCheckedDoc.title)}</span>
            </div>
            <div className="min-h-0 flex-1">
              <ChatPanel
                key={singleCheckedDoc.id}
                documentId={singleCheckedDoc.id}
                documentTitle={singleCheckedDoc.title}
                isSample={false}
                onSelectCitation={(cit) => handleSingleCheckedDocCitation(singleCheckedDoc.id, cit)}
                pendingPrompt={pendingPrompt}
                onPendingPromptHandled={handlePendingPromptHandled}
                isVisible={workspaceMode === "pdf" && aiOpen && activeTab === "chat"}
              />
            </div>
          </div>
        );
      }

      return (
        <WorkspaceMultiChat
          key={folderContext.folder.id}
          folderId={folderContext.folder.id}
          folderName={folderContext.folder.name}
          folderColor={folderContext.folder.color}
          selectedDocIds={selectedIds}
          onJumpToDocumentPage={handleMultiDocJump}
          pendingPrompt={pendingPrompt}
          onPendingPromptHandled={handlePendingPromptHandled}
          isVisible={workspaceMode === "pdf" && aiOpen && activeTab === "chat"}
        />
      );
    }

    if (!doc) return null;

    return (
      <ChatPanel
        key={doc.id}
        documentId={doc.id}
        documentTitle={doc.title}
        isSample={doc.is_sample}
        onSelectCitation={handleSelectCitation}
        pendingPrompt={pendingPrompt}
        onPendingPromptHandled={handlePendingPromptHandled}
        isVisible={workspaceMode === "pdf" && aiOpen && activeTab === "chat"}
      />
    );
  };

  return (
    <AppShell
      fullBleed={true}
      mobileTitle={folderContext ? folderContext.folder.name : doc?.title}
      headerLeft={workspaceHeaderLeft}
      headerCenter={renderModeTabList(false)}
      headerRight={workspaceHeaderRight}
      mobileSubHeader={renderModeTabList(true)}
    >
      <div
        className={`flex h-full min-h-0 flex-1 overflow-hidden bg-canvas ${
          isResizing ? "select-none" : ""
        }`}
      >
        {/* Optional Left Sources Column (Folder Workspace mode) */}
        {folderContext?.leftSidebarNode}

        {/* Main Center + Right Stage */}
        <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
          {doc?.is_scanned_like && (
            <div className="no-print border-b border-warning-line bg-warning-soft px-4 py-2 text-xs text-warning">
              {t.scannedNotice}
            </div>
          )}

          {/* MODE 1: Read PDF (or Empty Workspace Dropzone) + Resizable SylloKite AI Pane */}
          <div
            className={
              workspaceMode === "pdf"
                ? "relative flex min-h-0 flex-1 overflow-hidden"
                : "hidden"
            }
          >
            <div className="h-full min-w-0 flex-1 overflow-hidden">
              {!activeDocumentId && folderContext ? (
                folderContext.emptyCenterNode
              ) : error ? (
                <div className="flex h-full items-center justify-center p-6">
                  <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs font-medium text-danger">
                    {getErrorText(error, t)}
                  </p>
                </div>
              ) : doc && pdfUrl && !pdfFailed ? (
                <PdfViewer
                  key={doc.id}
                  pdfUrl={pdfUrl}
                  activeCitation={activeCitation}
                  onClearCitation={() =>
                    setActiveCitationState({ forId: doc.id, citation: null })
                  }
                  targetPage={targetPage}
                  onPageChange={handlePageChange}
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
                <div className="flex h-full items-center justify-center p-6 text-sm text-muted">
                  <p role="status">{pdfFailed ? t.pdfLoadError : t.pdfLoading}</p>
                </div>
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
                    isResizing ? "bg-accent" : "bg-line-strong/80 group-hover:bg-accent"
                  }`}
                />
              </div>
            )}

            {/* Right SylloKite AI Panel (kept mounted so chat & notes state stay intact) */}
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
                  {renderChatTabContent()}
                </div>

                <div
                  role="tabpanel"
                  className={activeTab === "notes" ? "h-full" : "hidden"}
                >
                  {!activeDocumentId ? (
                    <div className="flex h-full items-start justify-center overflow-y-auto bg-canvas/70 p-5">
                      <div className="sticky-note mt-4 max-w-xs p-5 text-center">
                        <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
                        <StickyNote aria-hidden="true" className="mx-auto h-6 w-6 text-hl-yellow-ink" />
                        <p className="mt-2 font-display text-lg tracking-wide text-ink">
                          {gn.notesTabPersonal}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">
                          {t.workspaceEmptyBody}
                        </p>
                      </div>
                    </div>
                  ) : accountId ? (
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

              <AiQuotaStrip enabled={Boolean(accountId)} />
            </aside>
          </div>

          {/* MODE 2: Full-Screen Summary Study Sheet */}
          {workspaceMode === "summary" && doc && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas/70">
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
                            const v = Math.max(
                              1,
                              Math.min(doc.page_count, Number(e.target.value) || 1),
                            );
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
          {workspaceMode === "mindmap" && doc && (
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
          {workspaceMode === "study" && doc && (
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
      </div>
    </AppShell>
  );
}
