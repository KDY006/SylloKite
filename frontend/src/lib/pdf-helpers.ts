import type { PDFDocumentProxy } from "pdfjs-dist";
import type { RefProxy } from "pdfjs-dist/types/src/display/api";
import type { PdfViewerCopy } from "@/lib/pdf-copy";
import type { Locale } from "@/lib/preferences";
import type {
  AiTocNode,
  NoteRect,
  NoteSwatchColor,
  SlideNote,
  SlideNoteColor,
} from "@/lib/types";

export const MAX_NOTE_RECTS = 32;

export const NOTE_COLOR_OPTIONS: readonly NoteSwatchColor[] = [
  "yellow",
  "mint",
  "blue",
  "pink",
] as const;

export const NOTE_COLOR_STYLES: Record<
  NoteSwatchColor,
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

export interface FloatingAnchorPosition {
  left: number;
  width: number;
  placement: "above" | "below";
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export interface NormalizedHighlightNote {
  note: SlideNote;
  rects: NoteRect[];
}

export interface NoteCluster {
  id: string;
  page: number;
  items: NormalizedHighlightNote[];
  notes: SlideNote[];
  primaryColor: NoteSwatchColor;
  badgeAnchor: { x: number; y: number };
}

interface RawOutlineNode {
  title?: string;
  dest?: string | unknown[] | null;
  items?: RawOutlineNode[];
}

export function normalizeNoteColor(color: SlideNoteColor): NoteSwatchColor {
  return color === "sky" ? "blue" : color;
}

export function getNoteColorLabel(color: NoteSwatchColor, copy: PdfViewerCopy): string {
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

export function sanitizeNoteRect(rect: NoteRect): NoteRect | null {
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

function normalizeClientRectToPage(rect: DOMRect, pageRect: DOMRect): NoteRect | null {
  if (rect.width < 1 || rect.height < 1) return null;
  const left = Math.max(pageRect.left, rect.left);
  const top = Math.max(pageRect.top, rect.top);
  const right = Math.min(pageRect.right, rect.right);
  const bottom = Math.min(pageRect.bottom, rect.bottom);
  if (right - left < 1 || bottom - top < 1) return null;

  const x = round4(clamp01((left - pageRect.left) / pageRect.width));
  const y = round4(clamp01((top - pageRect.top) / pageRect.height));
  const width = round4(Math.min(1 - x, clamp01((right - left) / pageRect.width)));
  const height = round4(Math.min(1 - y, clamp01((bottom - top) / pageRect.height)));
  if (width <= 0.001 || height <= 0.001) return null;
  return { x, y, width, height };
}

export function extractNormalizedSelectionRects(
  range: Range,
  pageEl: HTMLElement,
): NoteRect[] {
  const pageRect = pageEl.getBoundingClientRect();
  if (pageRect.width <= 0 || pageRect.height <= 0) return [];

  const rawRects: NoteRect[] = [];
  for (const r of Array.from(range.getClientRects())) {
    const normalized = normalizeClientRectToPage(r, pageRect);
    if (normalized) rawRects.push(normalized);
  }

  if (rawRects.length === 0) {
    const fallback = normalizeClientRectToPage(range.getBoundingClientRect(), pageRect);
    return fallback ? [fallback] : [];
  }

  rawRects.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));

  const lines: NoteRect[][] = [];
  for (const rect of rawRects) {
    let matchedLine: NoteRect[] | null = null;
    for (const line of lines) {
      const ref = line[0];
      const overlapY =
        Math.min(ref.y + ref.height, rect.y + rect.height) - Math.max(ref.y, rect.y);
      const minH = Math.min(ref.height, rect.height);
      const maxH = Math.max(ref.height, rect.height);
      if (overlapY >= minH * 0.55 && maxH <= minH * 1.65) {
        matchedLine = line;
        break;
      }
    }
    if (matchedLine) matchedLine.push(rect);
    else lines.push([rect]);
  }

  const merged: NoteRect[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let current = line[0];
    for (let i = 1; i < line.length; i += 1) {
      const next = line[i];
      if (next.x <= current.x + current.width + 0.015) {
        const x = Math.min(current.x, next.x);
        const y = Math.min(current.y, next.y);
        const right = Math.max(current.x + current.width, next.x + next.width);
        const bottom = Math.max(current.y + current.height, next.y + next.height);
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

function noteRectsOverlap(a: NoteRect, b: NoteRect, padding = 0.004): boolean {
  return !(
    a.x + a.width + padding < b.x ||
    b.x + b.width + padding < a.x ||
    a.y + a.height + padding < b.y ||
    b.y + b.height + padding < a.y
  );
}

function notesOverlap(a: NoteRect[], b: NoteRect[]): boolean {
  for (const ra of a) {
    for (const rb of b) {
      if (noteRectsOverlap(ra, rb)) return true;
    }
  }
  return false;
}

export function buildClustersByPage(
  notes: SlideNote[] | undefined,
): Map<number, NoteCluster[]> {
  const result = new Map<number, NoteCluster[]>();
  if (!notes || notes.length === 0) return result;

  const byPage = new Map<number, NormalizedHighlightNote[]>();
  for (const note of notes) {
    if (!Array.isArray(note.rects_json) || note.rects_json.length === 0) continue;
    const cleanRects = note.rects_json
      .map(sanitizeNoteRect)
      .filter((r): r is NoteRect => r !== null)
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
            a.note.id.localeCompare(b.note.id),
        );

      const clusterNotes = items.map((item) => item.note);
      const latestNote = clusterNotes[clusterNotes.length - 1];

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

export function computeFloatingPosition(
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
  estimatedHeight: number,
): FloatingAnchorPosition {
  const margin = 8;
  const gap = 10;
  const availableW = Math.max(220, stageRect.width - margin * 2);
  const width = Math.min(preferredWidth, availableW);

  const rawLeft = anchorRect.left + anchorRect.width / 2 - stageRect.left - width / 2;
  const left = Math.max(
    margin,
    Math.min(Math.max(margin, stageRect.width - width - margin), rawLeft),
  );

  const anchorTopRel = anchorRect.top - stageRect.top;
  const anchorBottomRel = anchorRect.bottom - stageRect.top;
  const spaceBelow = stageRect.height - anchorBottomRel - gap - margin;
  const spaceAbove = anchorTopRel - gap - margin;
  const minComfortHeight = Math.min(
    estimatedHeight,
    Math.max(150, stageRect.height - margin * 2),
  );

  if (
    spaceBelow >= minComfortHeight ||
    (spaceBelow >= spaceAbove && spaceBelow >= 150)
  ) {
    const top = Math.max(
      margin,
      Math.min(
        Math.max(margin, stageRect.height - 150 - margin),
        anchorBottomRel + gap,
      ),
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
        stageRect.height - (anchorTopRel - gap),
      ),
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

export function formatRelativeNoteTime(
  iso: string,
  referenceNow: number,
  locale: Locale,
  copy: PdfViewerCopy,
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

export function clampPage(page: number, total: number): number {
  if (total <= 0) return Math.max(1, page);
  return Math.max(1, Math.min(total, page));
}

async function resolveDestinationPage(
  pdfDoc: PDFDocumentProxy,
  dest: string | unknown[] | null | undefined,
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
  depth = 0,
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
        : { title, page: effectivePage },
    );
  }

  return result;
}

export async function extractNativeOutline(pdfDoc: PDFDocumentProxy): Promise<AiTocNode[]> {
  try {
    const outline = await pdfDoc.getOutline();
    if (!Array.isArray(outline) || outline.length === 0) return [];
    return await resolveOutlineTree(pdfDoc, outline as RawOutlineNode[], 0);
  } catch {
    return [];
  }
}

export function getClosestPageElement(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as HTMLElement)
      : node.parentElement;
  return el ? el.closest<HTMLElement>("[data-page-number]") : null;
}
