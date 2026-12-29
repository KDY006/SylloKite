"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { RefProxy } from "pdfjs-dist/types/src/display/api";
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  LayoutGrid,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelLeft,
  RefreshCw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import { pdfCopy, type PdfViewerCopy } from "@/lib/pdf-copy";
import type { Citation } from "@/lib/types";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

export interface AiTocNode {
  title: string;
  page: number;
  children?: AiTocNode[];
}

export type SelectToAskAction = "explain" | "summarize" | "flashcard";

export interface SelectToAskPayload {
  action: SelectToAskAction;
  text: string;
  page: number;
}

export interface PdfViewerProps {
  pdfUrl: string;
  activeCitation: Citation | null;
  singlePageOnly?: boolean;
  targetPage?: { page: number; seq: number } | null;
  onPageChange?: (page: number) => void;
  initialAiToc?: AiTocNode[] | null;
  onGenerateAiToc?: (force?: boolean) => Promise<AiTocNode[]>;
  onSelectToAsk?: (payload: SelectToAskPayload) => void;
}

interface RawOutlineNode {
  title?: string;
  dest?: string | unknown[] | null;
  items?: RawOutlineNode[];
}

interface SelectionPopoverState {
  text: string;
  page: number;
  x: number;
  y: number;
  placement: "above" | "below";
}

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.1;
const MINIMAP_THUMB_WIDTH = 156;
const MAX_SELECTION_CHARS = 600;

function clampPage(page: number, total: number): number {
  if (total <= 0) return Math.max(1, page);
  return Math.max(1, Math.min(total, page));
}

async function resolveDestinationPage(
  pdfDoc: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined
): Promise<number | null> {
  if (!dest) return null;
  try {
    const resolved =
      typeof dest === "string" ? await pdfDoc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const first = resolved[0];
    if (typeof first === "number" && Number.isFinite(first)) {
      return clampPage(first + 1, pdfDoc.numPages);
    }
    if (first && typeof first === "object") {
      const idx = await pdfDoc.getPageIndex(first as RefProxy);
      if (Number.isFinite(idx)) {
        return clampPage(idx + 1, pdfDoc.numPages);
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveOutlineTree(
  pdfDoc: PDFDocumentProxy,
  nodes: RawOutlineNode[],
  depth = 0
): Promise<AiTocNode[]> {
  if (depth > 5 || !nodes.length) return [];
  const result: AiTocNode[] = [];

  for (const node of nodes) {
    const title = (node.title ?? "").replace(/\s+/g, " ").trim();
    const resolvedPage = await resolveDestinationPage(pdfDoc, node.dest);
    const children =
      Array.isArray(node.items) && node.items.length > 0
        ? await resolveOutlineTree(pdfDoc, node.items, depth + 1)
        : [];

    if (!title) {
      if (children.length > 0) result.push(...children);
      continue;
    }

    const effectivePage = resolvedPage ?? children[0]?.page ?? null;
    if (effectivePage === null) continue;

    result.push(
      children.length > 0
        ? { title, page: effectivePage, children }
        : { title, page: effectivePage }
    );
  }

  return result;
}

async function extractNativeOutline(pdfDoc: PDFDocumentProxy): Promise<AiTocNode[]> {
  try {
    const outline = await pdfDoc.getOutline();
    if (!Array.isArray(outline) || outline.length === 0) return [];
    return await resolveOutlineTree(pdfDoc, outline as RawOutlineNode[], 0);
  } catch {
    return [];
  }
}

function getClosestPageElement(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as HTMLElement)
      : node.parentElement;
  return el ? el.closest<HTMLElement>("[data-page-number]") : null;
}

function TocTree({
  nodes,
  currentPage,
  onJump,
  copy,
  depth = 0,
}: {
  nodes: AiTocNode[];
  currentPage: number;
  onJump: (page: number) => void;
  copy: PdfViewerCopy;
  depth?: number;
}) {
  return (
    <ul className={depth === 0 ? "space-y-1" : "mt-1 space-y-0.5 border-l border-line pl-2.5"}>
      {nodes.map((node, index) => {
        const isActive = node.page === currentPage;
        const hasChildren = Boolean(node.children && node.children.length > 0);
        return (
          <li key={`${depth}-${index}-${node.page}-${node.title}`}>
            <button
              type="button"
              onClick={() => onJump(node.page)}
              className={`group flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                isActive
                  ? "border border-hl-yellow-line bg-hl-yellow font-semibold text-hl-yellow-ink"
                  : "border border-transparent text-ink hover:bg-inset"
              }`}
              title={`${node.title} (${copy.pageLabel(node.page)})`}
            >
              <span
                className={`line-clamp-2 leading-snug ${
                  depth === 0 ? "font-medium" : "text-muted group-hover:text-ink"
                }`}
              >
                {node.title}
              </span>
              <span
                className={`shrink-0 font-mono text-xs tabular-nums ${
                  isActive ? "text-hl-yellow-ink" : "text-subtle"
                }`}
              >
                {node.page}
              </span>
            </button>
            {hasChildren && node.children && (
              <TocTree
                nodes={node.children}
                currentPage={currentPage}
                onJump={onJump}
                copy={copy}
                depth={depth + 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function MinimapSkeleton({ pageNum }: { pageNum: number }) {
  return (
    <div className="flex h-full w-full flex-col justify-between bg-[#faf7f0] p-3 text-[#8c8475]">
      <div className="space-y-1.5">
        <div className="h-2 w-3/4 rounded-full bg-[#e5dec9]" />
        <div className="h-1.5 w-full rounded-full bg-[#ede6d8]" />
        <div className="h-1.5 w-5/6 rounded-full bg-[#ede6d8]" />
      </div>
      <div className="space-y-1.5">
        <div className="h-1.5 w-full rounded-full bg-[#ede6d8]" />
        <div className="h-1.5 w-4/5 rounded-full bg-[#ede6d8]" />
      </div>
      <div className="text-right font-mono text-xs tabular-nums opacity-70">
        {pageNum}
      </div>
    </div>
  );
}

function MinimapList({
  pdfDoc,
  numPages,
  currentPage,
  aspectRatio,
  onSelectPage,
  copy,
}: {
  pdfDoc: PDFDocumentProxy | null;
  numPages: number;
  currentPage: number;
  aspectRatio: number;
  onSelectPage: (page: number) => void;
  copy: PdfViewerCopy;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => new Set([1, 2, 3]));

  const pages = useMemo(
    () => Array.from({ length: numPages }, (_, i) => i + 1),
    [numPages]
  );

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || numPages === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        setVisiblePages((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const pageAttr = (entry.target as HTMLElement).dataset.minimapPage;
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
        rootMargin: "240px 0px",
        threshold: 0.01,
      }
    );

    slotRefs.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [numPages]);

  useEffect(() => {
    const activeEl = slotRefs.current.get(currentPage);
    if (!activeEl) return;
    activeEl.scrollIntoView({ behavior: "auto", block: "nearest" });
  }, [currentPage]);

  if (!numPages) {
    return (
      <div className="flex h-40 items-center justify-center p-4 text-center text-xs text-subtle">
        {copy.minimapEmpty}
      </div>
    );
  }

  return (
    <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3">
      <div className="flex flex-col items-center gap-3">
        {pages.map((pageNum) => {
          const isCurrent = pageNum === currentPage;
          const isMounted = Boolean(pdfDoc) && visiblePages.has(pageNum);
          return (
            <button
              key={pageNum}
              ref={(el) => {
                if (el) slotRefs.current.set(pageNum, el);
                else slotRefs.current.delete(pageNum);
              }}
              data-minimap-page={pageNum}
              type="button"
              onClick={() => onSelectPage(pageNum)}
              aria-current={isCurrent ? "page" : undefined}
              aria-label={copy.pageLabel(pageNum)}
              className={`group flex w-full flex-col items-center gap-1.5 rounded-xl border p-2 transition ${
                isCurrent
                  ? "border-hl-yellow-line bg-hl-yellow/45 shadow-xs"
                  : "border-transparent hover:border-line hover:bg-inset/70"
              }`}
            >
              <div
                className={`pdf-paper-page relative w-[156px] overflow-hidden rounded-md shadow-xs ring-1 transition ${
                  isCurrent ? "ring-hl-yellow-line" : "ring-line group-hover:ring-line-strong"
                }`}
                style={{ aspectRatio }}
              >
                {isMounted && pdfDoc ? (
                  <Page
                    pdf={pdfDoc}
                    pageNumber={pageNum}
                    width={MINIMAP_THUMB_WIDTH}
                    devicePixelRatio={1}
                    renderTextLayer={false}
                    renderAnnotationLayer={false}
                    loading={<MinimapSkeleton pageNum={pageNum} />}
                    error={<MinimapSkeleton pageNum={pageNum} />}
                  />
                ) : (
                  <MinimapSkeleton pageNum={pageNum} />
                )}
              </div>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-xs tabular-nums ${
                  isCurrent
                    ? "border border-hl-yellow-line bg-hl-yellow font-semibold text-hl-yellow-ink"
                    : "text-subtle group-hover:text-ink"
                }`}
              >
                {pageNum}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PdfViewer({
  pdfUrl,
  activeCitation,
  singlePageOnly = false,
  targetPage = null,
  onPageChange,
  initialAiToc = null,
  onGenerateAiToc,
  onSelectToAsk,
}: PdfViewerProps) {
  const { locale, t } = usePreferences();
  const copy = pdfCopy[locale];

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const firstHighlightRef = useRef<HTMLDivElement | null>(null);

  const isMountedRef = useRef(true);
  const currentPageRef = useRef(1);
  const lastFingerprintRef = useRef<string | null>(null);
  const programmaticScrollUntilRef = useRef(0);
  const selectionTimerRef = useRef<number | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageAspectRatio, setPageAspectRatio] = useState<number>(1 / 1.414);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageDraft, setPageDraft] = useState<string>("1");

  const [fitWidth, setFitWidth] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(640);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [sidebarTab, setSidebarTab] = useState<"toc" | "minimap">("toc");

  const [outlineLoading, setOutlineLoading] = useState<boolean>(false);
  const [nativeOutline, setNativeOutline] = useState<AiTocNode[] | null>(null);
  const [localAiToc, setLocalAiToc] = useState<AiTocNode[] | null>(null);
  const [aiTocLoading, setAiTocLoading] = useState<boolean>(false);
  const [aiTocError, setAiTocError] = useState<boolean>(false);
  const [aiTocAttempted, setAiTocAttempted] = useState<boolean>(false);

  const [selectionPopover, setSelectionPopover] =
    useState<SelectionPopoverState | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (selectionTimerRef.current !== null) {
        window.clearTimeout(selectionTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  // Observe scroll container width so Fit Width fills full available space
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const padX = el.clientWidth >= 640 ? 40 : 24;
      const next = Math.max(240, Math.floor(el.clientWidth - padX));
      setContainerWidth(next);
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

  // Global Escape handler for selection popover and mobile sidebar
  useEffect(() => {
    if (!selectionPopover && !sidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selectionPopover) {
        setSelectionPopover(null);
        return;
      }
      if (sidebarOpen && window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectionPopover, sidebarOpen]);

  // Dismiss Select-to-Ask popover when clicking outside it
  useEffect(() => {
    if (!selectionPopover) return;
    const onMouseDown = (event: MouseEvent) => {
      if (
        popoverRef.current &&
        event.target instanceof Node &&
        popoverRef.current.contains(event.target)
      ) {
        return;
      }
      setSelectionPopover(null);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [selectionPopover]);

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
        `[data-page-number="${bounded}"]`
      );
      pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [numPages, onPageChange, singlePageOnly]
  );

  // Jump when activeCitation changes
  useEffect(() => {
    if (!activeCitation) return;

    const timer = window.setTimeout(() => {
      const bounded = clampPage(activeCitation.page, numPages);
      programmaticScrollUntilRef.current = Date.now() + 800;
      currentPageRef.current = bounded;
      setCurrentPage(bounded);
      setPageDraft(String(bounded));
      onPageChange?.(bounded);

      window.setTimeout(() => {
        if (firstHighlightRef.current) {
          firstHighlightRef.current.scrollIntoView({
            behavior: "smooth",
            block: "center",
          });
          return;
        }
        const pageEl = containerRef.current?.querySelector(
          `[data-page-number="${bounded}"]`
        );
        pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [activeCitation, numPages, onPageChange]);

  // Jump when external targetPage prop changes
  const targetPageNum = targetPage?.page ?? null;
  const targetPageSeq = targetPage?.seq ?? null;
  useEffect(() => {
    if (targetPageNum === null || targetPageSeq === null) return;

    const timer = window.setTimeout(() => {
      jumpToPage(targetPageNum);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [targetPageNum, targetPageSeq, jumpToPage]);

  // Track visible page while scrolling & dismiss floating selection toolbar on scroll
  useEffect(() => {
    const scroller = containerRef.current;
    if (!scroller) return;

    let rafId: number | null = null;
    const handleScroll = () => {
      setSelectionPopover((prev) => (prev ? null : prev));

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

  const handleDocumentLoadSuccess = useCallback((loadedPdf: PDFDocumentProxy) => {
    if (!isMountedRef.current) return;
    const prevFingerprint = lastFingerprintRef.current;
    const fingerprint = loadedPdf.fingerprints?.[0] ?? null;
    const isSameDocument =
      fingerprint !== null && fingerprint === prevFingerprint;
    lastFingerprintRef.current = fingerprint;

    setPdfDoc(loadedPdf);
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
      setLocalAiToc(null);
      setAiTocAttempted(false);
      setAiTocError(false);
      setSelectionPopover(null);
      setNativeOutline(null);
      setOutlineLoading(true);

      // Measure page 1 aspect ratio for accurate minimap skeletons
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

      // Extract native embedded PDF outline (0 AI tokens)
      void extractNativeOutline(loadedPdf).then((outline) => {
        if (!isMountedRef.current) return;
        setNativeOutline(outline.length > 0 ? outline : null);
        setOutlineLoading(false);
      });
    } else {
      const clamped = clampPage(currentPageRef.current, loadedPdf.numPages);
      if (clamped !== currentPageRef.current) {
        currentPageRef.current = clamped;
        setCurrentPage(clamped);
        setPageDraft(String(clamped));
      }
    }
  }, []);

  const handleGenerateAiToc = useCallback(
    async (force = false) => {
      if (!onGenerateAiToc || aiTocLoading) return;
      setAiTocLoading(true);
      setAiTocError(false);
      try {
        const nodes = await onGenerateAiToc(force);
        if (!isMountedRef.current) return;
        setLocalAiToc(Array.isArray(nodes) ? nodes : []);
        setAiTocAttempted(true);
      } catch {
        if (!isMountedRef.current) return;
        setAiTocError(true);
      } finally {
        if (isMountedRef.current) setAiTocLoading(false);
      }
    },
    [aiTocLoading, onGenerateAiToc]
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
    if (!onSelectToAsk) return;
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

      const stageRect = stage.getBoundingClientRect();
      const rawCenterX = rect.left + rect.width / 2 - stageRect.left;
      const halfGuard = Math.min(180, Math.max(96, stageRect.width / 2 - 8));
      const clampedX = Math.max(
        halfGuard,
        Math.min(stageRect.width - halfGuard, rawCenterX)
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

      setSelectionPopover({
        text: cappedText,
        page: pageNumber,
        x: clampedX,
        y: clampedY,
        placement,
      });
    }, 10);
  }, [onSelectToAsk]);

  const handleSelectToAskAction = (action: SelectToAskAction) => {
    if (!selectionPopover || !onSelectToAsk) return;
    const payload: SelectToAskPayload = {
      action,
      text: selectionPopover.text,
      page: selectionPopover.page,
    };
    window.getSelection()?.removeAllRanges();
    setSelectionPopover(null);
    onSelectToAsk(payload);
  };

  const handleSidebarJump = useCallback(
    (page: number) => {
      jumpToPage(page);
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        setSidebarOpen(false);
      }
    },
    [jumpToPage]
  );

  const effectiveAiToc = useMemo<AiTocNode[] | null>(() => {
    if (localAiToc !== null) return localAiToc;
    if (initialAiToc && initialAiToc.length > 0) return initialAiToc;
    return null;
  }, [initialAiToc, localAiToc]);

  const effectiveScale = fitWidth ? 1 : zoom;
  const pageRenderWidth = Math.max(240, Math.floor(containerWidth * effectiveScale));

  const pagesToRender = singlePageOnly
    ? [currentPage]
    : Array.from({ length: numPages }, (_, i) => i + 1);

  return (
    <div
      ref={rootRef}
      className="flex h-full w-full flex-col overflow-hidden bg-paper-alt"
    >
      {/* Browser-style Digital Study-Journal PDF Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-2.5 py-2 text-xs sm:px-3">
        <div className="flex items-center gap-1.5">
          {!singlePageOnly && (
            <>
              <button
                type="button"
                onClick={() => setSidebarOpen((open) => !open)}
                aria-label={copy.toggleSidebar}
                aria-pressed={sidebarOpen}
                title={copy.toggleSidebar}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                  sidebarOpen
                    ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                    : "border-line bg-surface text-muted hover:bg-canvas hover:text-ink"
                }`}
              >
                <PanelLeft aria-hidden="true" className="h-4 w-4" />
              </button>
              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />
            </>
          )}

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

        <div className="flex items-center gap-1">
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
            className="min-h-8 min-w-[48px] rounded-lg px-2 font-mono text-xs font-medium tabular-nums text-muted transition hover:bg-inset hover:text-ink"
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
        </div>
      </div>

      {/* Active Citation Banner */}
      {activeCitation && (
        <div className="border-b border-warning-line bg-warning-soft px-3.5 py-2 text-xs text-warning">
          <span className="font-semibold">
            {t.citationLabel(activeCitation.match_level, activeCitation.page)}
          </span>{" "}
          {activeCitation.quote ? (
            <span className="italic">&ldquo;{activeCitation.quote}&rdquo;</span>
          ) : null}
        </div>
      )}

      {/* Main Viewer Body: Collapsible Left Sidebar + Full-Window PDF Stage */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Collapsible Left Sidebar (desktop inline ~256px, mobile overlay drawer) */}
        {!singlePageOnly && sidebarOpen && (
          <div className="no-print absolute inset-0 z-30 flex lg:static lg:inset-auto lg:z-auto">
            <aside
              aria-label={copy.sidebarTitle}
              className="flex h-full w-64 shrink-0 flex-col border-r border-line bg-sidebar shadow-xl lg:shadow-none"
            >
              {/* Sidebar Header */}
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <span className="font-display text-base tracking-wide text-ink">
                  {copy.sidebarTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label={copy.closeSidebar}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>

              {/* Pastel Paper-Cut Sidebar Tabs */}
              <div
                role="tablist"
                aria-label={copy.sidebarTitle}
                className="grid grid-cols-2 gap-1.5 border-b border-line bg-paper-alt px-2.5 pt-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === "toc"}
                  onClick={() => setSidebarTab("toc")}
                  className={`index-tab-top inline-flex min-h-8 items-center justify-center gap-1.5 rounded-t-xl border border-b-0 px-2.5 py-1.5 text-xs font-semibold ${
                    sidebarTab === "toc"
                      ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                      : "border-line bg-surface/65 text-muted hover:bg-hl-yellow/40 hover:text-ink"
                  }`}
                >
                  <ListTree aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{copy.tocTab}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sidebarTab === "minimap"}
                  onClick={() => setSidebarTab("minimap")}
                  className={`index-tab-top inline-flex min-h-8 items-center justify-center gap-1.5 rounded-t-xl border border-b-0 px-2.5 py-1.5 text-xs font-semibold ${
                    sidebarTab === "minimap"
                      ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                      : "border-line bg-surface/65 text-muted hover:bg-hl-sky/40 hover:text-ink"
                  }`}
                >
                  <LayoutGrid aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{copy.minimapTab}</span>
                </button>
              </div>

              {/* Tab 1: Smart Hybrid TOC */}
              {sidebarTab === "toc" ? (
                <div role="tabpanel" className="flex flex-1 flex-col overflow-y-auto p-3">
                  {outlineLoading ? (
                    <div className="flex items-center gap-2 rounded-xl border border-line bg-surface p-3 text-xs text-subtle">
                      <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      <span>{copy.tocLoading}</span>
                    </div>
                  ) : nativeOutline && nativeOutline.length > 0 ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-full border border-hl-mint-line bg-hl-mint px-2.5 py-0.5 text-xs font-semibold text-hl-mint-ink">
                          {copy.nativeTocBadge}
                        </span>
                      </div>
                      <TocTree
                        nodes={nativeOutline}
                        currentPage={currentPage}
                        onJump={handleSidebarJump}
                        copy={copy}
                      />
                    </div>
                  ) : effectiveAiToc && effectiveAiToc.length > 0 ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-hl-sky-line bg-hl-sky px-2.5 py-0.5 text-xs font-semibold text-hl-sky-ink">
                          <Sparkles aria-hidden="true" className="h-3 w-3" />
                          {copy.aiTocBadge}
                        </span>
                        {onGenerateAiToc && (
                          <button
                            type="button"
                            onClick={() => void handleGenerateAiToc(true)}
                            disabled={aiTocLoading}
                            title={copy.regenerateAiToc}
                            className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink disabled:opacity-50"
                          >
                            <RefreshCw
                              aria-hidden="true"
                              className={`h-3 w-3 ${aiTocLoading ? "animate-spin" : ""}`}
                            />
                            <span>{copy.regenerateAiToc}</span>
                          </button>
                        )}
                      </div>
                      {aiTocError && (
                        <p
                          role="alert"
                          className="rounded-lg border border-danger-line bg-danger-soft px-2.5 py-2 text-xs text-danger"
                        >
                          {copy.aiTocError}
                        </p>
                      )}
                      <TocTree
                        nodes={effectiveAiToc}
                        currentPage={currentPage}
                        onJump={handleSidebarJump}
                        copy={copy}
                      />
                    </div>
                  ) : onGenerateAiToc ? (
                    <div className="paper-card space-y-3 p-3.5">
                      <div className="space-y-1">
                        <p className="font-display text-base leading-snug text-ink">
                          {copy.noNativeTocTitle}
                        </p>
                        <p className="text-xs leading-relaxed text-muted">
                          {aiTocAttempted ? copy.aiTocEmpty : copy.noNativeTocHint}
                        </p>
                      </div>

                      {aiTocError && (
                        <p
                          role="alert"
                          className="rounded-lg border border-danger-line bg-danger-soft px-2.5 py-2 text-xs text-danger"
                        >
                          {copy.aiTocError}
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleGenerateAiToc(aiTocAttempted)}
                        disabled={aiTocLoading || !numPages}
                        className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                      >
                        {aiTocLoading ? (
                          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {aiTocLoading
                            ? copy.generatingAiToc
                            : aiTocAttempted
                              ? copy.regenerateAiToc
                              : copy.generateAiToc}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-line bg-surface p-3 text-xs leading-relaxed text-subtle">
                      {copy.noTocReadOnly}
                    </div>
                  )}
                </div>
              ) : (
                /* Tab 2: Lazy Minimap Thumbnails */
                <div role="tabpanel" className="flex flex-1 flex-col overflow-hidden">
                  <MinimapList
                    pdfDoc={pdfDoc}
                    numPages={numPages}
                    currentPage={currentPage}
                    aspectRatio={pageAspectRatio}
                    onSelectPage={handleSidebarJump}
                    copy={copy}
                  />
                </div>
              )}
            </aside>

            {/* Mobile scrim backdrop */}
            <button
              type="button"
              aria-label={copy.closeSidebar}
              onClick={() => setSidebarOpen(false)}
              className="flex-1 bg-scrim/45 backdrop-blur-[1px] lg:hidden"
            />
          </div>
        )}

        {/* Full-Window PDF Reading Stage */}
        <div ref={stageRef} className="relative flex-1 overflow-hidden">
          <div
            ref={containerRef}
            onMouseUp={scheduleSelectionInspect}
            onKeyUp={scheduleSelectionInspect}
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
                  const isCitedPage = activeCitation?.page === pageNum;
                  return (
                    <div
                      key={pageNum}
                      data-page-number={pageNum}
                      className="pdf-paper-page relative overflow-hidden rounded-lg shadow-[2px_4px_14px_rgba(43,43,43,0.12)] ring-1 ring-line"
                    >
                      <Page
                        pageNumber={pageNum}
                        width={pageRenderWidth}
                        loading={t.pdfLoading}
                        error={t.pdfPageError}
                        renderAnnotationLayer={true}
                        renderTextLayer={true}
                      />

                      {/* Independent BBox Overlay Layer (z-index 10, percentage-based) */}
                      <div className="pointer-events-none absolute inset-0 z-10">
                        {isCitedPage &&
                          activeCitation.match_level !== "page" &&
                          activeCitation.rects.map((r, i) => (
                            <div
                              key={`${activeCitation.id}-${i}`}
                              ref={i === 0 ? firstHighlightRef : undefined}
                              className={
                                activeCitation.match_level === "exact"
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

                      {/* Tier 3: Page-level spotlight pulse for visual/unmatched slides */}
                      {isCitedPage && activeCitation.match_level === "page" && (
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

          {/* Select-to-Ask Floating Paper Toolbar */}
          {onSelectToAsk && selectionPopover && (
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
              <span className="hidden rounded-full border border-hl-yellow-line bg-hl-yellow px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink sm:inline-block">
                {copy.pageShort(selectionPopover.page)}
              </span>
              <button
                type="button"
                onClick={() => handleSelectToAskAction("explain")}
                className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-medium text-ink transition hover:bg-hl-sky hover:text-hl-sky-ink"
              >
                <MessageSquare aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{copy.explain}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectToAskAction("summarize")}
                className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-medium text-ink transition hover:bg-hl-yellow hover:text-hl-yellow-ink"
              >
                <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{copy.summarize}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectToAskAction("flashcard")}
                className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-medium text-ink transition hover:bg-hl-mint hover:text-hl-mint-ink"
              >
                <Layers aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>{copy.flashcard}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
