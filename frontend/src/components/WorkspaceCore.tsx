"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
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
import { AiQuotaBadge } from "@/components/AiQuotaBadge";
import { AppShell } from "@/components/AppShell";
import { BrandLogo } from "@/components/BrandLogo";
import { ChatPanel } from "@/components/ChatPanel";
import {
  FolderStudyPackView,
  type FolderStudyGenerateOptions,
} from "@/components/FolderStudyPackView";
import { GroupSlideNotes } from "@/components/GroupSlideNotes";
import { WashiTape } from "@/components/JournalDecor";
import { MarkdownSummary } from "@/components/MarkdownSummary";
import { MindmapView } from "@/components/MindmapView";
import { usePreferences } from "@/components/Preferences";
import { StudyPackPanel } from "@/components/StudyPackPanel";
import { useStudyTools } from "@/components/StudyToolsProvider";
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
  generateFolderMindmap,
  generateFolderStudyPack,
  generateFolderSummary,
  getApiError,
  getDocumentPdfUrl,
  getErrorText,
  isGroupsNotMigratedError,
  recordFolderExamAttempt,
  sendChat,
  type ErrorMessage,
} from "@/lib/api";
import {
  buildFolderStudyCacheKey,
  readFolderStudyCache,
  useFolderStudyCache,
  writeFolderStudyCache,
} from "@/lib/folder-study-cache";
import { groupNotesCopy } from "@/lib/group-notes-copy";
import type {
  ChatMessage,
  ChatResponse,
  Citation,
  DocumentMeta,
  Folder,
  FolderColor,
  FolderInsights,
  FolderMindmapResponse,
  FolderStudyPackResponse,
  FolderSummaryResponse,
  LibraryDocument,
  MindmapNode,
  NoteRect,
  NoteSwatchColor,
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
  isOwner?: boolean;
  sharedGroups?: StudyGroupSummary[];
  folderInsights?: FolderInsights | null;
  onFolderInsightsUpdated?: (patch: Partial<FolderInsights>) => void;
  leftSidebarOpen: boolean;
  onToggleLeftSidebar: () => void;
  leftSidebarNode: ReactNode;
  emptyCenterNode: ReactNode;
  onSelectActiveDoc: (docId: string) => void;
  onFocusSingleDocForAi: (docId: string) => void;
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
  const { addNotification } = useStudyTools();
  const searchParams = useSearchParams();
  const gn = groupNotesCopy[locale];

  const rawModeParam = searchParams.get("mode")?.trim().toLowerCase() ?? "";
  const rawTabParam = searchParams.get("tab")?.trim().toLowerCase() ?? "";
  const studySubTab: "flashcards" | "questions" =
    rawTabParam === "questions" ? "questions" : "flashcards";
  const modeParamKey = `${rawModeParam}:${rawTabParam}`;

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

  // Primary 4-mode workspace switcher (respects deep-link ?mode=summary|mindmap|pack|chat)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    if (rawModeParam === "summary") return "summary";
    if (rawModeParam === "mindmap") return "mindmap";
    if (rawModeParam === "pack" || rawModeParam === "study") return "study";
    return "pdf";
  });

  // SylloKite AI panel: closed by default unless opened via ?mode=chat notification
  const [aiOpen, setAiOpen] = useState<boolean>(() => rawModeParam === "chat");
  const mountedRef = useRef(true);
  const workspaceModeRef = useRef<WorkspaceMode>(workspaceMode);
  const prevModeParamKeyRef = useRef(modeParamKey);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    workspaceModeRef.current = workspaceMode;
  }, [workspaceMode]);

  useEffect(() => {
    if (prevModeParamKeyRef.current === modeParamKey) return;
    prevModeParamKeyRef.current = modeParamKey;
    if (!rawModeParam) return;
    const timer = window.setTimeout(() => {
      if (rawModeParam === "summary") {
        setWorkspaceMode("summary");
      } else if (rawModeParam === "mindmap") {
        setWorkspaceMode("mindmap");
      } else if (rawModeParam === "pack" || rawModeParam === "study") {
        setWorkspaceMode("study");
      } else if (rawModeParam === "chat") {
        setWorkspaceMode("pdf");
        setAiOpen(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [modeParamKey, rawModeParam]);
  const [aiMode, setAiMode] = useState<AiPanelMode>("docked");
  const [aiPanelWidth, setAiPanelWidth] = useState<number>(AI_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const resizeDragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const [chatMessageCount, setChatMessageCount] = useState<number>(0);

  // Live bridge to append Inline Quick-Ask exchanges straight into the mounted ChatPanel
  const chatAppendRef = useRef<{
    docId: string;
    fn: (msgs: ChatMessage[]) => void;
  } | null>(null);

  const registerChatAppend = useCallback(
    (docId: string, fn: ((msgs: ChatMessage[]) => void) | null) => {
      chatAppendRef.current = fn ? { docId, fn } : null;
    },
    [],
  );

  // Notes slide-over drawer directly inside PdfViewer
  const [notesDrawerOpen, setNotesDrawerOpen] = useState(false);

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

  // Document insights (Summary, Mindmap — keyed by docId)
  const [insightsState, setInsightsState] = useState<{
    forId: string;
    docSummary: string | null;
    rangeSummaries: Record<string, string>;
    mindmap: MindmapNode | null;
    migrated: boolean;
  }>({
    forId: "",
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

  // Multi-document synthesis state (2..8 checked PDFs, cached client-side in localStorage)
  const [multiSummaryLoading, setMultiSummaryLoading] = useState(false);
  const [multiSummaryError, setMultiSummaryError] = useState<ErrorMessage | "">("");
  const [multiMindmapLoading, setMultiMindmapLoading] = useState(false);
  const [multiMindmapError, setMultiMindmapError] = useState<ErrorMessage | "">("");
  const [multiPackLoadingTarget, setMultiPackLoadingTarget] = useState<
    "flashcards" | "questions" | null
  >(null);
  const [multiPackError, setMultiPackError] = useState<ErrorMessage | "">("");

  const folderIdForMulti = folderContext?.folder.id ?? "";
  const selectedIds = useMemo(
    () => folderContext?.selectedDocIds ?? [],
    [folderContext?.selectedDocIds],
  );
  const isZeroDocScope = Boolean(folderContext && selectedIds.length === 0);
  const isMultiDocScope = Boolean(folderContext && selectedIds.length >= 2);
  const singleCheckedDoc =
    folderContext && selectedIds.length === 1
      ? folderContext.documents.find((d) => d.id === selectedIds[0]) ?? null
      : null;

  const multiSummaryKey =
    folderIdForMulti && selectedIds.length >= 2
      ? buildFolderStudyCacheKey(folderIdForMulti, "summary", selectedIds)
      : "";
  const multiMindmapKey =
    folderIdForMulti && selectedIds.length >= 2
      ? buildFolderStudyCacheKey(folderIdForMulti, "mindmap", selectedIds)
      : "";
  const multiPackKey =
    folderIdForMulti && selectedIds.length >= 2
      ? buildFolderStudyCacheKey(folderIdForMulti, "study-pack", selectedIds)
      : "";

  const multiSummary = useFolderStudyCache<FolderSummaryResponse>(multiSummaryKey);
  const multiMindmap = useFolderStudyCache<FolderMindmapResponse>(multiMindmapKey);
  const multiPack = useFolderStudyCache<FolderStudyPackResponse>(multiPackKey);

  const isFolderOwner = folderContext ? folderContext.isOwner !== false : true;
  const effectiveMultiSummary = multiSummary ?? folderContext?.folderInsights?.summary ?? null;
  const isMultiSummaryFromOwnerCache =
    !multiSummary && Boolean(folderContext?.folderInsights?.summary);
  const effectiveMultiMindmap = multiMindmap ?? folderContext?.folderInsights?.mindmap ?? null;
  const isMultiMindmapFromOwnerCache =
    !multiMindmap && Boolean(folderContext?.folderInsights?.mindmap);
  const effectiveMultiPack = multiPack ?? folderContext?.folderInsights?.study_pack ?? null;
  const isMultiPackFromOwnerCache =
    !multiPack && Boolean(folderContext?.folderInsights?.study_pack);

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

  // Derived active-document values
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

  const docSharedGroups = useMemo(
    () =>
      activeDocumentId && sharedGroups.forId === activeDocumentId ? sharedGroups.items : [],
    [activeDocumentId, sharedGroups.forId, sharedGroups.items],
  );
  const mergedSharedGroups = useMemo(() => {
    const byId = new Map<string, StudyGroupSummary>();
    for (const g of folderContext?.sharedGroups ?? []) byId.set(g.id, g);
    for (const g of docSharedGroups) byId.set(g.id, g);
    return Array.from(byId.values());
  }, [docSharedGroups, folderContext?.sharedGroups]);
  const activeGroup =
    mergedSharedGroups.find((g) => g.id === activeGroupId) ??
    (fallbackGroup
      ? { id: fallbackGroup.id, name: fallbackGroup.name, role: fallbackGroup.role }
      : mergedSharedGroups[0] ?? null);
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

  // Build accurate return link for AI notifications across Folder Workspace & Single-Doc routes
  const buildWorkspaceHref = useCallback(
    (
      targetMode: "summary" | "mindmap" | "pack" | "chat",
      subTab?: "flashcards" | "questions",
      docIdOverride?: string | null,
    ): string | undefined => {
      const targetDocId = docIdOverride ?? activeDocumentId;
      const params = new URLSearchParams();
      if (folderContext) {
        if (groupId) params.set("groupId", groupId);
        if (targetDocId) params.set("doc", targetDocId);
        params.set("mode", targetMode);
        if (subTab) params.set("tab", subTab);
        return `/workspace/folder/${encodeURIComponent(folderContext.folder.id)}?${params.toString()}`;
      }
      if (!targetDocId) return undefined;
      if (groupId) params.set("groupId", groupId);
      params.set("mode", targetMode);
      if (subTab) params.set("tab", subTab);
      return `/workspace/${encodeURIComponent(targetDocId)}?${params.toString()}`;
    },
    [activeDocumentId, folderContext, groupId],
  );

  // Inline Quick-Ask directly on PDF -> calls POST /api/chat and syncs 100% into ChatPanel history
  const handleQuickAsk = useCallback(
    async (questionText: string): Promise<ChatResponse> => {
      if (!activeDocumentId) {
        throw new Error("No active document");
      }
      const copy = accountCopy[locale];
      const docLabel = doc?.title ?? folderContext?.folder.name ?? "PDF";
      const notifyHref = buildWorkspaceHref("chat", undefined, activeDocumentId);
      try {
        const res = await sendChat(activeDocumentId, questionText, locale);
        const now = Date.now();
        const userMsg: ChatMessage = {
          id: `qa-u-${now}`,
          role: "user",
          content: questionText,
        };
        const assistantMsg: ChatMessage = {
          id: `qa-a-${now + 1}`,
          role: "assistant",
          content: res.answer,
          citations: res.citations,
          ai_fallback: res.ai_fallback,
          fallback_reason: res.fallback_reason,
        };

        if (mountedRef.current) {
          if (chatAppendRef.current && chatAppendRef.current.docId === activeDocumentId) {
            chatAppendRef.current.fn([userMsg, assistantMsg]);
          } else {
            setChatMessageCount((prev) => prev + 2);
            if (!accountId && typeof window !== "undefined") {
              const storageKey = `syllokite_chat_${activeDocumentId}`;
              try {
                const raw = window.localStorage.getItem(storageKey);
                const prev = raw ? (JSON.parse(raw) as ChatMessage[]) : [];
                window.localStorage.setItem(
                  storageKey,
                  JSON.stringify([...prev, userMsg, assistantMsg].slice(-20)),
                );
              } catch {
                // ignore storage errors
              }
            }
          }
        }

        const userAway =
          !mountedRef.current ||
          workspaceModeRef.current !== "pdf" ||
          (typeof document !== "undefined" && document.hidden);
        if (userAway) {
          addNotification({
            type: "reminder",
            title: copy.notifChatReplyTitle,
            message: copy.notifChatReplyBody(docLabel),
            href: notifyHref,
          });
        }

        return res;
      } catch (err) {
        const userAway =
          !mountedRef.current ||
          workspaceModeRef.current !== "pdf" ||
          (typeof document !== "undefined" && document.hidden);
        if (userAway) {
          addNotification({
            type: "warning",
            title: copy.notifAiErrorTitle,
            message: copy.notifAiErrorBody(copy.notifTaskChat, docLabel),
            href: notifyHref,
          });
        }
        throw err;
      }
    },
    [
      accountId,
      activeDocumentId,
      addNotification,
      buildWorkspaceHref,
      doc?.title,
      folderContext?.folder.name,
      locale,
    ],
  );

  const handleOpenFullConversation = useCallback(() => {
    if (folderContext && activeDocumentId) {
      const selected = folderContext.selectedDocIds;
      if (selected.length !== 1 || selected[0] !== activeDocumentId) {
        folderContext.onFocusSingleDocForAi(activeDocumentId);
      }
    }
    setWorkspaceMode("pdf");
    setAiOpen(true);
  }, [activeDocumentId, folderContext]);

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
      setNotesDrawerOpen(false);
    },
    [jumpToPage],
  );

  const handleToggleAiButton = useCallback(() => {
    if (workspaceMode !== "pdf") {
      setWorkspaceMode("pdf");
      setAiOpen(true);
      return;
    }
    setAiOpen((open) => !open);
  }, [workspaceMode]);

  const maxPageCount = doc?.page_count ?? 1;
  const boundedRangeStart = Math.max(1, Math.min(summaryStartPage, maxPageCount));
  const boundedRangeEnd = Math.max(boundedRangeStart, Math.min(summaryEndPage, maxPageCount));
  const rangeSummaryKey = `${boundedRangeStart}-${boundedRangeEnd}`;

  const handleGenerateSummary = useCallback(
    async (force = false) => {
      if (!activeDocumentId) return;
      const copy = accountCopy[locale];
      const docLabel = doc?.title ?? "PDF";
      const notifyHref = buildWorkspaceHref("summary", undefined, activeDocumentId);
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
        if (mountedRef.current) {
          setInsightsState((prev) => {
            const base =
              prev.forId === activeDocumentId
                ? prev
                : {
                    forId: activeDocumentId,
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
        }
        addNotification({
          type: "document",
          title: copy.notifSummaryReadyTitle,
          message: copy.notifSummarySingleBody(docLabel),
          href: notifyHref,
        });
      } catch (err) {
        if (mountedRef.current) {
          setSummaryError(getApiError(err, "summaryError"));
        }
        addNotification({
          type: "warning",
          title: copy.notifAiErrorTitle,
          message: copy.notifAiErrorBody(copy.notifTaskSummary, docLabel),
          href: notifyHref,
        });
      } finally {
        if (mountedRef.current) {
          setSummaryLoading(false);
        }
      }
    },
    [
      activeDocumentId,
      addNotification,
      boundedRangeEnd,
      boundedRangeStart,
      buildWorkspaceHref,
      doc?.title,
      locale,
      summaryScope,
    ],
  );

  const handleGenerateMindmap = useCallback(
    async (force = false) => {
      if (!activeDocumentId) return;
      const copy = accountCopy[locale];
      const docLabel = doc?.title ?? "PDF";
      const notifyHref = buildWorkspaceHref("mindmap", undefined, activeDocumentId);
      setMindmapLoading(true);
      setMindmapError("");
      try {
        const res = await generateDocumentMindmap(activeDocumentId, { force }, locale);
        if (mountedRef.current) {
          setInsightsState((prev) => ({
            forId: activeDocumentId,
            docSummary: prev.forId === activeDocumentId ? prev.docSummary : null,
            rangeSummaries: prev.forId === activeDocumentId ? prev.rangeSummaries : {},
            mindmap: res.mindmap,
            migrated: prev.forId === activeDocumentId ? prev.migrated : true,
          }));
        }
        addNotification({
          type: "document",
          title: copy.notifMindmapReadyTitle,
          message: copy.notifMindmapSingleBody(docLabel),
          href: notifyHref,
        });
      } catch (err) {
        if (mountedRef.current) {
          setMindmapError(getApiError(err, "mindmapError"));
        }
        addNotification({
          type: "warning",
          title: copy.notifAiErrorTitle,
          message: copy.notifAiErrorBody(copy.notifTaskMindmap, docLabel),
          href: notifyHref,
        });
      } finally {
        if (mountedRef.current) {
          setMindmapLoading(false);
        }
      }
    },
    [activeDocumentId, addNotification, buildWorkspaceHref, doc?.title, locale],
  );

  const handleGenerateFolderSummary = useCallback(
    async (force = false) => {
      if (!folderContext || selectedIds.length < 2 || !multiSummaryKey) return;
      const copy = accountCopy[locale];
      const workspaceName = folderContext.folder.name;
      const docCount = selectedIds.length;
      const notifyHref = buildWorkspaceHref("summary");
      setMultiSummaryLoading(true);
      setMultiSummaryError("");
      try {
        const res = await generateFolderSummary(
          folderContext.folder.id,
          { document_ids: selectedIds, force },
          locale,
        );
        writeFolderStudyCache(multiSummaryKey, res);
        if (isFolderOwner) {
          folderContext.onFolderInsightsUpdated?.({ summary: res });
        }
        addNotification({
          type: "document",
          title: copy.notifSummaryReadyTitle,
          message: copy.notifSummaryMultiBody(docCount, workspaceName),
          href: notifyHref,
        });
      } catch (err) {
        if (mountedRef.current) {
          setMultiSummaryError(getApiError(err, "summaryError"));
        }
        addNotification({
          type: "warning",
          title: copy.notifAiErrorTitle,
          message: copy.notifAiErrorBody(copy.notifTaskSummary, workspaceName),
          href: notifyHref,
        });
      } finally {
        if (mountedRef.current) {
          setMultiSummaryLoading(false);
        }
      }
    },
    [addNotification, buildWorkspaceHref, folderContext, isFolderOwner, locale, multiSummaryKey, selectedIds],
  );

  const handleGenerateFolderMindmap = useCallback(
    async (force = false) => {
      if (!folderContext || selectedIds.length < 2 || !multiMindmapKey) return;
      const copy = accountCopy[locale];
      const workspaceName = folderContext.folder.name;
      const docCount = selectedIds.length;
      const notifyHref = buildWorkspaceHref("mindmap");
      setMultiMindmapLoading(true);
      setMultiMindmapError("");
      try {
        const res = await generateFolderMindmap(
          folderContext.folder.id,
          { document_ids: selectedIds, force },
          locale,
        );
        writeFolderStudyCache(multiMindmapKey, res);
        if (isFolderOwner) {
          folderContext.onFolderInsightsUpdated?.({ mindmap: res });
        }
        addNotification({
          type: "document",
          title: copy.notifMindmapReadyTitle,
          message: copy.notifMindmapMultiBody(docCount, workspaceName),
          href: notifyHref,
        });
      } catch (err) {
        if (mountedRef.current) {
          setMultiMindmapError(getApiError(err, "mindmapError"));
        }
        addNotification({
          type: "warning",
          title: copy.notifAiErrorTitle,
          message: copy.notifAiErrorBody(copy.notifTaskMindmap, workspaceName),
          href: notifyHref,
        });
      } finally {
        if (mountedRef.current) {
          setMultiMindmapLoading(false);
        }
      }
    },
    [addNotification, buildWorkspaceHref, folderContext, isFolderOwner, locale, multiMindmapKey, selectedIds],
  );

  const handleGenerateFolderStudyPack = useCallback(
    async (options: FolderStudyGenerateOptions) => {
      if (!folderContext || selectedIds.length < 2 || !multiPackKey) return;
      const copy = accountCopy[locale];
      const workspaceName = folderContext.folder.name;
      const docCount = selectedIds.length;
      const notifyHref = buildWorkspaceHref("pack", options.target);
      setMultiPackLoadingTarget(options.target);
      setMultiPackError("");
      try {
        const res = await generateFolderStudyPack(
          folderContext.folder.id,
          {
            document_ids: selectedIds,
            force: options.force,
            target: options.target,
            flashcard_count: options.flashcard_count,
            question_count: options.question_count,
            question_types: options.question_types,
          },
          locale,
        );
        const existing =
          readFolderStudyCache<FolderStudyPackResponse>(multiPackKey) ??
          folderContext.folderInsights?.study_pack ??
          null;
        const merged: FolderStudyPackResponse = {
          ...res,
          flashcards:
            options.target === "flashcards"
              ? res.flashcards
              : existing?.flashcards ?? res.flashcards,
          quizzes:
            options.target === "questions" ? res.quizzes : existing?.quizzes ?? res.quizzes,
          summary: res.summary || existing?.summary || "",
        };
        writeFolderStudyCache(multiPackKey, merged);
        if (isFolderOwner) {
          folderContext.onFolderInsightsUpdated?.({ study_pack: merged });
        }
        if (options.target === "flashcards") {
          addNotification({
            type: "document",
            title: copy.notifFlashcardsReadyTitle,
            message: copy.notifFlashcardsMultiBody(res.flashcards.length, docCount, workspaceName),
            href: notifyHref,
          });
        } else {
          addNotification({
            type: "document",
            title: copy.notifQuestionsReadyTitle,
            message: copy.notifQuestionsMultiBody(res.quizzes.length, docCount, workspaceName),
            href: notifyHref,
          });
        }
      } catch (err) {
        if (mountedRef.current) {
          setMultiPackError(getApiError(err, "packError"));
        }
        addNotification({
          type: "warning",
          title: copy.notifAiErrorTitle,
          message: copy.notifAiErrorBody(
            options.target === "flashcards" ? copy.notifTaskFlashcards : copy.notifTaskQuestions,
            workspaceName,
          ),
          href: notifyHref,
        });
      } finally {
        if (mountedRef.current) {
          setMultiPackLoadingTarget(null);
        }
      }
    },
    [addNotification, buildWorkspaceHref, folderContext, isFolderOwner, locale, multiPackKey, selectedIds],
  );

  const handleRecordFolderExam = useCallback(
    async (payload: {
      mode: "flashcards_exam" | "questions";
      score: number;
      total: number;
    }): Promise<boolean> => {
      const copy = accountCopy[locale];
      addNotification({
        type: "quiz",
        title: copy.notifQuizDoneTitle,
        message: copy.notifQuizDoneBody(payload.score, payload.total),
        href: "/history",
      });
      if (!folderContext || !accountId || selectedIds.length < 1) return false;
      try {
        await recordFolderExamAttempt(
          folderContext.folder.id,
          {
            document_ids: selectedIds,
            mode: payload.mode,
            score: payload.score,
            total_questions: payload.total,
          },
          locale,
        );
        return true;
      } catch {
        return false;
      }
    },
    [accountId, addNotification, folderContext, locale, selectedIds],
  );

  const activeSummary =
    summaryScope === "document" ? docSummary : rangeSummaries[rangeSummaryKey] ?? null;

  const handleCopyText = async (textToCopy: string | null) => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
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

  // Standalone error / loading states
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

  const isSharedReadOnly = doc?.is_owner === false || !isFolderOwner;

  const aiPanelContainerClass =
    aiMode === "docked"
      ? "no-print fixed inset-x-2.5 bottom-3 z-40 flex h-[min(78dvh,620px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:h-[min(640px,calc(100%-1.5rem))] sm:w-[440px] lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[var(--ai-dock-w)] lg:shrink-0 lg:rounded-none lg:border-0 lg:border-l lg:border-line lg:shadow-none"
      : "no-print fixed inset-x-2.5 bottom-3 z-40 flex h-[min(78dvh,620px)] flex-col overflow-hidden paper-card shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-3 sm:h-[min(640px,calc(100%-1.5rem))] sm:w-[440px]";

  const aiPanelStyle =
    aiMode === "docked"
      ? ({ "--ai-dock-w": `${aiPanelWidth}px` } as CSSProperties)
      : undefined;

  const backHref = groupId ? `/groups/${groupId}` : "/dashboard";
  const backLabel = groupId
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
        href={backHref}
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

      {!isFolderOwner && (
        <span className="hidden shrink-0 items-center rounded-full border border-hl-sky-line bg-hl-sky/80 px-2 py-0.5 text-[11px] font-semibold text-hl-sky-ink xl:inline-flex">
          {gn.sharedReadOnlyBadge}
        </span>
      )}

      {activeGroup && (
        <div className="hidden shrink-0 items-center lg:flex">
          {mergedSharedGroups.length > 1 ? (
            <div className="inline-flex h-7 items-center gap-1 rounded-full border border-hl-pink-line bg-hl-pink px-2 text-[11px] font-semibold text-hl-pink-ink shadow-2xs">
              <Users aria-hidden="true" className="h-3 w-3 shrink-0" />
              <select
                aria-label={gn.switchGroupLabel}
                value={activeGroup.id}
                onChange={(e) => setActiveGroupId(e.target.value)}
                className="max-w-[110px] cursor-pointer truncate bg-transparent pr-1 text-[11px] font-semibold text-hl-pink-ink focus:outline-none"
              >
                {mergedSharedGroups.map((g) => (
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
  const hasStudySources = folderContext ? folderContext.documents.length > 0 : hasActiveDoc;

  const handleSwitchWorkspaceMode = (nextMode: WorkspaceMode) => {
    if (
      nextMode !== "pdf" &&
      folderContext &&
      singleCheckedDoc &&
      singleCheckedDoc.id !== activeDocumentId
    ) {
      folderContext.onSelectActiveDoc(singleCheckedDoc.id);
    }
    setWorkspaceMode(nextMode);
  };

  const renderModeTabList = (compactMobile = false) =>
    compactMobile ? (
      <div className="binder-bar flex items-end justify-between gap-2 px-3 pt-1.5">
        <div
          role="tablist"
          aria-label={t.workspaceModeNav}
          className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {modeTabs.map((tab) => {
            const Icon = tab.icon;
            const active = workspaceMode === tab.id;
            const disabled = !hasStudySources && tab.id !== "pdf";
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                disabled={disabled}
                aria-selected={active}
                onClick={() => handleSwitchWorkspaceMode(tab.id)}
                className={`binder-tab binder-tab-${tab.tone} h-9 shrink-0 whitespace-nowrap px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45 ${
                  active ? "binder-tab-active" : ""
                }`}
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
        <AiQuotaBadge
          enabled={Boolean(accountId)}
          compact
          className="mb-1 shrink-0 sm:hidden"
        />
      </div>
    ) : (
      <div role="tablist" aria-label={t.workspaceModeNav} className="flex h-full items-end gap-1.5 xl:gap-2">
        {modeTabs.map((tab) => {
          const Icon = tab.icon;
          const active = workspaceMode === tab.id;
          const disabled = !hasStudySources && tab.id !== "pdf";
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              disabled={disabled}
              aria-selected={active}
              onClick={() => handleSwitchWorkspaceMode(tab.id)}
              className={`binder-tab binder-tab-${tab.tone} h-[42px] shrink-0 whitespace-nowrap px-3.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-45 xl:px-4 ${
                active ? "binder-tab-active" : ""
              }`}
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
    <div className="flex shrink-0 items-center gap-2">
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
        {chatMessageCount > 0 && (
          <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full border border-hl-sky-line bg-hl-sky px-1 font-mono text-[10px] font-bold leading-none tabular-nums text-hl-sky-ink">
            {chatMessageCount > 99 ? "99+" : chatMessageCount}
          </span>
        )}
      </button>

      {accountId && (
        <span
          aria-hidden="true"
          className="hidden h-4 w-px bg-line-strong/65 sm:inline-block"
        />
      )}

      <AiQuotaBadge enabled={Boolean(accountId)} className="hidden sm:block" />
    </div>
  );

  // Adaptive Q&A Chat Panel (100% focused on Q&A & chat history)
  const renderZeroSourcesReminder = (tone: "yellow" | "pink" | "mint") => (
    <div className="flex flex-1 items-start justify-center overflow-y-auto bg-canvas/70 p-6">
      <div className="sticky-note mt-8 max-w-sm p-6 text-center">
        <WashiTape variant={tone} className="-top-2.5 left-1/2 -translate-x-1/2" />
        <Layers aria-hidden="true" className="mx-auto h-7 w-7 text-muted" />
        <p className="mt-2.5 font-display text-xl tracking-wide text-ink">
          {t.multiStudyZeroTitle}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          {t.multiStudyZeroBody}
        </p>
        {folderContext && !folderContext.leftSidebarOpen && (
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

  const renderStudyScopeStrip = (mode: "summary" | "mindmap" | "study") => {
    if (!folderContext || isZeroDocScope) return null;

    if (!isMultiDocScope) {
      const targetTitle = singleCheckedDoc?.title ?? doc?.title ?? "";
      return (
        <div className="no-print border-b border-dashed border-line bg-paper-alt/85 px-4 py-2 sm:px-8">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 text-xs">
            <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 py-0.5 font-medium text-ink">
              <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="truncate">{t.multiStudySingleScope(targetTitle)}</span>
            </span>
          </div>
        </div>
      );
    }

    const badgeTone =
      mode === "summary"
        ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
        : mode === "mindmap"
          ? "border-hl-pink-line bg-hl-pink text-hl-pink-ink"
          : "border-hl-mint-line bg-hl-mint text-hl-mint-ink";

    const hasResult =
      mode === "summary"
        ? Boolean(effectiveMultiSummary)
        : mode === "mindmap"
          ? Boolean(effectiveMultiMindmap)
          : Boolean(
              effectiveMultiPack &&
                (effectiveMultiPack.flashcards.length > 0 || effectiveMultiPack.quizzes.length > 0),
            );
    const isFromOwnerCache =
      mode === "summary"
        ? isMultiSummaryFromOwnerCache
        : mode === "mindmap"
          ? isMultiMindmapFromOwnerCache
          : isMultiPackFromOwnerCache;
    const isBusy =
      mode === "summary"
        ? multiSummaryLoading
        : mode === "mindmap"
          ? multiMindmapLoading
          : multiPackLoadingTarget !== null;
    const onRun =
      mode === "summary"
        ? () => void handleGenerateFolderSummary(hasResult)
        : () => void handleGenerateFolderMindmap(hasResult);

    return (
      <div className="no-print border-b border-line bg-surface px-4 py-2.5 sm:px-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold shadow-2xs ${badgeTone}`}
            >
              <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>{t.multiStudyMultiScope(selectedIds.length)}</span>
            </span>
            {hasResult && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  isFromOwnerCache
                    ? "border-hl-pink-line bg-hl-pink/70 text-hl-pink-ink"
                    : "border-line bg-paper-alt text-subtle"
                }`}
              >
                {isFromOwnerCache ? t.multiStudyOwnerCachedBadge : t.multiStudyCachedBadge}
              </span>
            )}
          </div>

          {mode !== "study" && (
            <div className="flex items-center gap-2">
              {mode === "summary" && effectiveMultiSummary && (
                <button
                  type="button"
                  onClick={() => void handleCopyText(effectiveMultiSummary.summary_md)}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-line bg-paper-alt px-3 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  {summaryCopied ? (
                    <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                  <span>{summaryCopied ? t.summaryCopied : t.summaryCopy}</span>
                </button>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={onRun}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
              >
                {hasResult ? (
                  <RefreshCw
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                  />
                ) : (
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                )}
                <span>
                  {isBusy
                    ? t.generating
                    : hasResult
                      ? t.multiStudyRegenerate
                      : t.multiStudyGenerate}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderChatBody = () => {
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
                registerAppendMessages={registerChatAppend}
                onMessageCountChange={setChatMessageCount}
                isVisible={workspaceMode === "pdf" && aiOpen}
                notificationHref={buildWorkspaceHref("chat", undefined, singleCheckedDoc.id)}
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
          onMessageCountChange={setChatMessageCount}
          isVisible={workspaceMode === "pdf" && aiOpen}
          notificationHref={buildWorkspaceHref("chat")}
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
        registerAppendMessages={registerChatAppend}
        onMessageCountChange={setChatMessageCount}
        isVisible={workspaceMode === "pdf" && aiOpen}
        notificationHref={buildWorkspaceHref("chat", undefined, doc.id)}
      />
    );
  };

  // Notes panel rendered directly inside PdfViewer when clicking "Ghi chú (N)"
  const pdfNotesPanel = activeDocumentId ? (
    accountId ? (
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
        onSelectPage={(page) => {
          handleJumpToPdfPage(page);
          setNotesDrawerOpen(false);
        }}
        onFocusNote={handleFocusNote}
      />
    ) : (
      <div className="flex h-full items-start justify-center overflow-y-auto bg-canvas/70 p-5">
        <div className="sticky-note mt-4 max-w-xs p-5 text-center">
          <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
          <StickyNote aria-hidden="true" className="mx-auto h-6 w-6 text-hl-yellow-ink" />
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
    )
  ) : null;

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

          {/* MODE 1: Full-Width Read PDF (with Inline Quick-Ask & Notes Drawer) + Optional SylloKite AI Pane */}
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
                  onQuickAsk={handleQuickAsk}
                  onOpenFullConversation={handleOpenFullConversation}
                  onSelectInlineCitation={handleSelectCitation}
                  notes={documentNotes}
                  notesPanel={pdfNotesPanel}
                  notesPanelOpen={notesDrawerOpen}
                  notesPanelTitle={activeGroup ? gn.groupNotesTab : gn.notesTabPersonal}
                  onToggleNotesPanel={() => setNotesDrawerOpen((open) => !open)}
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

            {/* Desktop Resizable Splitter (only when docked & open) */}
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

            {/* Right SylloKite AI Panel — 100% Dedicated to Q&A & Chat History (kept mounted) */}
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

              {/* Dedicated Q&A Chat Body */}
              <div className="min-h-0 flex-1 overflow-hidden bg-surface">
                {renderChatBody()}
              </div>
            </aside>
          </div>

          {/* MODE 2: Full-Screen Summary Study Sheet (Single-Doc OR Multi-Doc Synthesis) */}
          {workspaceMode === "summary" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas/70">
              {renderStudyScopeStrip("summary")}

              {isZeroDocScope ? (
                renderZeroSourcesReminder("yellow")
              ) : isMultiDocScope ? (
                <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8 sm:py-8">
                  <div className="mx-auto max-w-4xl">
                    {multiSummaryError && (
                      <div
                        role="alert"
                        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-xs text-danger"
                      >
                        <span>{getErrorText(multiSummaryError, t)}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleGenerateFolderSummary(Boolean(effectiveMultiSummary))
                          }
                          className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
                        >
                          <RotateCcw aria-hidden="true" className="h-3 w-3" />
                          {t.retry}
                        </button>
                      </div>
                    )}

                    {effectiveMultiSummary?.ai_fallback && effectiveMultiSummary.fallback_reason && (
                      <div className="mb-4 rounded-xl border border-warning-line bg-warning-soft px-4 py-2.5 text-xs font-medium text-warning">
                        {effectiveMultiSummary.fallback_reason}
                      </div>
                    )}

                    {multiSummaryLoading && !effectiveMultiSummary ? (
                      <div
                        role="status"
                        className="paper-card mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-12 text-center"
                      >
                        <FileText className="h-8 w-8 animate-pulse text-accent" />
                        <p className="text-sm font-medium text-muted">{t.summaryLoading}</p>
                      </div>
                    ) : effectiveMultiSummary ? (
                      <article className="paper-card relative p-6 sm:p-8">
                        <WashiTape variant="yellow" className="-top-2.5 right-10 rotate-2" />
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-line pb-3">
                          <span className="font-display text-2xl tracking-wide text-ink">
                            {t.multiStudySummaryTitle(
                              effectiveMultiSummary.sources.length || selectedIds.length,
                            )}
                          </span>
                          <span className="rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 text-xs font-semibold text-hl-yellow-ink">
                            {multiSummaryLoading
                              ? t.generating
                              : isMultiSummaryFromOwnerCache
                                ? t.multiStudyOwnerCachedBadge
                                : t.multiStudyCachedBadge}
                          </span>
                        </div>

                        <MarkdownSummary
                          content={effectiveMultiSummary.summary_md}
                          sources={effectiveMultiSummary.sources}
                          onSelectDocPage={(docIdx, page) => {
                            const src = effectiveMultiSummary.sources.find(
                              (s) => s.index === docIdx,
                            );
                            if (src) {
                              handleMultiDocJump(src.document_id, page);
                            }
                          }}
                        />

                        {effectiveMultiSummary.sources.length > 0 && (
                          <div className="mt-6 border-t border-dashed border-line pt-4">
                            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">
                              {t.multiStudySourcesHeading}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {effectiveMultiSummary.sources.map((src) => (
                                <button
                                  key={src.document_id}
                                  type="button"
                                  onClick={() => handleMultiDocJump(src.document_id, 1)}
                                  className="inline-flex items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky/75 px-2.5 py-1 text-[11px] font-semibold text-hl-sky-ink transition hover:brightness-95"
                                >
                                  <span className="font-mono">[{src.index}]</span>
                                  <span className="max-w-[220px] truncate">{src.document_title}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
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
                          {t.multiStudySummaryTitle(selectedIds.length)}
                        </p>
                        <p className="mt-1.5 text-xs leading-relaxed text-muted">
                          {t.multiStudySummaryEmpty(selectedIds.length)}
                        </p>
                        <button
                          type="button"
                          disabled={multiSummaryLoading}
                          onClick={() => void handleGenerateFolderSummary(false)}
                          className="mt-5 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                        >
                          <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>{t.multiStudyGenerate}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : doc ? (
                <>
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
                                  Math.min(
                                    doc.page_count,
                                    Number(e.target.value) || doc.page_count,
                                  ),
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
                            onClick={() => void handleCopyText(activeSummary)}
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
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted">
                  <p role="status">{t.workspaceLoading}</p>
                </div>
              )}
            </div>
          )}

          {/* MODE 3: Full-Screen Interactive SVG Mindmap (Single-Doc OR Multi-Doc Synthesis) */}
          {workspaceMode === "mindmap" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
              {renderStudyScopeStrip("mindmap")}
              {isZeroDocScope ? (
                renderZeroSourcesReminder("pink")
              ) : isMultiDocScope ? (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <MindmapView
                    mindmap={effectiveMultiMindmap?.root ?? null}
                    loading={multiMindmapLoading}
                    error={multiMindmapError}
                    onGenerate={(force) => void handleGenerateFolderMindmap(force)}
                    onSelectPage={handleJumpToPdfPage}
                    onSelectNodeSource={(docId, page) => {
                      if (docId) {
                        handleMultiDocJump(docId, page);
                      } else {
                        handleJumpToPdfPage(page);
                      }
                    }}
                    emptyDescription={t.multiStudyMindmapEmpty(selectedIds.length)}
                    generateLabel={t.multiStudyGenerate}
                    regenerateLabel={t.multiStudyRegenerate}
                    hintText={t.multiStudyMindmapHint}
                    fallbackNotice={
                      effectiveMultiMindmap?.ai_fallback
                        ? effectiveMultiMindmap.fallback_reason
                        : null
                    }
                  />
                </div>
              ) : doc ? (
                <div className="min-h-0 flex-1 overflow-hidden">
                  <MindmapView
                    mindmap={mindmap}
                    loading={mindmapLoading}
                    error={mindmapError}
                    onGenerate={(force) => void handleGenerateMindmap(force)}
                    onSelectPage={handleJumpToPdfPage}
                  />
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted">
                  <p role="status">{t.workspaceLoading}</p>
                </div>
              )}
            </div>
          )}

          {/* MODE 4: Full-Screen Study Pack (Single-Doc OR Multi-Doc Synthesis) */}
          {workspaceMode === "study" && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-canvas/70">
              {renderStudyScopeStrip("study")}
              {isZeroDocScope ? (
                renderZeroSourcesReminder("mint")
              ) : isMultiDocScope ? (
                <FolderStudyPackView
                  key={`${multiPackKey}:${studySubTab}`}
                  pack={effectiveMultiPack}
                  selectedCount={selectedIds.length}
                  loadingTarget={multiPackLoadingTarget}
                  error={multiPackError}
                  initialSubTab={studySubTab}
                  onGenerate={(options) => void handleGenerateFolderStudyPack(options)}
                  onJumpToSource={handleMultiDocJump}
                  onRecordExam={handleRecordFolderExam}
                />
              ) : doc ? (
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
                        key={`${initialPack?.id ?? doc.id}:${studySubTab}`}
                        documentId={doc.id}
                        documentTitle={doc.title}
                        pageCount={doc.page_count}
                        tocJson={doc.toc_json}
                        initialPack={initialPack}
                        initialCard={initialCard}
                        initialSubTab={studySubTab}
                        readOnly={isSharedReadOnly}
                        buildNotificationHref={(subTab) =>
                          buildWorkspaceHref("pack", subTab, doc.id)
                        }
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
              ) : (
                <div className="flex flex-1 items-center justify-center text-sm text-muted">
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
