"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Document, Page, pdfjs } from "react-pdf";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Layers,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pin,
  RotateCcw,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  User,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import { StudyMarkdown } from "@/components/StudyMarkdown";
import { pdfCopy } from "@/lib/pdf-copy";
import {
  buildClustersByPage,
  clampPage,
  computeFloatingPosition,
  extractNormalizedSelectionRects,
  formatRelativeNoteTime,
  getClosestPageElement,
  getNoteColorLabel,
  NOTE_COLOR_OPTIONS,
  NOTE_COLOR_STYLES,
  normalizeNoteColor,
  type FloatingAnchorPosition,
  type NoteCluster,
} from "@/lib/pdf-helpers";
import type {
  ChatResponse,
  Citation,
  NoteRect,
  NoteSwatchColor,
  SelectToAskAction,
  SlideNote,
} from "@/lib/types";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

export interface CreatePdfHighlightNoteInput {
  page_number: number;
  content: string;
  color: NoteSwatchColor;
  selected_text: string;
  rects_json: NoteRect[];
}

export interface PdfViewerProps {
  pdfUrl: string;
  activeCitation: Citation | null;
  onClearCitation?: () => void;
  singlePageOnly?: boolean;
  targetPage?: { page: number; seq: number } | null;
  onPageChange?: (page: number) => void;
  /** Inline Quick-Ask handler: calls POST /api/chat and syncs turn into ChatPanel history */
  onQuickAsk?: (questionText: string) => Promise<ChatResponse>;
  /** Opens full SylloKite AI conversation drawer right at the synced reply */
  onOpenFullConversation?: () => void;
  /** Selecting a citation inside Inline Quick-Ask highlights it on the PDF */
  onSelectInlineCitation?: (citation: Citation) => void;
  notes?: SlideNote[];
  notesPanel?: ReactNode;
  notesPanelOpen?: boolean;
  notesPanelTitle?: string;
  onToggleNotesPanel?: () => void;
  currentUserId?: string;
  isGroupOwner?: boolean;
  highlightedNoteId?: string | null;
  highlightedNoteSeq?: number;
  onCreateHighlightNote?: (input: CreatePdfHighlightNoteInput) => Promise<void> | void;
  onDeleteHighlightNote?: (noteId: string) => Promise<void> | void;
}

interface SelectionPopoverState {
  text: string;
  page: number;
  x: number;
  y: number;
  placement: "above" | "below";
  rects: NoteRect[];
  composerPosition: FloatingAnchorPosition;
  quickAskPosition: FloatingAnchorPosition;
}

interface QuickAskPopoverState {
  page: number;
  selectedText: string;
  position: FloatingAnchorPosition;
}

interface NoteComposerState {
  page: number;
  selectedText: string;
  rects: NoteRect[];
  position: FloatingAnchorPosition;
}

interface ActiveNotePopoverState {
  page: number;
  anchorNoteIds: string[];
  pinned: boolean;
  openedAt: number;
  position: FloatingAnchorPosition;
  focusedNoteId: string | null;
}

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.1;
const MAX_SELECTION_CHARS = 600;
const MAX_NOTE_CHARS = 500;
const COMPOSER_WIDTH = 312;
const QUICK_ASK_WIDTH = 376;
const NOTE_POPOVER_WIDTH = 320;

export function PdfViewer({
  pdfUrl,
  activeCitation,
  onClearCitation,
  singlePageOnly = false,
  targetPage = null,
  onPageChange,
  onQuickAsk,
  onOpenFullConversation,
  onSelectInlineCitation,
  notes,
  notesPanel,
  notesPanelOpen = false,
  notesPanelTitle,
  onToggleNotesPanel,
  currentUserId,
  isGroupOwner = false,
  highlightedNoteId = null,
  highlightedNoteSeq,
  onCreateHighlightNote,
  onDeleteHighlightNote,
}: PdfViewerProps) {
  const { locale, t } = usePreferences();
  const copy = pdfCopy[locale];

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const quickAskRef = useRef<HTMLDivElement | null>(null);
  const quickAskInputRef = useRef<HTMLInputElement | null>(null);
  const noteComposerRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const notePopoverRef = useRef<HTMLDivElement | null>(null);
  const firstHighlightRef = useRef<HTMLDivElement | null>(null);
  const highlightRectRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const isMountedRef = useRef(true);
  const currentPageRef = useRef(1);
  const lastFingerprintRef = useRef<string | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  const selectionTimerRef = useRef<number | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const highlightPulseTimerRef = useRef<number | null>(null);
  const highlightOpenTimerRef = useRef<number | null>(null);
  const citationScrollTimerRef = useRef<number | null>(null);
  const quickAskCopyTimerRef = useRef<number | null>(null);
  const lastHandledCitationRef = useRef<Citation | null>(null);
  const lastHandledTargetSeqRef = useRef<number | null>(null);
  const lastHandledHighlightTriggerRef = useRef<string | null>(null);
  const clustersByPageRef = useRef<Map<number, NoteCluster[]>>(new Map());

  const [numPages, setNumPages] = useState<number>(0);
  const [pageAspectRatio, setPageAspectRatio] = useState<number>(1 / 1.414);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageDraft, setPageDraft] = useState<string>("1");
  const mainPageSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [visibleMainPages, setVisibleMainPages] = useState<Set<number>>(
    () => new Set([1, 2, 3]),
  );

  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(640);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Floating selection toolbar, inline Quick-Ask, highlight note composer & note popover
  const [selectionPopover, setSelectionPopover] =
    useState<SelectionPopoverState | null>(null);
  const [quickAskPopover, setQuickAskPopover] =
    useState<QuickAskPopoverState | null>(null);
  const [quickAskInput, setQuickAskInput] = useState<string>("");
  const [quickAskLastPrompt, setQuickAskLastPrompt] = useState<string>("");
  const [quickAskLoading, setQuickAskLoading] = useState<boolean>(false);
  const [quickAskResult, setQuickAskResult] = useState<ChatResponse | null>(null);
  const [quickAskError, setQuickAskError] = useState<boolean>(false);
  const [quickAskCopied, setQuickAskCopied] = useState<boolean>(false);

  const [noteComposer, setNoteComposer] = useState<NoteComposerState | null>(null);
  const [composerContent, setComposerContent] = useState<string>("");
  const [composerColor, setComposerColor] = useState<NoteSwatchColor>("yellow");
  const [composerSaving, setComposerSaving] = useState<boolean>(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  const [activeNotePopover, setActiveNotePopover] =
    useState<ActiveNotePopoverState | null>(null);
  const [pulsingNoteId, setPulsingNoteId] = useState<string | null>(null);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  const [noteDeleteError, setNoteDeleteError] = useState<string | null>(null);
  const [dismissedCitation, setDismissedCitation] = useState<Citation | null>(null);

  const visibleCitation =
    activeCitation && activeCitation !== dismissedCitation
      ? activeCitation
      : null;

  const clustersByPage = useMemo(() => buildClustersByPage(notes), [notes]);

  const activeCluster = useMemo<NoteCluster | null>(() => {
    if (!activeNotePopover) return null;
    const pageClusters = clustersByPage.get(activeNotePopover.page);
    if (!pageClusters || pageClusters.length === 0) return null;
    const idSet = new Set(activeNotePopover.anchorNoteIds);
    return (
      pageClusters.find((cluster) =>
        cluster.notes.some((note) => idSet.has(note.id)),
      ) ?? null
    );
  }, [activeNotePopover, clustersByPage]);

  const highlightedNotePage = useMemo<number | null>(() => {
    if (!highlightedNoteId || !notes) return null;
    const target = notes.find((note) => note.id === highlightedNoteId);
    return target ? target.page_number : null;
  }, [highlightedNoteId, notes]);

  useEffect(() => {
    clustersByPageRef.current = clustersByPage;
  }, [clustersByPage]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (selectionTimerRef.current !== null) window.clearTimeout(selectionTimerRef.current);
      if (hoverOpenTimerRef.current !== null) window.clearTimeout(hoverOpenTimerRef.current);
      if (hoverCloseTimerRef.current !== null) window.clearTimeout(hoverCloseTimerRef.current);
      if (highlightPulseTimerRef.current !== null) window.clearTimeout(highlightPulseTimerRef.current);
      if (highlightOpenTimerRef.current !== null) window.clearTimeout(highlightOpenTimerRef.current);
      if (citationScrollTimerRef.current !== null) window.clearTimeout(citationScrollTimerRef.current);
      if (quickAskCopyTimerRef.current !== null) window.clearTimeout(quickAskCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  // Virtualize main PDF pages so large 100-150 page PDFs only mount pages near the viewport
  useEffect(() => {
    const root = containerRef.current;
    if (!root || singlePageOnly || numPages === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleMainPages((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const pageAttr = (entry.target as HTMLElement).dataset.pageNumber;
            const pageNum = Number.parseInt(pageAttr ?? "", 10);
            if (Number.isNaN(pageNum)) continue;
            if (entry.isIntersecting) {
              if (!next.has(pageNum)) {
                next.add(pageNum);
                changed = true;
              }
            } else if (next.has(pageNum)) {
              next.delete(pageNum);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      {
        root,
        rootMargin: "1200px 0px",
        threshold: 0.01,
      },
    );

    mainPageSlotRefs.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [numPages, singlePageOnly]);

  // Observe scroll container width so Fit Width fills full available space
  // Ignore width=0 when hidden (switching workspace modes) to prevent wasted canvas re-renders
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      if (el.clientWidth <= 0) return;
      const padX = el.clientWidth >= 640 ? 40 : 24;
      const next = Math.max(240, Math.floor(el.clientWidth - padX));
      setContainerWidth((prev) => (prev === next ? prev : next));
    };
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Track Fullscreen API state
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === rootRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  const closeQuickAsk = useCallback(() => {
    setQuickAskPopover(null);
    setQuickAskInput("");
    setQuickAskLastPrompt("");
    setQuickAskResult(null);
    setQuickAskError(false);
    setQuickAskCopied(false);
  }, []);

  // Global Escape handler for popovers and notes drawer
  useEffect(() => {
    if (
      !selectionPopover &&
      !quickAskPopover &&
      !noteComposer &&
      !activeNotePopover &&
      !notesPanelOpen
    ) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (noteComposer) {
        if (!composerSaving) {
          setNoteComposer(null);
          setComposerError(null);
        }
        return;
      }
      if (quickAskPopover) {
        if (!quickAskLoading) closeQuickAsk();
        return;
      }
      if (activeNotePopover) {
        setActiveNotePopover(null);
        setNoteDeleteError(null);
        return;
      }
      if (selectionPopover) {
        setSelectionPopover(null);
        return;
      }
      if (notesPanelOpen && onToggleNotesPanel) {
        onToggleNotesPanel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    selectionPopover,
    quickAskPopover,
    quickAskLoading,
    closeQuickAsk,
    noteComposer,
    composerSaving,
    activeNotePopover,
    notesPanelOpen,
    onToggleNotesPanel,
  ]);

  // Dismiss floating popovers when clicking outside them
  useEffect(() => {
    if (!selectionPopover && !quickAskPopover && !activeNotePopover && !noteComposer) {
      return;
    }
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (!target) return;

      if (
        selectionPopover &&
        (!popoverRef.current || !popoverRef.current.contains(target))
      ) {
        setSelectionPopover(null);
      }

      if (
        quickAskPopover &&
        !quickAskLoading &&
        (!quickAskRef.current || !quickAskRef.current.contains(target))
      ) {
        closeQuickAsk();
      }

      if (
        activeNotePopover &&
        (!notePopoverRef.current || !notePopoverRef.current.contains(target))
      ) {
        const targetEl =
          target.nodeType === Node.ELEMENT_NODE
            ? (target as HTMLElement)
            : target.parentElement;
        if (!targetEl?.closest("[data-note-cluster-id]")) {
          setActiveNotePopover(null);
          setNoteDeleteError(null);
        }
      }

      if (
        noteComposer &&
        !composerSaving &&
        composerContent.trim().length === 0 &&
        (!noteComposerRef.current || !noteComposerRef.current.contains(target))
      ) {
        setNoteComposer(null);
        setComposerError(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [
    selectionPopover,
    quickAskPopover,
    quickAskLoading,
    closeQuickAsk,
    activeNotePopover,
    noteComposer,
    composerSaving,
    composerContent,
  ]);

  const clearHoverTimers = useCallback(() => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const openNotePopoverForElement = useCallback(
    (
      cluster: NoteCluster,
      anchorEl: HTMLElement,
      pinned: boolean,
      focusedNoteId: string | null = null,
    ) => {
      const stage = stageRef.current;
      if (!stage) return;
      const stageRect = stage.getBoundingClientRect();
      const anchorRect = anchorEl.getBoundingClientRect();
      const estimatedHeight = Math.min(340, 110 + cluster.notes.length * 88);
      const position = computeFloatingPosition(
        anchorRect,
        stageRect,
        NOTE_POPOVER_WIDTH,
        estimatedHeight,
      );
      setNoteDeleteError(null);
      setActiveNotePopover({
        page: cluster.page,
        anchorNoteIds: cluster.notes.map((n) => n.id),
        pinned,
        openedAt: Date.now(),
        position,
        focusedNoteId,
      });
    },
    [],
  );

  const handleClusterMouseEnter = useCallback(
    (cluster: NoteCluster, anchorEl: HTMLElement) => {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
        hoverCloseTimerRef.current = null;
      }
      if (activeNotePopover?.pinned) return;
      if (activeCluster?.id === cluster.id && activeNotePopover) return;

      if (hoverOpenTimerRef.current !== null) {
        window.clearTimeout(hoverOpenTimerRef.current);
      }
      hoverOpenTimerRef.current = window.setTimeout(() => {
        hoverOpenTimerRef.current = null;
        if (!isMountedRef.current) return;
        openNotePopoverForElement(cluster, anchorEl, false);
      }, 150);
    },
    [activeCluster, activeNotePopover, openNotePopoverForElement],
  );

  const handleClusterMouseLeave = useCallback(() => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (activeNotePopover?.pinned) return;
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      hoverCloseTimerRef.current = null;
      setActiveNotePopover((prev) => (prev && !prev.pinned ? null : prev));
    }, 220);
  }, [activeNotePopover]);

  const handleClusterClick = useCallback(
    (cluster: NoteCluster, anchorEl: HTMLElement) => {
      const selText = window.getSelection()?.toString().trim() ?? "";
      if (selText.length >= 2) return;

      clearHoverTimers();
      setSelectionPopover(null);
      if (activeNotePopover?.pinned && activeCluster?.id === cluster.id) {
        setActiveNotePopover(null);
        setNoteDeleteError(null);
        return;
      }
      openNotePopoverForElement(cluster, anchorEl, true);
    },
    [activeCluster, activeNotePopover, clearHoverTimers, openNotePopoverForElement],
  );

  const jumpToPage = useCallback(
    (page: number) => {
      const bounded = clampPage(page, numPages);
      programmaticScrollUntilRef.current = Date.now() + 700;
      currentPageRef.current = bounded;
      setCurrentPage(bounded);
      setPageDraft(String(bounded));
      onPageChange?.(bounded);

      if (singlePageOnly) {
        containerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      const pageEl = containerRef.current?.querySelector(
        `[data-page-number="${bounded}"]`,
      );
      pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [numPages, onPageChange, singlePageOnly],
  );

  useEffect(() => {
    if (!noteComposer) return;
    composerTextareaRef.current?.focus({ preventScroll: true });
  }, [noteComposer]);

  useEffect(() => {
    if (!quickAskPopover) return;
    quickAskInputRef.current?.focus({ preventScroll: true });
  }, [quickAskPopover]);

  const handleJumpToCitation = useCallback(() => {
    if (!visibleCitation) return;
    const bounded = clampPage(visibleCitation.page, numPages);
    programmaticScrollUntilRef.current = Date.now() + 800;
    currentPageRef.current = bounded;
    setCurrentPage(bounded);
    setPageDraft(String(bounded));
    onPageChange?.(bounded);

    if (citationScrollTimerRef.current !== null) {
      window.clearTimeout(citationScrollTimerRef.current);
      citationScrollTimerRef.current = null;
    }

    const performScroll = () => {
      citationScrollTimerRef.current = null;
      if (!isMountedRef.current) return;
      if (firstHighlightRef.current) {
        firstHighlightRef.current.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
        return;
      }
      if (singlePageOnly) {
        containerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const pageEl = containerRef.current?.querySelector(
        `[data-page-number="${bounded}"]`,
      );
      pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    if (firstHighlightRef.current && !singlePageOnly) {
      performScroll();
    } else {
      citationScrollTimerRef.current = window.setTimeout(performScroll, 60);
    }
  }, [numPages, onPageChange, singlePageOnly, visibleCitation]);

  const handleClearCitation = useCallback(() => {
    if (citationScrollTimerRef.current !== null) {
      window.clearTimeout(citationScrollTimerRef.current);
      citationScrollTimerRef.current = null;
    }
    lastHandledCitationRef.current = null;
    setDismissedCitation(activeCitation);
    onClearCitation?.();
  }, [activeCitation, onClearCitation]);

  // Jump ONLY when a new visibleCitation reference is explicitly selected by the user
  useEffect(() => {
    if (!visibleCitation) {
      lastHandledCitationRef.current = null;
      return;
    }
    if (visibleCitation === lastHandledCitationRef.current) return;
    lastHandledCitationRef.current = visibleCitation;

    let innerTimer: number | null = null;
    const timer = window.setTimeout(() => {
      const bounded = clampPage(visibleCitation.page, numPages);
      programmaticScrollUntilRef.current = Date.now() + 800;
      currentPageRef.current = bounded;
      setCurrentPage(bounded);
      setPageDraft(String(bounded));
      onPageChange?.(bounded);

      innerTimer = window.setTimeout(() => {
        if (firstHighlightRef.current) {
          firstHighlightRef.current.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
          return;
        }
        const pageEl = containerRef.current?.querySelector(
          `[data-page-number="${bounded}"]`,
        );
        pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      if (innerTimer !== null) window.clearTimeout(innerTimer);
    };
  }, [visibleCitation, numPages, onPageChange]);

  // Jump ONLY once per unique external targetPage.seq (Mindmap / Summary / ?page= deep-link)
  const targetPageNum = targetPage?.page ?? null;
  const targetPageSeq = targetPage?.seq ?? null;
  useEffect(() => {
    if (
      targetPageNum === null ||
      targetPageSeq === null ||
      (!singlePageOnly && numPages === 0) ||
      lastHandledTargetSeqRef.current === targetPageSeq
    ) {
      return;
    }
    lastHandledTargetSeqRef.current = targetPageSeq;

    const timer = window.setTimeout(() => {
      jumpToPage(targetPageNum);
    }, 60);

    return () => window.clearTimeout(timer);
  }, [targetPageNum, targetPageSeq, numPages, singlePageOnly, jumpToPage]);

  // Jump, pulse, and pin popover when highlightedNoteId + highlightedNoteSeq changes
  useEffect(() => {
    if (!highlightedNoteId) return;
    const triggerKey = `${highlightedNoteId}::${highlightedNoteSeq ?? 0}`;
    if (lastHandledHighlightTriggerRef.current === triggerKey) return;

    const targetNote = notes?.find((note) => note.id === highlightedNoteId);
    if (!targetNote) return;
    lastHandledHighlightTriggerRef.current = triggerKey;

    const timer = window.setTimeout(() => {
      const bounded = clampPage(
        targetNote.page_number,
        numPages || targetNote.page_number,
      );
      programmaticScrollUntilRef.current = Date.now() + 900;
      currentPageRef.current = bounded;
      setCurrentPage(bounded);
      setPageDraft(String(bounded));
      onPageChange?.(bounded);

      const hasRects =
        Array.isArray(targetNote.rects_json) &&
        targetNote.rects_json.length > 0;

      if (hasRects) {
        setPulsingNoteId(targetNote.id);
        if (highlightPulseTimerRef.current !== null) {
          window.clearTimeout(highlightPulseTimerRef.current);
        }
        highlightPulseTimerRef.current = window.setTimeout(() => {
          setPulsingNoteId(null);
          highlightPulseTimerRef.current = null;
        }, 2400);
      }

      if (highlightOpenTimerRef.current !== null) {
        window.clearTimeout(highlightOpenTimerRef.current);
      }

      const openTargetRect = () => {
        if (!isMountedRef.current) return;
        const rectEl = highlightRectRefs.current.get(targetNote.id);
        const pageClusters = clustersByPageRef.current.get(bounded) ?? [];
        const cluster = pageClusters.find((c) =>
          c.notes.some((n) => n.id === targetNote.id),
        );
        if (rectEl && cluster) {
          openNotePopoverForElement(cluster, rectEl, true, targetNote.id);
        }
      };

      highlightOpenTimerRef.current = window.setTimeout(() => {
        highlightOpenTimerRef.current = null;
        if (!isMountedRef.current) return;

        const rectEl = highlightRectRefs.current.get(targetNote.id);
        if (rectEl) {
          rectEl.scrollIntoView({ behavior: "smooth", block: "center" });
          highlightOpenTimerRef.current = window.setTimeout(openTargetRect, 260);
          return;
        }

        const pageEl = containerRef.current?.querySelector<HTMLElement>(
          `[data-page-number="${bounded}"]`,
        );
        pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });

        if (hasRects) {
          highlightOpenTimerRef.current = window.setTimeout(() => {
            if (!isMountedRef.current) return;
            const mountedRect = highlightRectRefs.current.get(targetNote.id);
            if (mountedRect) {
              mountedRect.scrollIntoView({
                behavior: "smooth",
                block: "center",
              });
              highlightOpenTimerRef.current = window.setTimeout(openTargetRect, 220);
            }
          }, 220);
        }
      }, 90);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [
    highlightedNoteId,
    highlightedNoteSeq,
    notes,
    numPages,
    onPageChange,
    openNotePopoverForElement,
  ]);

  // Track visible page while scrolling & dismiss transient popovers on scroll
  useEffect(() => {
    const scroller = containerRef.current;
    if (!scroller) return;

    let rafId: number | null = null;
    const handleScroll = () => {
      setSelectionPopover((prev) => (prev ? null : prev));
      setActiveNotePopover((prev) => (prev && !prev.pinned ? null : prev));

      if (singlePageOnly || numPages <= 1) return;
      if (Date.now() < programmaticScrollUntilRef.current) return;
      if (rafId !== null) return;

      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!containerRef.current) return;
        const containerRect = containerRef.current.getBoundingClientRect();
        const anchorY = containerRect.top + containerRect.height * 0.32;
        const pageNodes =
          containerRef.current.querySelectorAll<HTMLElement>("[data-page-number]");
        let bestPage = currentPageRef.current;
        let bestDist = Number.POSITIVE_INFINITY;

        pageNodes.forEach((node) => {
          const rect = node.getBoundingClientRect();
          if (rect.bottom < containerRect.top || rect.top > containerRect.bottom) {
            return;
          }
          const pageVal = Number.parseInt(node.dataset.pageNumber ?? "", 10);
          if (Number.isNaN(pageVal)) return;
          const dist =
            anchorY >= rect.top && anchorY <= rect.bottom
              ? 0
              : Math.min(Math.abs(rect.top - anchorY), Math.abs(rect.bottom - anchorY));
          if (dist < bestDist) {
            bestDist = dist;
            bestPage = pageVal;
          }
        });

        if (bestPage !== currentPageRef.current) {
          currentPageRef.current = bestPage;
          setCurrentPage(bestPage);
          if (document.activeElement !== pageInputRef.current) {
            setPageDraft(String(bestPage));
          }
          onPageChange?.(bestPage);
        }
      });
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [numPages, onPageChange, singlePageOnly]);

  const handleDocumentLoadSuccess = useCallback(
    (loadedPdf: PDFDocumentProxy) => {
      if (!isMountedRef.current) return;
      const prevFingerprint = lastFingerprintRef.current;
      const fingerprint = loadedPdf.fingerprints?.[0] ?? null;
      const isSameDocument =
        fingerprint !== null && fingerprint === prevFingerprint;
      lastFingerprintRef.current = fingerprint;

      setNumPages(loadedPdf.numPages);

      if (!isSameDocument) {
        if (prevFingerprint !== null) {
          currentPageRef.current = 1;
          setCurrentPage(1);
          setPageDraft("1");
        } else {
          const clamped = clampPage(currentPageRef.current, loadedPdf.numPages);
          if (clamped !== currentPageRef.current) {
            currentPageRef.current = clamped;
            setCurrentPage(clamped);
            setPageDraft(String(clamped));
          }
        }
        setSelectionPopover(null);
        closeQuickAsk();
        setNoteComposer(null);
        setActiveNotePopover(null);
        setPulsingNoteId(null);
        setVisibleMainPages(new Set([1, 2, 3]));

        // Measure page 1 aspect ratio for smooth virtualized placeholders
        void loadedPdf
          .getPage(1)
          .then((page) => {
            if (!isMountedRef.current) return;
            const viewport = page.getViewport({ scale: 1 });
            if (viewport.width > 0 && viewport.height > 0) {
              setPageAspectRatio(viewport.width / viewport.height);
            }
          })
          .catch(() => {});
      } else {
        const clamped = clampPage(currentPageRef.current, loadedPdf.numPages);
        if (clamped !== currentPageRef.current) {
          currentPageRef.current = clamped;
          setCurrentPage(clamped);
          setPageDraft(String(clamped));
        }
      }
    },
    [closeQuickAsk],
  );

  const commitPageDraft = () => {
    const parsed = Number.parseInt(pageDraft, 10);
    if (Number.isNaN(parsed)) {
      setPageDraft(String(currentPage));
      return;
    }
    jumpToPage(parsed);
  };

  const handleZoomOut = () => {
    setFitWidth(false);
    setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))));
  };

  const handleZoomIn = () => {
    setFitWidth(false);
    setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
  };

  const handleFitWidth = () => {
    setFitWidth(true);
    setZoom(1);
  };

  const handleToggleFullscreen = () => {
    const target = rootRef.current;
    if (typeof document === "undefined" || !target) return;
    if (document.fullscreenElement === target) {
      if (typeof document.exitFullscreen === "function") {
        void document.exitFullscreen().catch(() => {});
      }
      return;
    }
    if (
      document.fullscreenEnabled &&
      typeof target.requestFullscreen === "function"
    ) {
      void target.requestFullscreen().catch(() => {});
    }
  };

  const scheduleSelectionInspect = useCallback(() => {
    if (!onQuickAsk && !onCreateHighlightNote) return;
    if (selectionTimerRef.current !== null) {
      window.clearTimeout(selectionTimerRef.current);
    }
    selectionTimerRef.current = window.setTimeout(() => {
      selectionTimerRef.current = null;
      const scroller = containerRef.current;
      const stage = stageRef.current;
      if (!scroller || !stage) return;

      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSelectionPopover(null);
        return;
      }

      const normalized = sel.toString().replace(/\s+/g, " ").trim();
      if (normalized.length < 2) {
        setSelectionPopover(null);
        return;
      }

      const range = sel.getRangeAt(0);
      const pageEl =
        getClosestPageElement(sel.anchorNode) ??
        getClosestPageElement(range.commonAncestorContainer) ??
        getClosestPageElement(sel.focusNode);

      if (!pageEl || !scroller.contains(pageEl)) {
        setSelectionPopover(null);
        return;
      }

      const pageNumber = Number.parseInt(pageEl.dataset.pageNumber ?? "", 10);
      if (Number.isNaN(pageNumber) || pageNumber < 1) {
        setSelectionPopover(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setSelectionPopover(null);
        return;
      }

      const normalizedRects = extractNormalizedSelectionRects(range, pageEl);

      const stageRect = stage.getBoundingClientRect();
      const rawCenterX = rect.left + rect.width / 2 - stageRect.left;
      const halfGuard = Math.min(140, Math.max(84, stageRect.width / 2 - 8));
      const clampedX = Math.max(
        halfGuard,
        Math.min(stageRect.width - halfGuard, rawCenterX),
      );

      const aboveY = rect.top - stageRect.top - 10;
      const placement: "above" | "below" = aboveY >= 54 ? "above" : "below";
      const clampedY =
        placement === "above"
          ? Math.max(54, Math.min(stageRect.height - 12, aboveY))
          : Math.max(8, Math.min(stageRect.height - 54, rect.bottom - stageRect.top + 10));

      const cappedText =
        normalized.length > MAX_SELECTION_CHARS
          ? normalized.slice(0, MAX_SELECTION_CHARS).trim()
          : normalized;

      const composerPosition = computeFloatingPosition(
        rect,
        stageRect,
        COMPOSER_WIDTH,
        290,
      );
      const quickAskPosition = computeFloatingPosition(
        rect,
        stageRect,
        QUICK_ASK_WIDTH,
        340,
      );

      setSelectionPopover({
        text: cappedText,
        page: pageNumber,
        x: clampedX,
        y: clampedY,
        placement,
        rects: normalizedRects,
        composerPosition,
        quickAskPosition,
      });
    }, 10);
  }, [onCreateHighlightNote, onQuickAsk]);

  const clearPdfSelection = useCallback(() => {
    window.getSelection()?.removeAllRanges();
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      containerRef.current?.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
  }, []);

  const handleOpenQuickAsk = () => {
    if (!selectionPopover || !onQuickAsk) return;
    clearPdfSelection();
    clearHoverTimers();
    setActiveNotePopover(null);
    setNoteComposer(null);
    setSelectionPopover(null);
    setQuickAskInput("");
    setQuickAskLastPrompt("");
    setQuickAskResult(null);
    setQuickAskError(false);
    setQuickAskCopied(false);
    setQuickAskPopover({
      page: selectionPopover.page,
      selectedText: selectionPopover.text,
      position: selectionPopover.quickAskPosition,
    });
  };

  const runQuickAskPrompt = async (promptText: string) => {
    if (!onQuickAsk || quickAskLoading) return;
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setQuickAskLoading(true);
    setQuickAskError(false);
    setQuickAskLastPrompt(trimmed);
    setQuickAskCopied(false);
    try {
      const res = await onQuickAsk(trimmed);
      if (!isMountedRef.current) return;
      setQuickAskResult(res);
      setQuickAskInput("");
    } catch {
      if (!isMountedRef.current) return;
      setQuickAskError(true);
    } finally {
      if (isMountedRef.current) setQuickAskLoading(false);
    }
  };

  const handleQuickAskPreset = (action: SelectToAskAction) => {
    if (!quickAskPopover) return;
    const prompt = t.selectToAskPrompt(
      action,
      quickAskPopover.selectedText,
      quickAskPopover.page,
    );
    void runQuickAskPrompt(prompt);
  };

  const handleQuickAskSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!quickAskPopover) return;
    const question = quickAskInput.trim();
    if (!question) return;
    const prompt = copy.quickAskCustomPrompt(
      quickAskPopover.page,
      quickAskPopover.selectedText,
      question,
    );
    void runQuickAskPrompt(prompt);
  };

  const handleCopyQuickAskAnswer = async () => {
    if (!quickAskResult?.answer) return;
    try {
      await navigator.clipboard.writeText(quickAskResult.answer);
      setQuickAskCopied(true);
      if (quickAskCopyTimerRef.current !== null) {
        window.clearTimeout(quickAskCopyTimerRef.current);
      }
      quickAskCopyTimerRef.current = window.setTimeout(() => {
        quickAskCopyTimerRef.current = null;
        setQuickAskCopied(false);
      }, 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleOpenNoteComposer = () => {
    if (!selectionPopover || !onCreateHighlightNote) return;

    let rects = selectionPopover.rects;
    if (rects.length === 0) {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        const pageEl =
          mainPageSlotRefs.current.get(selectionPopover.page) ??
          getClosestPageElement(sel.anchorNode) ??
          getClosestPageElement(range.commonAncestorContainer);
        if (pageEl) {
          rects = extractNormalizedSelectionRects(range, pageEl);
        }
      }
    }

    clearPdfSelection();
    clearHoverTimers();
    setActiveNotePopover(null);
    closeQuickAsk();
    setSelectionPopover(null);
    setComposerContent("");
    setComposerError(null);
    setNoteComposer({
      page: selectionPopover.page,
      selectedText: selectionPopover.text,
      rects,
      position: selectionPopover.composerPosition,
    });
  };

  const handleSaveNote = async () => {
    if (!noteComposer || !onCreateHighlightNote || composerSaving) return;
    const trimmed = composerContent.trim().slice(0, MAX_NOTE_CHARS);
    if (!trimmed) return;

    setComposerSaving(true);
    setComposerError(null);
    try {
      await onCreateHighlightNote({
        page_number: noteComposer.page,
        content: trimmed,
        color: composerColor,
        selected_text: noteComposer.selectedText,
        rects_json: noteComposer.rects,
      });
      if (!isMountedRef.current) return;
      setNoteComposer(null);
      setComposerContent("");
      setComposerError(null);
    } catch {
      if (!isMountedRef.current) return;
      setComposerError(copy.saveNoteError);
    } finally {
      if (isMountedRef.current) setComposerSaving(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!onDeleteHighlightNote || deletingNoteId) return;
    setDeletingNoteId(noteId);
    setNoteDeleteError(null);
    try {
      await onDeleteHighlightNote(noteId);
    } catch {
      if (isMountedRef.current) {
        setNoteDeleteError(copy.deleteNoteError);
      }
    } finally {
      if (isMountedRef.current) setDeletingNoteId(null);
    }
  };

  const effectiveScale = fitWidth ? 1 : zoom;
  const pageRenderWidth = Math.max(240, Math.floor(containerWidth * effectiveScale));
  const placeholderHeight = Math.max(
    280,
    Math.round(pageRenderWidth / Math.max(0.25, pageAspectRatio)),
  );

  const pagesToRender = singlePageOnly
    ? [currentPage]
    : Array.from({ length: numPages }, (_, i) => i + 1);

  const notesCount = notes?.length ?? 0;

  return (
    <div
      ref={rootRef}
      className="flex h-full w-full flex-col overflow-hidden bg-paper-alt"
    >
      {/* Streamlined Digital Study-Journal PDF Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-2.5 py-2 text-xs sm:px-3">
        {/* Left: Page Navigation */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => jumpToPage(currentPage - 1)}
            disabled={currentPage <= 1}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
            aria-label={t.previousPage}
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              commitPageDraft();
            }}
            className="flex items-center gap-1.5 font-mono tabular-nums text-muted"
          >
            <input
              ref={pageInputRef}
              type="text"
              inputMode="numeric"
              aria-label={t.jumpPageLabel}
              value={pageDraft}
              onChange={(e) => setPageDraft(e.target.value)}
              onBlur={commitPageDraft}
              className="h-8 w-11 rounded-lg border border-line bg-canvas text-center text-xs font-medium text-ink focus:border-accent"
            />
            <span className="text-subtle">/ {numPages || "–"}</span>
          </form>

          <button
            type="button"
            onClick={() => jumpToPage(currentPage + 1)}
            disabled={!numPages || currentPage >= numPages}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
            aria-label={t.nextPage}
          >
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Right: Fit width + Zoom + Fullscreen + Notes (N) */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={handleFitWidth}
            aria-pressed={fitWidth}
            title={fitWidth ? copy.fitWidthActive : copy.fitWidth}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition ${
              fitWidth
                ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                : "border-line bg-surface text-muted hover:bg-canvas hover:text-ink"
            }`}
          >
            <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{copy.fitWidth}</span>
          </button>

          <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />

          <button
            type="button"
            onClick={handleZoomOut}
            disabled={!fitWidth && zoom <= MIN_ZOOM}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
            aria-label={t.zoomOut}
          >
            <ZoomOut aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitWidth}
            title={t.resetZoom}
            className="min-h-8 min-w-[44px] rounded-lg px-1.5 font-mono text-xs font-medium tabular-nums text-muted transition hover:bg-inset hover:text-ink"
          >
            {Math.round(effectiveScale * 100)}%
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={!fitWidth && zoom >= MAX_ZOOM}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
            aria-label={t.zoomIn}
          >
            <ZoomIn aria-hidden="true" className="h-3.5 w-3.5" />
          </button>

          <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
            title={isFullscreen ? copy.exitFullscreen : copy.enterFullscreen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted transition hover:bg-canvas hover:text-ink"
          >
            {isFullscreen ? (
              <Minimize2 aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 aria-hidden="true" className="h-3.5 w-3.5" />
            )}
          </button>

          {notesPanel && onToggleNotesPanel && (
            <>
              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />
              <button
                type="button"
                onClick={onToggleNotesPanel}
                aria-expanded={notesPanelOpen}
                title={notesPanelTitle || copy.notesToolbarButton(notesCount)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition ${
                  notesPanelOpen
                    ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                    : "border-line bg-surface text-ink hover:border-hl-yellow-line hover:bg-hl-yellow/45 hover:text-hl-yellow-ink"
                }`}
              >
                <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{copy.notesToolbarButton(notesCount)}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Active Citation Banner */}
      {visibleCitation && (
        <div className="no-print flex items-start justify-between gap-2 border-b border-warning-line bg-warning-soft px-3 py-1.5 text-xs text-warning">
          <button
            type="button"
            onClick={handleJumpToCitation}
            title={copy.jumpToHighlight(visibleCitation.page)}
            aria-label={copy.jumpToHighlight(visibleCitation.page)}
            className="min-w-0 flex-1 cursor-pointer rounded-md px-1 py-0.5 text-left transition hover:bg-warning/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning-line"
          >
            <span className="font-semibold">
              {t.citationLabel(visibleCitation.match_level, visibleCitation.page)}
            </span>{" "}
            {visibleCitation.quote ? (
              <span className="italic">&ldquo;{visibleCitation.quote}&rdquo;</span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={handleClearCitation}
            aria-label={copy.clearHighlight}
            title={copy.clearHighlight}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-warning/80 transition hover:bg-warning/15 hover:text-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning-line"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Full-Width PDF Reading Stage */}
      <div className="relative flex flex-1 overflow-hidden">
        <div ref={stageRef} className="relative flex-1 overflow-hidden">
          <div
            ref={containerRef}
            onMouseUp={scheduleSelectionInspect}
            onKeyUp={scheduleSelectionInspect}
            onTouchEnd={scheduleSelectionInspect}
            className="h-full w-full overflow-auto px-3 py-4 sm:px-5 sm:py-5"
          >
            <Document
              file={pdfUrl}
              onLoadSuccess={handleDocumentLoadSuccess}
              loading={
                <div className="flex h-64 items-center justify-center text-sm text-subtle">
                  {t.pdfLoading}
                </div>
              }
              error={
                <div className="rounded-xl border border-danger-line bg-danger-soft p-4 text-sm text-danger">
                  {t.pdfLoadError}
                </div>
              }
            >
              <div className="mx-auto flex w-fit min-w-full flex-col items-center gap-4">
                {pagesToRender.map((pageNum) => {
                  const isCitedPage = visibleCitation?.page === pageNum;
                  const isHighlightedNotePage = highlightedNotePage === pageNum;
                  const isComposingPage = noteComposer?.page === pageNum;
                  const pageClusters = clustersByPage.get(pageNum);
                  const shouldMountPage =
                    singlePageOnly ||
                    visibleMainPages.has(pageNum) ||
                    Math.abs(pageNum - currentPage) <= 1 ||
                    isCitedPage ||
                    isHighlightedNotePage ||
                    isComposingPage;

                  return (
                    <div
                      key={pageNum}
                      ref={(el) => {
                        if (el) mainPageSlotRefs.current.set(pageNum, el);
                        else mainPageSlotRefs.current.delete(pageNum);
                      }}
                      data-page-number={pageNum}
                      style={{
                        width: `${pageRenderWidth}px`,
                        minHeight: `${placeholderHeight}px`,
                        ...(shouldMountPage ? {} : { height: `${placeholderHeight}px` }),
                      }}
                      className="pdf-paper-page relative overflow-hidden rounded-lg shadow-[2px_4px_14px_rgba(43,43,43,0.12)] ring-1 ring-line"
                    >
                      {shouldMountPage ? (
                        <Page
                          pageNumber={pageNum}
                          width={pageRenderWidth}
                          loading={
                            <div
                              style={{ height: `${placeholderHeight}px` }}
                              className="flex items-center justify-center text-xs text-subtle"
                            >
                              {t.pdfLoading}
                            </div>
                          }
                          error={t.pdfPageError}
                          renderAnnotationLayer={true}
                          renderTextLayer={true}
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#faf7f0] p-6 text-[#8c8475]"
                        >
                          <div className="w-3/5 max-w-xs space-y-2 opacity-60">
                            <div className="h-2.5 w-2/3 rounded-full bg-[#e5dec9]" />
                            <div className="h-2 w-full rounded-full bg-[#ede6d8]" />
                            <div className="h-2 w-5/6 rounded-full bg-[#ede6d8]" />
                          </div>
                          <span className="mt-2 font-mono text-xs tabular-nums opacity-75">
                            {copy.pageLabel(pageNum)}
                          </span>
                        </div>
                      )}

                      {/* Independent BBox Overlay Layer (z-index 10, percentage-based) */}
                      <div className="pointer-events-none absolute inset-0 z-10">
                        {isCitedPage &&
                          visibleCitation &&
                          visibleCitation.match_level !== "page" &&
                          visibleCitation.rects.map((r, i) => (
                            <div
                              key={`${visibleCitation.id}-${i}`}
                              ref={i === 0 ? firstHighlightRef : undefined}
                              className={
                                visibleCitation.match_level === "exact"
                                  ? "syllokite-hl-exact absolute rounded-sm"
                                  : "syllokite-hl-block absolute rounded-md"
                              }
                              style={{
                                left: `${r.x * 100}%`,
                                top: `${r.y * 100}%`,
                                width: `${r.w * 100}%`,
                                height: `${r.h * 100}%`,
                              }}
                            />
                          ))}
                      </div>

                      {/* Google-Docs-Style Highlight Notes Overlay */}
                      {shouldMountPage &&
                        ((pageClusters && pageClusters.length > 0) ||
                          (isComposingPage && noteComposer && noteComposer.rects.length > 0)) && (
                          <div className="pointer-events-none absolute inset-0 z-[11]">
                            {pageClusters?.map((cluster) => {
                              const isClusterActive = activeCluster?.id === cluster.id;
                              const clusterColorStyle =
                                NOTE_COLOR_STYLES[cluster.primaryColor];
                              return (
                                <div key={cluster.id}>
                                  {cluster.items.map(({ note, rects }) => {
                                    const noteColor = normalizeNoteColor(note.color);
                                    const isPulsing = pulsingNoteId === note.id;
                                    const overlayColorClass =
                                      NOTE_COLOR_STYLES[noteColor].overlay;
                                    return rects.map((r, rectIdx) => (
                                      <div
                                        key={`${note.id}-${rectIdx}`}
                                        ref={
                                          rectIdx === 0
                                            ? (el) => {
                                                if (el) {
                                                  highlightRectRefs.current.set(note.id, el);
                                                } else {
                                                  highlightRectRefs.current.delete(note.id);
                                                }
                                              }
                                            : undefined
                                        }
                                        role="button"
                                        tabIndex={rectIdx === 0 ? 0 : -1}
                                        aria-label={copy.highlightRegionLabel(
                                          cluster.notes.length,
                                          pageNum,
                                        )}
                                        data-note-cluster-id={cluster.id}
                                        data-highlight-note-id={note.id}
                                        onMouseEnter={(e) =>
                                          handleClusterMouseEnter(cluster, e.currentTarget)
                                        }
                                        onMouseLeave={handleClusterMouseLeave}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleClusterClick(cluster, e.currentTarget);
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            handleClusterClick(cluster, e.currentTarget);
                                          }
                                        }}
                                        className={`syllokite-note-hl ${overlayColorClass} pointer-events-auto absolute cursor-pointer ${
                                          isClusterActive ? "syllokite-note-hl-active" : ""
                                        } ${isPulsing ? "syllokite-note-pulse" : ""}`}
                                        style={{
                                          left: `${r.x * 100}%`,
                                          top: `${r.y * 100}%`,
                                          width: `${r.width * 100}%`,
                                          height: `${r.height * 100}%`,
                                        }}
                                      />
                                    ));
                                  })}

                                  {cluster.notes.length > 1 && (
                                    <button
                                      type="button"
                                      data-note-cluster-id={cluster.id}
                                      aria-label={copy.highlightRegionLabel(
                                        cluster.notes.length,
                                        pageNum,
                                      )}
                                      onMouseEnter={(e) =>
                                        handleClusterMouseEnter(cluster, e.currentTarget)
                                      }
                                      onMouseLeave={handleClusterMouseLeave}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleClusterClick(cluster, e.currentTarget);
                                      }}
                                      style={{
                                        left: `${cluster.badgeAnchor.x * 100}%`,
                                        top: `${cluster.badgeAnchor.y * 100}%`,
                                      }}
                                      className={`pointer-events-auto absolute inline-flex h-4 min-w-4 -translate-y-1/2 translate-x-1/4 items-center justify-center rounded-full border px-1 font-mono text-[10px] font-bold leading-none shadow-xs transition hover:scale-110 ${clusterColorStyle.badge}`}
                                    >
                                      {cluster.notes.length}
                                    </button>
                                  )}
                                </div>
                              );
                            })}

                            {isComposingPage &&
                              noteComposer &&
                              noteComposer.rects.map((r, idx) => (
                                <div
                                  key={`draft-rect-${idx}`}
                                  className={`syllokite-note-hl syllokite-note-hl-draft ${NOTE_COLOR_STYLES[composerColor].overlay} pointer-events-none absolute`}
                                  style={{
                                    left: `${r.x * 100}%`,
                                    top: `${r.y * 100}%`,
                                    width: `${r.width * 100}%`,
                                    height: `${r.height * 100}%`,
                                  }}
                                />
                              ))}
                          </div>
                        )}

                      {/* Tier 3: Page-level spotlight pulse */}
                      {isCitedPage && visibleCitation?.match_level === "page" && (
                        <div className="syllokite-page-pulse pointer-events-none absolute inset-0 z-20 rounded-sm">
                          <span className="absolute right-3 top-3 rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 font-mono text-xs font-semibold text-hl-yellow-ink shadow">
                            {t.pageCitation(pageNum)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Document>
          </div>

          {/* Focused 2-Button Floating Selection Toolbar: Ask AI + Add Note */}
          {(onQuickAsk || onCreateHighlightNote) && selectionPopover && (
            <div
              ref={popoverRef}
              role="toolbar"
              aria-label={copy.selectToAskLabel}
              onMouseDown={(e) => e.preventDefault()}
              style={{
                left: `${selectionPopover.x}px`,
                top: `${selectionPopover.y}px`,
              }}
              className={`no-print absolute z-40 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-1 rounded-full border border-line-strong bg-surface/95 px-1.5 py-1 text-xs shadow-[3px_8px_22px_rgba(43,43,43,0.2)] backdrop-blur-xs ${
                selectionPopover.placement === "above" ? "-translate-y-full" : ""
              }`}
            >
              <span className="hidden rounded-full border border-hl-yellow-line bg-hl-yellow px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink sm:inline-block">
                {copy.pageShort(selectionPopover.page)}
              </span>

              {onQuickAsk && (
                <button
                  type="button"
                  onClick={handleOpenQuickAsk}
                  className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 font-semibold text-ink transition hover:bg-hl-sky hover:text-hl-sky-ink"
                >
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span>{copy.askAi}</span>
                </button>
              )}

              {onQuickAsk && onCreateHighlightNote && (
                <span aria-hidden="true" className="h-4 w-px bg-line" />
              )}

              {onCreateHighlightNote && (
                <button
                  type="button"
                  onClick={handleOpenNoteComposer}
                  className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 font-semibold text-ink transition hover:bg-hl-yellow hover:text-hl-yellow-ink"
                >
                  <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>{copy.addNote}</span>
                </button>
              )}
            </div>
          )}

          {/* Inline Quick-Ask Mini Sticky-Note Chat Popover */}
          {quickAskPopover && onQuickAsk && (
            <div
              ref={quickAskRef}
              role="dialog"
              aria-label={copy.quickAskTitle}
              style={{
                left: `${quickAskPopover.position.left}px`,
                width: `${quickAskPopover.position.width}px`,
                maxHeight: `${Math.max(260, Math.min(440, quickAskPopover.position.maxHeight))}px`,
                ...(quickAskPopover.position.placement === "below"
                  ? { top: `${quickAskPopover.position.top}px` }
                  : { bottom: `${quickAskPopover.position.bottom}px` }),
              }}
              className="no-print absolute z-50 flex flex-col overflow-hidden rounded-2xl border border-hl-sky-line bg-surface shadow-[3px_10px_28px_rgba(43,43,43,0.22)]"
            >
              {/* Pastel Sky Sticky Header */}
              <div className="flex items-center justify-between gap-2 border-b border-hl-sky-line/80 bg-hl-sky px-3 py-2 text-hl-sky-ink">
                <div className="flex min-w-0 items-center gap-2">
                  <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="truncate font-display text-base font-semibold leading-none tracking-wide">
                    {copy.quickAskTitle}
                  </span>
                  <span className="shrink-0 rounded-full border border-current/25 bg-surface/75 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {copy.pageShort(quickAskPopover.page)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={quickAskLoading}
                  onClick={closeQuickAsk}
                  aria-label={copy.quickAskClose}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition hover:bg-surface/60 disabled:opacity-40"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Scrollable Quick-Ask Content */}
              <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                <blockquote className="rounded-r-lg border-l-3 border-l-hl-sky-line bg-paper-alt/80 px-2.5 py-1.5 text-xs italic leading-snug text-muted">
                  <span className="line-clamp-2">
                    &ldquo;{quickAskPopover.selectedText}&rdquo;
                  </span>
                </blockquote>

                {/* 3 One-Tap Prompt Chips */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={quickAskLoading}
                    onClick={() => handleQuickAskPreset("explain")}
                    className="inline-flex min-h-7 items-center gap-1 rounded-full border border-hl-sky-line/80 bg-hl-sky/55 px-2.5 py-1 text-xs font-semibold text-hl-sky-ink transition hover:bg-hl-sky disabled:opacity-50"
                  >
                    <MessageSquare aria-hidden="true" className="h-3 w-3 shrink-0" />
                    <span>{copy.explain}</span>
                  </button>
                  <button
                    type="button"
                    disabled={quickAskLoading}
                    onClick={() => handleQuickAskPreset("summarize")}
                    className="inline-flex min-h-7 items-center gap-1 rounded-full border border-hl-yellow-line/80 bg-hl-yellow/65 px-2.5 py-1 text-xs font-semibold text-hl-yellow-ink transition hover:bg-hl-yellow disabled:opacity-50"
                  >
                    <FileText aria-hidden="true" className="h-3 w-3 shrink-0" />
                    <span>{copy.summarize}</span>
                  </button>
                  <button
                    type="button"
                    disabled={quickAskLoading}
                    onClick={() => handleQuickAskPreset("flashcard")}
                    className="inline-flex min-h-7 items-center gap-1 rounded-full border border-hl-mint-line/80 bg-hl-mint/65 px-2.5 py-1 text-xs font-semibold text-hl-mint-ink transition hover:bg-hl-mint disabled:opacity-50"
                  >
                    <Layers aria-hidden="true" className="h-3 w-3 shrink-0" />
                    <span>{copy.flashcard}</span>
                  </button>
                </div>

                {/* Loading State */}
                {quickAskLoading && (
                  <div
                    role="status"
                    className="flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2.5 text-xs font-medium text-subtle"
                  >
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-accent" />
                    <span>{copy.quickAskLoading}</span>
                  </div>
                )}

                {/* Error State */}
                {quickAskError && !quickAskLoading && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger"
                  >
                    <span>{copy.quickAskError}</span>
                    {quickAskLastPrompt && (
                      <button
                        type="button"
                        onClick={() => void runQuickAskPrompt(quickAskLastPrompt)}
                        className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2 py-0.5 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
                      >
                        <RotateCcw aria-hidden="true" className="h-3 w-3" />
                        <span>{t.retry}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Inline AI Answer */}
                {quickAskResult && !quickAskLoading && (
                  <div className="rounded-xl border border-line bg-canvas/90 p-3 text-xs leading-relaxed text-ink">
                    <StudyMarkdown
                      content={quickAskResult.answer}
                      renderIeeeCitation={(ieeeIndex, _raw, key) => {
                        const cit = quickAskResult.citations[ieeeIndex - 1];
                        if (!cit) return null;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => onSelectInlineCitation?.(cit)}
                            title={
                              cit.quote
                                ? `${t.pageNumber(cit.page)} — “${cit.quote}”`
                                : t.jumpToSource
                            }
                            className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1 py-0 font-mono text-[10px] font-bold leading-4 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                          >
                            [{ieeeIndex}]
                          </button>
                        );
                      }}
                    />

                    {quickAskResult.ai_fallback && quickAskResult.fallback_reason && (
                      <p
                        role="status"
                        className="mt-2 flex items-start gap-1.5 rounded-lg border border-warning-line/80 bg-warning-soft/75 px-2 py-1 text-[11px] leading-snug text-warning"
                      >
                        <AlertTriangle aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" />
                        <span>{quickAskResult.fallback_reason}</span>
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-line pt-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyQuickAskAnswer()}
                        className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-muted transition hover:bg-inset hover:text-ink"
                      >
                        {quickAskCopied ? (
                          <Check aria-hidden="true" className="h-3 w-3 text-success" />
                        ) : (
                          <Copy aria-hidden="true" className="h-3 w-3" />
                        )}
                        <span>{quickAskCopied ? copy.quickAskCopied : copy.quickAskCopy}</span>
                      </button>

                      {onOpenFullConversation && (
                        <button
                          type="button"
                          onClick={() => {
                            closeQuickAsk();
                            onOpenFullConversation();
                          }}
                          className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent transition hover:bg-hl-sky"
                        >
                          <span>{copy.quickAskViewFullChat}</span>
                          <ArrowRight aria-hidden="true" className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Free-form Question Input */}
              <form
                onSubmit={handleQuickAskSubmit}
                className="flex items-center gap-1.5 border-t border-line bg-paper-alt/80 px-2.5 py-2"
              >
                <input
                  ref={quickAskInputRef}
                  type="text"
                  value={quickAskInput}
                  onChange={(e) => setQuickAskInput(e.target.value)}
                  disabled={quickAskLoading}
                  aria-label={copy.quickAskPlaceholder}
                  placeholder={copy.quickAskPlaceholder}
                  className="min-h-8 flex-1 rounded-xl border border-line-strong bg-surface px-2.5 py-1 text-xs text-ink focus:border-accent disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={quickAskLoading || !quickAskInput.trim()}
                  aria-label={copy.quickAskSend}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                >
                  <Send aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}

          {/* Compact Sticky-Note Composer Popover */}
          {noteComposer && onCreateHighlightNote && (
            <div
              ref={noteComposerRef}
              role="dialog"
              aria-label={copy.newNoteTitle}
              style={{
                left: `${noteComposer.position.left}px`,
                width: `${noteComposer.position.width}px`,
                maxHeight: `${noteComposer.position.maxHeight}px`,
                ...(noteComposer.position.placement === "below"
                  ? { top: `${noteComposer.position.top}px` }
                  : { bottom: `${noteComposer.position.bottom}px` }),
              }}
              className="no-print absolute z-50 flex flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[3px_10px_28px_rgba(43,43,43,0.22)]"
            >
              <div
                className={`flex items-center justify-between gap-2 border-b px-3 py-2 ${NOTE_COLOR_STYLES[composerColor].header}`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <StickyNote aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="truncate font-display text-base font-semibold leading-none tracking-wide">
                    {copy.newNoteTitle}
                  </span>
                  <span className="shrink-0 rounded-full border border-current/25 bg-surface/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {copy.pageShort(noteComposer.page)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (composerSaving) return;
                    setNoteComposer(null);
                    setComposerError(null);
                  }}
                  aria-label={copy.cancelNote}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition hover:bg-surface/60"
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3">
                <blockquote
                  className={`rounded-r-lg border-l-3 bg-paper-alt/80 px-2.5 py-1.5 text-xs italic leading-snug text-muted ${NOTE_COLOR_STYLES[composerColor].accentBorder}`}
                >
                  <span className="line-clamp-2">
                    &ldquo;{noteComposer.selectedText}&rdquo;
                  </span>
                </blockquote>

                <div className="space-y-1">
                  <textarea
                    ref={composerTextareaRef}
                    rows={3}
                    maxLength={MAX_NOTE_CHARS}
                    value={composerContent}
                    onChange={(e) => setComposerContent(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveNote();
                      }
                    }}
                    placeholder={copy.notePlaceholder}
                    disabled={composerSaving}
                    className="w-full resize-none rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs leading-relaxed text-ink focus:border-accent disabled:opacity-60"
                  />
                  <div className="flex items-center justify-between text-[11px] text-subtle">
                    <span className="hidden sm:inline">{copy.ctrlEnterHint}</span>
                    <span className="ml-auto font-mono tabular-nums">
                      {composerContent.length}/{MAX_NOTE_CHARS}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted">
                    {copy.noteColorLabel}
                  </span>
                  <div
                    role="radiogroup"
                    aria-label={copy.noteColorLabel}
                    className="flex items-center gap-1.5"
                  >
                    {NOTE_COLOR_OPTIONS.map((color) => {
                      const isSelected = composerColor === color;
                      const label = getNoteColorLabel(color, copy);
                      return (
                        <button
                          key={color}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          aria-label={label}
                          title={label}
                          disabled={composerSaving}
                          onClick={() => setComposerColor(color)}
                          className={`h-6 w-6 rounded-full border-2 transition ${NOTE_COLOR_STYLES[color].swatch} ${
                            isSelected
                              ? "scale-110 ring-2 ring-accent ring-offset-2 ring-offset-surface"
                              : "opacity-80 hover:scale-105 hover:opacity-100"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>

                {composerError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-danger-line bg-danger-soft px-2.5 py-1.5 text-xs text-danger"
                  >
                    {composerError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={composerSaving}
                    onClick={() => {
                      setNoteComposer(null);
                      setComposerError(null);
                    }}
                    className="inline-flex min-h-8 items-center justify-center rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-medium text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-50"
                  >
                    {copy.cancelNote}
                  </button>
                  <button
                    type="button"
                    disabled={composerSaving || composerContent.trim().length === 0}
                    onClick={() => void handleSaveNote()}
                    className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                  >
                    {composerSaving && (
                      <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      {composerSaving ? copy.savingNote : copy.saveNote}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Grouped Paper Sticky-Note Popover (Hover preview + Click-to-pin) */}
          {activeNotePopover && activeCluster && (
            <div
              ref={notePopoverRef}
              role="dialog"
              aria-label={copy.noteCount(activeCluster.notes.length)}
              onMouseEnter={() => {
                if (hoverCloseTimerRef.current !== null) {
                  window.clearTimeout(hoverCloseTimerRef.current);
                  hoverCloseTimerRef.current = null;
                }
              }}
              onMouseLeave={handleClusterMouseLeave}
              style={{
                left: `${activeNotePopover.position.left}px`,
                width: `${activeNotePopover.position.width}px`,
                maxHeight: `${activeNotePopover.position.maxHeight}px`,
                ...(activeNotePopover.position.placement === "below"
                  ? { top: `${activeNotePopover.position.top}px` }
                  : { bottom: `${activeNotePopover.position.bottom}px` }),
              }}
              className="no-print absolute z-50 flex flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[3px_10px_28px_rgba(43,43,43,0.22)]"
            >
              <div
                className={`flex items-center justify-between gap-2 border-b px-3 py-2 ${NOTE_COLOR_STYLES[activeCluster.primaryColor].header}`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <StickyNote aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span className="truncate font-display text-base font-semibold leading-none tracking-wide">
                    {copy.noteCount(activeCluster.notes.length)}
                  </span>
                  <span className="shrink-0 rounded-full border border-current/25 bg-surface/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink">
                    {copy.pageShort(activeCluster.page)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {activeNotePopover.pinned ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-current/25 bg-surface/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink">
                      <Pin aria-hidden="true" className="h-2.5 w-2.5" />
                      <span className="hidden sm:inline">{copy.pinnedBadge}</span>
                    </span>
                  ) : (
                    <span className="hidden text-[11px] opacity-80 sm:inline">
                      {copy.pinHint}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      clearHoverTimers();
                      setActiveNotePopover(null);
                      setNoteDeleteError(null);
                    }}
                    aria-label={copy.closeNotesPopover}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-lg transition hover:bg-surface/60"
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
                {noteDeleteError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-danger-line bg-danger-soft px-2.5 py-1.5 text-xs text-danger"
                  >
                    {noteDeleteError}
                  </p>
                )}

                {activeCluster.notes.map((note, idx) => {
                  const displayColor = normalizeNoteColor(note.color);
                  const styleSet = NOTE_COLOR_STYLES[displayColor];
                  const canDelete =
                    Boolean(onDeleteHighlightNote) &&
                    ((Boolean(currentUserId) && note.author_id === currentUserId) ||
                      (note.source === "group" && Boolean(isGroupOwner)));
                  const isDeleting = deletingNoteId === note.id;
                  const isFocused = activeNotePopover.focusedNoteId === note.id;
                  const relTime = formatRelativeNoteTime(
                    note.created_at,
                    activeNotePopover.openedAt,
                    locale,
                    copy,
                  );
                  const prevQuote =
                    idx > 0 ? activeCluster.notes[idx - 1].selected_text : null;
                  const showQuote =
                    Boolean(note.selected_text?.trim()) &&
                    (idx === 0 || note.selected_text !== prevQuote);

                  return (
                    <article
                      key={note.id}
                      className={`rounded-xl border border-line border-l-4 bg-canvas/85 p-2.5 transition ${styleSet.accentBorder} ${
                        isFocused ? "ring-2 ring-accent/55" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-ink">
                            {note.author_name?.trim() || copy.anonymousAuthor}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                              note.source === "group"
                                ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                                : "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                            }`}
                          >
                            {note.source === "group" ? (
                              <Users aria-hidden="true" className="h-2.5 w-2.5" />
                            ) : (
                              <User aria-hidden="true" className="h-2.5 w-2.5" />
                            )}
                            <span>
                              {note.source === "group"
                                ? copy.groupBadge
                                : copy.personalBadge}
                            </span>
                          </span>
                          {relTime && (
                            <span className="font-mono text-[11px] tabular-nums text-subtle">
                              {relTime}
                            </span>
                          )}
                        </div>

                        {canDelete && (
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteNote(note.id)}
                            aria-label={copy.deleteNote}
                            title={copy.deleteNote}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                          >
                            {isDeleting ? (
                              <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>

                      {showQuote && note.selected_text && (
                        <p className="mt-1.5 line-clamp-2 rounded-md bg-paper-alt/85 px-2 py-1 text-[11px] italic leading-snug text-muted">
                          &ldquo;{note.selected_text}&rdquo;
                        </p>
                      )}

                      <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">
                        {note.content}
                      </p>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* Slide-Over Notes Panel inside PDF Reader (toggled by "Notes (N)" button) */}
          {notesPanel && notesPanelOpen && onToggleNotesPanel && (
            <div className="no-print absolute inset-0 z-30 flex justify-end">
              <button
                type="button"
                aria-label={copy.closeNotesDrawer}
                onClick={onToggleNotesPanel}
                className="flex-1 bg-scrim/25 backdrop-blur-[1px]"
              />
              <aside
                aria-label={notesPanelTitle || copy.notesToolbarButton(notesCount)}
                className="flex h-full w-[340px] max-w-[92vw] shrink-0 flex-col border-l border-line bg-surface shadow-2xl"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] px-3.5 py-2.5 text-hl-yellow-ink">
                  <div className="flex min-w-0 items-center gap-2">
                    <StickyNote aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span className="truncate font-display text-lg leading-none tracking-wide text-ink">
                      {notesPanelTitle || copy.notesToolbarButton(notesCount)}
                    </span>
                    {notesCount > 0 && (
                      <span className="rounded-full border border-hl-yellow-line bg-surface/85 px-1.5 py-0.25 font-mono text-[11px] font-bold tabular-nums text-ink">
                        {notesCount}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onToggleNotesPanel}
                    aria-label={copy.closeNotesDrawer}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-surface/75 hover:text-ink"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">{notesPanel}</div>
              </aside>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
