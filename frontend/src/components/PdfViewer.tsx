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
  Pin,
  RefreshCw,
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
import { pdfCopy, type PdfViewerCopy } from "@/lib/pdf-copy";
import type { Locale } from "@/lib/preferences";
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

export type HighlightNoteColor = "yellow" | "mint" | "blue" | "pink" | "sky";

export interface PdfNoteRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfHighlightNote {
  id: string;
  group_id: string | null;
  document_id: string;
  page_number: number;
  author_id: string;
  author_name: string;
  content: string;
  color: HighlightNoteColor;
  selected_text: string | null;
  rects_json: PdfNoteRect[] | null;
  source: "personal" | "group";
  created_at: string;
}

export interface CreatePdfHighlightNoteInput {
  page_number: number;
  content: string;
  color: "yellow" | "mint" | "blue" | "pink";
  selected_text: string;
  rects_json: PdfNoteRect[];
}

export interface PdfViewerProps {
  pdfUrl: string;
  activeCitation: Citation | null;
  onClearCitation?: () => void;
  singlePageOnly?: boolean;
  targetPage?: { page: number; seq: number } | null;
  onPageChange?: (page: number) => void;
  initialAiToc?: AiTocNode[] | null;
  onGenerateAiToc?: (force?: boolean) => Promise<AiTocNode[]>;
  onSelectToAsk?: (payload: SelectToAskPayload) => void;
  notes?: PdfHighlightNote[];
  currentUserId?: string;
  isGroupOwner?: boolean;
  highlightedNoteId?: string | null;
  highlightedNoteSeq?: number;
  onCreateHighlightNote?: (input: CreatePdfHighlightNoteInput) => Promise<void> | void;
  onDeleteHighlightNote?: (noteId: string) => Promise<void> | void;
}

interface RawOutlineNode {
  title?: string;
  dest?: string | unknown[] | null;
  items?: RawOutlineNode[];
}

type WritableHighlightColor = "yellow" | "mint" | "blue" | "pink";

interface FloatingAnchorPosition {
  left: number;
  width: number;
  placement: "above" | "below";
  top?: number;
  bottom?: number;
  maxHeight: number;
}

interface SelectionPopoverState {
  text: string;
  page: number;
  x: number;
  y: number;
  placement: "above" | "below";
  rects: PdfNoteRect[];
  composerPosition: FloatingAnchorPosition;
}

interface NoteComposerState {
  page: number;
  selectedText: string;
  rects: PdfNoteRect[];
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

interface NormalizedHighlightNote {
  note: PdfHighlightNote;
  rects: PdfNoteRect[];
}

interface NoteCluster {
  id: string;
  page: number;
  items: NormalizedHighlightNote[];
  notes: PdfHighlightNote[];
  primaryColor: WritableHighlightColor;
  badgeAnchor: { x: number; y: number };
}

const MIN_ZOOM = 0.6;
const MAX_ZOOM = 2.0;
const ZOOM_STEP = 0.1;
const MINIMAP_THUMB_WIDTH = 156;
const MAX_SELECTION_CHARS = 600;
const MAX_NOTE_RECTS = 32;
const MAX_NOTE_CHARS = 500;
const COMPOSER_WIDTH = 312;
const NOTE_POPOVER_WIDTH = 320;

const NOTE_COLOR_OPTIONS: readonly WritableHighlightColor[] = [
  "yellow",
  "mint",
  "blue",
  "pink",
] as const;

const NOTE_COLOR_STYLES: Record<
  WritableHighlightColor,
  {
    overlay: string;
    header: string;
    swatch: string;
    accentBorder: string;
    badge: string;
  }
> = {
  yellow: {
    overlay: "syllokite-note-hl-yellow",
    header: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
    swatch: "bg-hl-yellow border-hl-yellow-line",
    accentBorder: "border-l-hl-yellow-line",
    badge: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
  },
  mint: {
    overlay: "syllokite-note-hl-mint",
    header: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
    swatch: "bg-hl-mint border-hl-mint-line",
    accentBorder: "border-l-hl-mint-line",
    badge: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
  },
  blue: {
    overlay: "syllokite-note-hl-blue",
    header: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
    swatch: "bg-hl-sky border-hl-sky-line",
    accentBorder: "border-l-hl-sky-line",
    badge: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
  },
  pink: {
    overlay: "syllokite-note-hl-pink",
    header: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
    swatch: "bg-hl-pink border-hl-pink-line",
    accentBorder: "border-l-hl-pink-line",
    badge: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
  },
};

function normalizeNoteColor(color: HighlightNoteColor): WritableHighlightColor {
  return color === "sky" ? "blue" : color;
}

function getNoteColorLabel(color: WritableHighlightColor, copy: PdfViewerCopy): string {
  switch (color) {
    case "yellow":
      return copy.colorYellow;
    case "mint":
      return copy.colorMint;
    case "blue":
      return copy.colorBlue;
    case "pink":
      return copy.colorPink;
  }
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function sanitizeNoteRect(rect: PdfNoteRect): PdfNoteRect | null {
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height)
  ) {
    return null;
  }
  const x = round4(clamp01(rect.x));
  const y = round4(clamp01(rect.y));
  const width = round4(Math.min(1 - x, clamp01(rect.width)));
  const height = round4(Math.min(1 - y, clamp01(rect.height)));
  if (width <= 0.001 || height <= 0.001) return null;
  return { x, y, width, height };
}

function normalizeClientRectToPage(
  rect: DOMRect,
  pageRect: DOMRect
): PdfNoteRect | null {
  if (rect.width < 1 || rect.height < 1) return null;
  const left = Math.max(pageRect.left, rect.left);
  const top = Math.max(pageRect.top, rect.top);
  const right = Math.min(pageRect.right, rect.right);
  const bottom = Math.min(pageRect.bottom, rect.bottom);
  if (right - left < 1 || bottom - top < 1) return null;

  const x = round4(clamp01((left - pageRect.left) / pageRect.width));
  const y = round4(clamp01((top - pageRect.top) / pageRect.height));
  const width = round4(
    Math.min(1 - x, clamp01((right - left) / pageRect.width))
  );
  const height = round4(
    Math.min(1 - y, clamp01((bottom - top) / pageRect.height))
  );
  if (width <= 0.001 || height <= 0.001) return null;
  return { x, y, width, height };
}

function extractNormalizedSelectionRects(
  range: Range,
  pageEl: HTMLElement
): PdfNoteRect[] {
  const pageRect = pageEl.getBoundingClientRect();
  if (pageRect.width <= 0 || pageRect.height <= 0) return [];

  const rawRects: PdfNoteRect[] = [];
  const clientRects = Array.from(range.getClientRects());
  for (const r of clientRects) {
    const normalized = normalizeClientRectToPage(r, pageRect);
    if (normalized) rawRects.push(normalized);
  }

  if (rawRects.length === 0) {
    const fallback = normalizeClientRectToPage(
      range.getBoundingClientRect(),
      pageRect
    );
    return fallback ? [fallback] : [];
  }

  // Group into visual lines and merge adjacent spans on the same line
  rawRects.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));

  const lines: PdfNoteRect[][] = [];
  for (const rect of rawRects) {
    let matchedLine: PdfNoteRect[] | null = null;
    for (const line of lines) {
      const ref = line[0];
      const overlapY =
        Math.min(ref.y + ref.height, rect.y + rect.height) -
        Math.max(ref.y, rect.y);
      const minH = Math.min(ref.height, rect.height);
      const maxH = Math.max(ref.height, rect.height);
      if (overlapY >= minH * 0.55 && maxH <= minH * 1.65) {
        matchedLine = line;
        break;
      }
    }
    if (matchedLine) {
      matchedLine.push(rect);
    } else {
      lines.push([rect]);
    }
  }

  const merged: PdfNoteRect[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let current = line[0];
    for (let i = 1; i < line.length; i += 1) {
      const next = line[i];
      if (next.x <= current.x + current.width + 0.015) {
        const x = Math.min(current.x, next.x);
        const y = Math.min(current.y, next.y);
        const right = Math.max(current.x + current.width, next.x + next.width);
        const bottom = Math.max(
          current.y + current.height,
          next.y + next.height
        );
        current = {
          x: round4(x),
          y: round4(y),
          width: round4(Math.min(1 - x, right - x)),
          height: round4(Math.min(1 - y, bottom - y)),
        };
      } else {
        merged.push(current);
        current = next;
      }
    }
    merged.push(current);
  }

  merged.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  return merged.slice(0, MAX_NOTE_RECTS);
}

function noteRectsOverlap(
  a: PdfNoteRect,
  b: PdfNoteRect,
  padding = 0.004
): boolean {
  return !(
    a.x + a.width + padding < b.x ||
    b.x + b.width + padding < a.x ||
    a.y + a.height + padding < b.y ||
    b.y + b.height + padding < a.y
  );
}

function notesOverlap(a: PdfNoteRect[], b: PdfNoteRect[]): boolean {
  for (const ra of a) {
    for (const rb of b) {
      if (noteRectsOverlap(ra, rb)) return true;
    }
  }
  return false;
}

function buildClustersByPage(
  notes: PdfHighlightNote[] | undefined
): Map<number, NoteCluster[]> {
  const result = new Map<number, NoteCluster[]>();
  if (!notes || notes.length === 0) return result;

  const byPage = new Map<number, NormalizedHighlightNote[]>();
  for (const note of notes) {
    if (!Array.isArray(note.rects_json) || note.rects_json.length === 0) {
      continue;
    }
    const cleanRects = note.rects_json
      .map(sanitizeNoteRect)
      .filter((r): r is PdfNoteRect => r !== null)
      .slice(0, MAX_NOTE_RECTS);
    if (cleanRects.length === 0) continue;

    const list = byPage.get(note.page_number) ?? [];
    list.push({ note, rects: cleanRects });
    byPage.set(note.page_number, list);
  }

  byPage.forEach((pageItems, pageNum) => {
    const visited = new Array<boolean>(pageItems.length).fill(false);
    const clusters: NoteCluster[] = [];

    for (let i = 0; i < pageItems.length; i += 1) {
      if (visited[i]) continue;
      visited[i] = true;
      const queue = [i];
      const groupIndices: number[] = [];

      while (queue.length > 0) {
        const idx = queue.shift()!;
        groupIndices.push(idx);
        for (let j = 0; j < pageItems.length; j += 1) {
          if (visited[j]) continue;
          if (notesOverlap(pageItems[idx].rects, pageItems[j].rects)) {
            visited[j] = true;
            queue.push(j);
          }
        }
      }

      const items = groupIndices
        .map((idx) => pageItems[idx])
        .sort(
          (a, b) =>
            Date.parse(a.note.created_at) - Date.parse(b.note.created_at) ||
            a.note.id.localeCompare(b.note.id)
        );

      const clusterNotes = items.map((item) => item.note);
      const latestNote = clusterNotes[clusterNotes.length - 1];

      // Anchor the multi-note count pill at the top-most rightmost rect edge
      let topRect = items[0].rects[0];
      for (const item of items) {
        for (const rect of item.rects) {
          if (
            rect.y < topRect.y - 0.005 ||
            (Math.abs(rect.y - topRect.y) <= 0.005 &&
              rect.x + rect.width > topRect.x + topRect.width)
          ) {
            topRect = rect;
          }
        }
      }

      clusters.push({
        id: `p${pageNum}:${clusterNotes.map((n) => n.id).join("|")}`,
        page: pageNum,
        items,
        notes: clusterNotes,
        primaryColor: normalizeNoteColor(latestNote.color),
        badgeAnchor: {
          x: Math.min(0.985, topRect.x + topRect.width),
          y: Math.max(0.015, topRect.y),
        },
      });
    }

    result.set(pageNum, clusters);
  });

  return result;
}

function computeFloatingPosition(
  anchorRect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  },
  stageRect: DOMRect,
  preferredWidth: number,
  estimatedHeight: number
): FloatingAnchorPosition {
  const margin = 8;
  const gap = 10;
  const availableW = Math.max(220, stageRect.width - margin * 2);
  const width = Math.min(preferredWidth, availableW);

  const rawLeft =
    anchorRect.left + anchorRect.width / 2 - stageRect.left - width / 2;
  const left = Math.max(
    margin,
    Math.min(Math.max(margin, stageRect.width - width - margin), rawLeft)
  );

  const anchorTopRel = anchorRect.top - stageRect.top;
  const anchorBottomRel = anchorRect.bottom - stageRect.top;
  const spaceBelow = stageRect.height - anchorBottomRel - gap - margin;
  const spaceAbove = anchorTopRel - gap - margin;
  const minComfortHeight = Math.min(
    estimatedHeight,
    Math.max(150, stageRect.height - margin * 2)
  );

  if (
    spaceBelow >= minComfortHeight ||
    (spaceBelow >= spaceAbove && spaceBelow >= 150)
  ) {
    const top = Math.max(
      margin,
      Math.min(
        Math.max(margin, stageRect.height - 150 - margin),
        anchorBottomRel + gap
      )
    );
    return {
      left,
      width,
      placement: "below",
      top,
      maxHeight: Math.max(140, stageRect.height - top - margin),
    };
  }

  if (spaceAbove >= 150) {
    const bottom = Math.max(
      margin,
      Math.min(
        Math.max(margin, stageRect.height - 150 - margin),
        stageRect.height - (anchorTopRel - gap)
      )
    );
    return {
      left,
      width,
      placement: "above",
      bottom,
      maxHeight: Math.max(140, stageRect.height - bottom - margin),
    };
  }

  return {
    left,
    width,
    placement: "below",
    top: margin,
    maxHeight: Math.max(140, stageRect.height - margin * 2),
  };
}

function formatRelativeNoteTime(
  iso: string,
  referenceNow: number,
  locale: Locale,
  copy: PdfViewerCopy
): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((referenceNow - ts) / 1000));
  if (diffSec < 60) return copy.justNow;
  if (diffSec < 3600) return copy.minutesAgo(Math.floor(diffSec / 60));
  if (diffSec < 86400) return copy.hoursAgo(Math.floor(diffSec / 3600));
  if (diffSec < 86400 * 7) return copy.daysAgo(Math.floor(diffSec / 86400));
  try {
    return new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-US", {
      month: "short",
      day: "numeric",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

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
    const root = scrollRef.current;
    const activeEl = slotRefs.current.get(currentPage);
    if (!root || !activeEl) return;
    const elTop = activeEl.offsetTop;
    const elBottom = elTop + activeEl.offsetHeight;
    const viewTop = root.scrollTop;
    const viewBottom = viewTop + root.clientHeight;
    if (elTop < viewTop) {
      root.scrollTo({ top: Math.max(0, elTop - 12), behavior: "auto" });
    } else if (elBottom > viewBottom) {
      root.scrollTo({
        top: Math.max(0, elBottom - root.clientHeight + 12),
        behavior: "auto",
      });
    }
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
  onClearCitation,
  singlePageOnly = false,
  targetPage = null,
  onPageChange,
  initialAiToc = null,
  onGenerateAiToc,
  onSelectToAsk,
  notes,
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
  const lastHandledCitationRef = useRef<Citation | null>(null);
  const lastHandledTargetSeqRef = useRef<number | null>(null);
  const lastHandledHighlightTriggerRef = useRef<string | null>(null);
  const clustersByPageRef = useRef<Map<number, NoteCluster[]>>(new Map());

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [pageAspectRatio, setPageAspectRatio] = useState<number>(1 / 1.414);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageDraft, setPageDraft] = useState<string>("1");
  const mainPageSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [visibleMainPages, setVisibleMainPages] = useState<Set<number>>(
    () => new Set([1, 2, 3])
  );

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
  const [noteComposer, setNoteComposer] = useState<NoteComposerState | null>(
    null
  );
  const [composerContent, setComposerContent] = useState<string>("");
  const [composerColor, setComposerColor] =
    useState<WritableHighlightColor>("yellow");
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
        cluster.notes.some((note) => idSet.has(note.id))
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
      if (selectionTimerRef.current !== null) {
        window.clearTimeout(selectionTimerRef.current);
      }
      if (hoverOpenTimerRef.current !== null) {
        window.clearTimeout(hoverOpenTimerRef.current);
      }
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
      }
      if (highlightPulseTimerRef.current !== null) {
        window.clearTimeout(highlightPulseTimerRef.current);
      }
      if (highlightOpenTimerRef.current !== null) {
        window.clearTimeout(highlightOpenTimerRef.current);
      }
      if (citationScrollTimerRef.current !== null) {
        window.clearTimeout(citationScrollTimerRef.current);
      }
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
      }
    );

    mainPageSlotRefs.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [numPages, singlePageOnly]);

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

  // Global Escape handler for popovers and mobile sidebar
  useEffect(() => {
    if (
      !selectionPopover &&
      !noteComposer &&
      !activeNotePopover &&
      !sidebarOpen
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
      if (activeNotePopover) {
        setActiveNotePopover(null);
        setNoteDeleteError(null);
        return;
      }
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
  }, [
    selectionPopover,
    noteComposer,
    composerSaving,
    activeNotePopover,
    sidebarOpen,
  ]);

  // Dismiss floating popovers when clicking outside them
  useEffect(() => {
    if (!selectionPopover && !activeNotePopover && !noteComposer) return;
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
      focusedNoteId: string | null = null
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
        estimatedHeight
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
    []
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
    [activeCluster, activeNotePopover, openNotePopoverForElement]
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
    [activeCluster, activeNotePopover, clearHoverTimers, openNotePopoverForElement]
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
        `[data-page-number="${bounded}"]`
      );
      pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [numPages, onPageChange, singlePageOnly]
  );

  useEffect(() => {
    if (!noteComposer) return;
    composerTextareaRef.current?.focus({ preventScroll: true });
  }, [noteComposer]);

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
        `[data-page-number="${bounded}"]`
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
          `[data-page-number="${bounded}"]`
        );
        pageEl?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    }, 0);

    return () => {
      window.clearTimeout(timer);
      if (innerTimer !== null) window.clearTimeout(innerTimer);
    };
  }, [visibleCitation, numPages, onPageChange]);

  // Jump ONLY once per unique external targetPage.seq (TOC / Mindmap / ?page= deep-link / explicit jump)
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
        numPages || targetNote.page_number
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
          c.notes.some((n) => n.id === targetNote.id)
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
          `[data-page-number="${bounded}"]`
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
              highlightOpenTimerRef.current = window.setTimeout(
                openTargetRect,
                220
              );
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
      setNoteComposer(null);
      setActiveNotePopover(null);
      setPulsingNoteId(null);
      setNativeOutline(null);
      setOutlineLoading(true);
      setVisibleMainPages(new Set([1, 2, 3]));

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
    if (!onSelectToAsk && !onCreateHighlightNote) return;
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
      const halfGuard = Math.min(220, Math.max(96, stageRect.width / 2 - 8));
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

      const composerPosition = computeFloatingPosition(
        rect,
        stageRect,
        COMPOSER_WIDTH,
        290
      );

      setSelectionPopover({
        text: cappedText,
        page: pageNumber,
        x: clampedX,
        y: clampedY,
        placement,
        rects: normalizedRects,
        composerPosition,
      });
    }, 10);
  }, [onCreateHighlightNote, onSelectToAsk]);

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

  const handleSelectToAskAction = (action: SelectToAskAction) => {
    if (!selectionPopover || !onSelectToAsk) return;
    const payload: SelectToAskPayload = {
      action,
      text: selectionPopover.text,
      page: selectionPopover.page,
    };
    clearPdfSelection();
    setSelectionPopover(null);
    onSelectToAsk(payload);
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
  const placeholderHeight = Math.max(
    280,
    Math.round(pageRenderWidth / Math.max(0.25, pageAspectRatio))
  );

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

                      {/* Google-Docs-Style Highlight Notes Overlay (only rendered on mounted pages) */}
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
                                                  highlightRectRefs.current.set(
                                                    note.id,
                                                    el
                                                  );
                                                } else {
                                                  highlightRectRefs.current.delete(
                                                    note.id
                                                  );
                                                }
                                              }
                                            : undefined
                                        }
                                        role="button"
                                        tabIndex={rectIdx === 0 ? 0 : -1}
                                        aria-label={copy.highlightRegionLabel(
                                          cluster.notes.length,
                                          pageNum
                                        )}
                                        data-note-cluster-id={cluster.id}
                                        data-highlight-note-id={note.id}
                                        onMouseEnter={(e) =>
                                          handleClusterMouseEnter(
                                            cluster,
                                            e.currentTarget
                                          )
                                        }
                                        onMouseLeave={handleClusterMouseLeave}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleClusterClick(
                                            cluster,
                                            e.currentTarget
                                          );
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            handleClusterClick(
                                              cluster,
                                              e.currentTarget
                                            );
                                          }
                                        }}
                                        className={`syllokite-note-hl ${overlayColorClass} pointer-events-auto absolute cursor-pointer ${
                                          isClusterActive
                                            ? "syllokite-note-hl-active"
                                            : ""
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

                                  {/* Subtle count badge when multiple notes overlap on the same passage */}
                                  {cluster.notes.length > 1 && (
                                    <button
                                      type="button"
                                      data-note-cluster-id={cluster.id}
                                      aria-label={copy.highlightRegionLabel(
                                        cluster.notes.length,
                                        pageNum
                                      )}
                                      onMouseEnter={(e) =>
                                        handleClusterMouseEnter(
                                          cluster,
                                          e.currentTarget
                                        )
                                      }
                                      onMouseLeave={handleClusterMouseLeave}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleClusterClick(
                                          cluster,
                                          e.currentTarget
                                        );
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

                            {/* Live draft preview highlight while composing a new note */}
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

                      {/* Tier 3: Page-level spotlight pulse for visual/unmatched slides */}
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

          {/* Select-to-Ask + Add Note Floating Paper Toolbar */}
          {(onSelectToAsk || onCreateHighlightNote) && selectionPopover && (
            <div
              ref={popoverRef}
              role="toolbar"
              aria-label={copy.selectToAskLabel}
              onMouseDown={(e) => e.preventDefault()}
              style={{
                left: `${selectionPopover.x}px`,
                top: `${selectionPopover.y}px`,
              }}
              className={`no-print absolute z-40 flex max-w-[calc(100%-16px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-2xl border border-line-strong bg-surface/95 px-1.5 py-1 text-xs shadow-[3px_8px_22px_rgba(43,43,43,0.2)] backdrop-blur-xs sm:flex-nowrap sm:rounded-full ${
                selectionPopover.placement === "above" ? "-translate-y-full" : ""
              }`}
            >
              <span className="hidden rounded-full border border-hl-yellow-line bg-hl-yellow px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink sm:inline-block">
                {copy.pageShort(selectionPopover.page)}
              </span>
              {onSelectToAsk && (
                <>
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
                </>
              )}
              {onCreateHighlightNote && (
                <>
                  {onSelectToAsk && (
                    <span
                      aria-hidden="true"
                      className="hidden h-4 w-px bg-line sm:inline-block"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleOpenNoteComposer}
                    className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-medium text-ink transition hover:bg-hl-pink hover:text-hl-pink-ink"
                  >
                    <StickyNote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span>{copy.addNote}</span>
                  </button>
                </>
              )}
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
              {/* Pastel Sticky Header */}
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
                {/* Quoted selected passage */}
                <blockquote
                  className={`rounded-r-lg border-l-3 bg-paper-alt/80 px-2.5 py-1.5 text-xs italic leading-snug text-muted ${NOTE_COLOR_STYLES[composerColor].accentBorder}`}
                >
                  <span className="line-clamp-2">
                    &ldquo;{noteComposer.selectedText}&rdquo;
                  </span>
                </blockquote>

                {/* Note textarea */}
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

                {/* 4 Pastel Swatches */}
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

                {/* Actions */}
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
              {/* Popover Header */}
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

              {/* Notes List */}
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
                    ((Boolean(currentUserId) &&
                      note.author_id === currentUserId) ||
                      (note.source === "group" && Boolean(isGroupOwner)));
                  const isDeleting = deletingNoteId === note.id;
                  const isFocused = activeNotePopover.focusedNoteId === note.id;
                  const relTime = formatRelativeNoteTime(
                    note.created_at,
                    activeNotePopover.openedAt,
                    locale,
                    copy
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
                              <Loader2
                                aria-hidden="true"
                                className="h-3 w-3 animate-spin"
                              />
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
        </div>
      </div>
    </div>
  );
}
