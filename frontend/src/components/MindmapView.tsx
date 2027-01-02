"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Maximize2,
  Network,
  RefreshCw,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { getErrorText, type ErrorMessage } from "@/lib/api";
import type { MindmapNode } from "@/lib/types";

interface MindmapViewProps {
  mindmap: MindmapNode | null;
  loading: boolean;
  error: ErrorMessage | "";
  onGenerate: (force?: boolean) => void;
  onSelectPage: (page: number) => void;
  onSelectNodeSource?: (documentId: string | null, page: number) => void;
  emptyDescription?: string;
  generateLabel?: string;
  regenerateLabel?: string;
  hintText?: string;
  fallbackNotice?: string | null;
}

type BranchPalette = "yellow" | "sky" | "mint" | "pink";

const BRANCH_PALETTES: BranchPalette[] = ["sky", "mint", "pink", "yellow"];

const PALETTE_TOKENS: Record<
  BranchPalette,
  { fill: string; stroke: string; ink: string }
> = {
  yellow: {
    fill: "var(--sk-hl-yellow)",
    stroke: "var(--sk-hl-yellow-line)",
    ink: "var(--sk-hl-yellow-ink)",
  },
  sky: {
    fill: "var(--sk-hl-sky)",
    stroke: "var(--sk-hl-sky-line)",
    ink: "var(--sk-hl-sky-ink)",
  },
  mint: {
    fill: "var(--sk-hl-mint)",
    stroke: "var(--sk-hl-mint-line)",
    ink: "var(--sk-hl-mint-ink)",
  },
  pink: {
    fill: "var(--sk-hl-pink)",
    stroke: "var(--sk-hl-pink-line)",
    ink: "var(--sk-hl-pink-ink)",
  },
};

interface LayoutNode {
  id: string;
  label: string;
  lines: string[];
  page: number | null;
  documentId: string | null;
  documentTitle: string | null;
  depth: number;
  palette: BranchPalette;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayoutEdge {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  stroke: string;
}

interface MindmapLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface MeasuredTree {
  id: string;
  label: string;
  lines: string[];
  page: number | null;
  documentId: string | null;
  documentTitle: string | null;
  depth: number;
  palette: BranchPalette;
  width: number;
  height: number;
  subtreeHeight: number;
  children: MeasuredTree[];
}

const GAP_X = 52;
const GAP_Y = 16;
const MAX_DEPTH = 5;
const MIN_SCALE = 0.35;
const MAX_SCALE = 2.2;

function wrapLabel(raw: string, maxChars: number, maxLines: number): string[] {
  const clean = (raw || "").replace(/\s+/g, " ").trim();
  if (!clean) return ["…"];

  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (word.length > maxChars) {
      if (current) {
        lines.push(current);
        current = "";
      }
      let remaining = word;
      while (remaining.length > maxChars && lines.length < maxLines) {
        lines.push(`${remaining.slice(0, maxChars - 1)}…`);
        remaining = remaining.slice(maxChars - 1);
      }
      if (remaining && lines.length < maxLines) {
        current = remaining;
      }
      if (lines.length >= maxLines) break;
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(i).join(" ");
        if (rest.length > maxChars) {
          lines.push(`${rest.slice(0, maxChars - 1).trimEnd()}…`);
        } else {
          lines.push(rest);
        }
        current = "";
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  return lines.slice(0, maxLines);
}

function shortenDocTitle(title: string, maxLen = 15): string {
  const clean = title.replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function normalizePage(page: unknown): number | null {
  if (typeof page === "number" && Number.isFinite(page) && page >= 1) {
    return Math.floor(page);
  }
  return null;
}

function buildMindmapLayout(root: MindmapNode): MindmapLayout {
  let seq = 0;
  const maxWidthByDepth = new Map<number, number>();

  const measure = (
    node: MindmapNode,
    depth: number,
    palette: BranchPalette,
  ): MeasuredTree => {
    const id = `n-${seq++}`;
    const maxChars = depth === 0 ? 22 : depth === 1 ? 24 : 26;
    const maxLines = depth === 0 ? 3 : 2;
    const lines = wrapLabel(node.label, maxChars, maxLines);
    const page = normalizePage(node.page);
    const documentId =
      typeof node.document_id === "string" && node.document_id.trim()
        ? node.document_id.trim()
        : null;
    const documentTitle =
      typeof node.document_title === "string" && node.document_title.trim()
        ? node.document_title.trim()
        : null;

    const longest = lines.reduce((acc, line) => Math.max(acc, line.length), 0);
    const charWidth = depth === 0 ? 7.6 : depth === 1 ? 7.0 : 6.5;
    const padX = depth === 0 ? 28 : 22;
    const badgeMinWidth =
      page !== null
        ? documentTitle
          ? Math.ceil((shortenDocTitle(documentTitle).length + 10) * 6.0 + 36)
          : 78
        : 0;
    const pageWidthBoost = page !== null && !documentTitle ? 36 : 0;
    const textWidth = Math.ceil(
      longest * charWidth + padX + (lines.length === 1 ? pageWidthBoost : 0),
    );
    const width = Math.max(
      depth === 0 ? 148 : 118,
      badgeMinWidth,
      Math.min(272, textWidth),
    );
    const lineHeight = depth === 0 ? 18 : 16;
    const padY = depth === 0 ? 14 : 10;
    const pageRowHeight = page !== null ? 22 : 0;
    const height = padY * 2 + lines.length * lineHeight + pageRowHeight;

    maxWidthByDepth.set(depth, Math.max(maxWidthByDepth.get(depth) ?? 0, width));

    const rawChildren = Array.isArray(node.children) ? node.children : [];
    const children: MeasuredTree[] =
      depth < MAX_DEPTH
        ? rawChildren.map((child, index) => {
            const childPalette =
              depth === 0
                ? BRANCH_PALETTES[index % BRANCH_PALETTES.length]
                : palette;
            return measure(child, depth + 1, childPalette);
          })
        : [];

    const childrenTotalHeight =
      children.length > 0
        ? children.reduce((sum, c) => sum + c.subtreeHeight, 0) +
          GAP_Y * (children.length - 1)
        : 0;

    return {
      id,
      label: node.label,
      lines,
      page,
      documentId,
      documentTitle,
      depth,
      palette,
      width,
      height,
      subtreeHeight: Math.max(height, childrenTotalHeight),
      children,
    };
  };

  const tree = measure(root, 0, "yellow");

  const depthX = new Map<number, number>();
  let runningX = 0;
  for (let d = 0; d <= MAX_DEPTH; d++) {
    const colW = maxWidthByDepth.get(d);
    if (!colW) break;
    depthX.set(d, runningX);
    runningX += colW + GAP_X;
  }

  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];

  const place = (item: MeasuredTree, topY: number): LayoutNode => {
    const leftX = depthX.get(item.depth) ?? 0;
    const centerY = topY + item.subtreeHeight / 2;

    const placed: LayoutNode = {
      id: item.id,
      label: item.label,
      lines: item.lines,
      page: item.page,
      documentId: item.documentId,
      documentTitle: item.documentTitle,
      depth: item.depth,
      palette: item.palette,
      x: leftX,
      y: centerY - item.height / 2,
      width: item.width,
      height: item.height,
    };
    nodes.push(placed);

    if (item.children.length > 0) {
      const childrenTotal =
        item.children.reduce((sum, c) => sum + c.subtreeHeight, 0) +
        GAP_Y * (item.children.length - 1);
      let cursorY = centerY - childrenTotal / 2;

      for (const child of item.children) {
        const childPlaced = place(child, cursorY);
        const edgeStroke =
          child.depth === 1
            ? PALETTE_TOKENS[child.palette].stroke
            : "var(--sk-line-strong)";
        edges.push({
          id: `${placed.id}->${childPlaced.id}`,
          fromX: placed.x + placed.width,
          fromY: placed.y + placed.height / 2,
          toX: childPlaced.x,
          toY: childPlaced.y + childPlaced.height / 2,
          stroke: edgeStroke,
        });
        cursorY += child.subtreeHeight + GAP_Y;
      }
    }

    return placed;
  };

  place(tree, 0);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }

  return {
    nodes,
    edges,
    minX: Number.isFinite(minX) ? minX : 0,
    minY: Number.isFinite(minY) ? minY : 0,
    maxX: Number.isFinite(maxX) ? maxX : 200,
    maxY: Number.isFinite(maxY) ? maxY : 120,
  };
}

function computeFitTransform(
  layout: MindmapLayout | null,
  viewport: { width: number; height: number },
): { x: number; y: number; scale: number } {
  if (!layout || viewport.width <= 0 || viewport.height <= 0) {
    return { x: 24, y: 24, scale: 1 };
  }
  const pad = 28;
  const contentW = Math.max(1, layout.maxX - layout.minX);
  const contentH = Math.max(1, layout.maxY - layout.minY);
  const availW = Math.max(80, viewport.width - pad * 2);
  const availH = Math.max(80, viewport.height - pad * 2);

  const scale = Math.max(
    MIN_SCALE,
    Math.min(1.05, Math.min(availW / contentW, availH / contentH)),
  );

  const x = (viewport.width - contentW * scale) / 2 - layout.minX * scale;
  const y = (viewport.height - contentH * scale) / 2 - layout.minY * scale;

  return { x, y, scale };
}

export function MindmapView({
  mindmap,
  loading,
  error,
  onGenerate,
  onSelectPage,
  onSelectNodeSource,
  emptyDescription,
  generateLabel,
  regenerateLabel,
  hintText,
  fallbackNotice,
}: MindmapViewProps) {
  const { t } = usePreferences();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState({ width: 400, height: 360 });
  const [manualTransform, setManualTransform] = useState<{
    forNode: MindmapNode;
    x: number;
    y: number;
    scale: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  const layout = useMemo(
    () => (mindmap ? buildMindmapLayout(mindmap) : null),
    [mindmap],
  );

  const defaultTransform = useMemo(
    () => computeFitTransform(layout, viewport),
    [layout, viewport],
  );

  const transform =
    mindmap && manualTransform && manualTransform.forNode === mindmap
      ? {
          x: manualTransform.x,
          y: manualTransform.y,
          scale: manualTransform.scale,
        }
      : defaultTransform;

  const transformRef = useRef(transform);
  useEffect(() => {
    transformRef.current = transform;
  });

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewport({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mindmap]);

  const zoomAt = useCallback(
    (nextScaleRaw: number, anchorX: number, anchorY: number) => {
      if (!mindmap) return;
      const cur = transformRef.current;
      const nextScale = Math.max(
        MIN_SCALE,
        Math.min(MAX_SCALE, Number(nextScaleRaw.toFixed(3))),
      );
      const ratio = nextScale / cur.scale;
      const nextX = anchorX - (anchorX - cur.x) * ratio;
      const nextY = anchorY - (anchorY - cur.y) * ratio;
      setManualTransform({
        forNode: mindmap,
        x: nextX,
        y: nextY,
        scale: nextScale,
      });
    },
    [mindmap],
  );

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || !mindmap) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const anchorX = event.clientX - rect.left;
      const anchorY = event.clientY - rect.top;
      const factor = event.deltaY < 0 ? 1.12 : 0.89;
      zoomAt(transformRef.current.scale * factor, anchorX, anchorY);
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [mindmap, zoomAt]);

  const handleZoomButton = (delta: number) => {
    zoomAt(transform.scale + delta, viewport.width / 2, viewport.height / 2);
  };

  const handleResetView = () => {
    setManualTransform(null);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!mindmap || event.button !== 0) return;
    dragRef.current = {
      active: true,
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: transform.x,
      originY: transform.y,
      moved: false,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!mindmap || !dragRef.current.active) return;
    const dx = event.clientX - dragRef.current.startClientX;
    const dy = event.clientY - dragRef.current.startClientY;

    if (!dragRef.current.moved && Math.hypot(dx, dy) > 5) {
      dragRef.current.moved = true;
      setDragging(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // ignore if pointer capture unavailable
      }
    }

    if (dragRef.current.moved) {
      setManualTransform({
        forNode: mindmap,
        x: dragRef.current.originX + dx,
        y: dragRef.current.originY + dy,
        scale: transformRef.current.scale,
      });
    }
  };

  const handlePointerUpOrCancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const wasDragged = dragRef.current.moved;
    dragRef.current.active = false;
    setDragging(false);
    if (wasDragged) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // ignore
      }
      // Clear moved flag after click phase so node click handler sees wasDragged
      window.setTimeout(() => {
        dragRef.current.moved = false;
      }, 0);
    }
  };

  return (
    <div className="flex h-full flex-col bg-canvas/70">
      {/* Mindmap Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2 text-xs">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!mindmap}
            onClick={() => handleZoomButton(-0.18)}
            aria-label={t.zoomOut}
            title={t.zoomOut}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px] font-semibold tabular-nums text-muted">
            {Math.round(transform.scale * 100)}%
          </span>
          <button
            type="button"
            disabled={!mindmap}
            onClick={() => handleZoomButton(0.18)}
            aria-label={t.zoomIn}
            title={t.zoomIn}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!mindmap}
            onClick={handleResetView}
            aria-label={t.mindmapResetView}
            title={t.mindmapFitView}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11px] font-medium text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">{t.mindmapFitView}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => onGenerate(Boolean(mindmap))}
          className="inline-flex min-h-7 items-center gap-1.5 rounded-lg border border-hl-pink-line bg-hl-pink px-2.5 py-1 text-xs font-semibold text-hl-pink-ink transition hover:brightness-95 disabled:opacity-50"
        >
          {mindmap ? (
            <RefreshCw
              aria-hidden="true"
              className={`h-3 w-3 ${loading ? "animate-spin" : ""}`}
            />
          ) : (
            <Sparkles aria-hidden="true" className="h-3 w-3" />
          )}
          {mindmap
            ? (regenerateLabel ?? t.mindmapRegenerate)
            : (generateLabel ?? t.mindmapGenerate)}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger"
        >
          <span>{getErrorText(error, t)}</span>
          <button
            type="button"
            onClick={() => onGenerate(Boolean(mindmap))}
            className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
          >
            <RotateCcw aria-hidden="true" className="h-3 w-3" />
            {t.retry}
          </button>
        </div>
      )}

      {/* Mindmap Viewport */}
      {fallbackNotice && mindmap && (
        <div className="mx-3 mt-2 rounded-xl border border-warning-line bg-warning-soft px-3 py-1.5 text-[11px] font-medium text-warning">
          {fallbackNotice}
        </div>
      )}

      {!mindmap ? (
        <div className="flex flex-1 items-center justify-center p-5">
          {loading ? (
            <div
              role="status"
              className="paper-card flex flex-col items-center gap-2.5 px-6 py-7 text-center"
            >
              <Network className="h-7 w-7 animate-pulse text-accent" />
              <p className="text-xs font-medium text-muted">{t.mindmapLoading}</p>
            </div>
          ) : (
            <div className="sticky-note max-w-xs p-5 text-center">
              <WashiTape variant="pink" className="-top-2.5 left-1/2 -translate-x-1/2" />
              <Network aria-hidden="true" className="mx-auto h-7 w-7 text-hl-pink-ink" />
              <p className="mt-2 font-display text-xl tracking-wide text-ink">
                {t.aiTabMindmap}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {emptyDescription ?? t.mindmapEmpty}
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => onGenerate(false)}
                className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
              >
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                {generateLabel ?? t.mindmapGenerate}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          {loading && (
            <div
              role="status"
              className="pointer-events-none absolute inset-x-3 top-3 z-10 rounded-xl border border-hl-pink-line bg-surface/95 px-3 py-2 text-center text-xs font-medium text-ink shadow-xs"
            >
              <span className="animate-pulse">{t.mindmapLoading}</span>
            </div>
          )}

          <div
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            className={`relative flex-1 touch-none select-none overflow-hidden ${
              dragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            <svg
              role="img"
              aria-label={mindmap.label}
              className="h-full w-full"
            >
              <defs>
                <filter
                  id="sk-mindmap-shadow"
                  x="-10%"
                  y="-12%"
                  width="124%"
                  height="132%"
                >
                  <feDropShadow
                    dx="0"
                    dy="2"
                    stdDeviation="2.5"
                    floodOpacity="0.1"
                  />
                </filter>
              </defs>

              <g
                transform={`translate(${transform.x}, ${transform.y}) scale(${transform.scale})`}
              >
                {/* Curved Bezier Branches */}
                {layout?.edges.map((edge) => {
                  const midX = (edge.fromX + edge.toX) / 2;
                  const pathD = `M ${edge.fromX} ${edge.fromY} C ${midX} ${edge.fromY}, ${midX} ${edge.toY}, ${edge.toX} ${edge.toY}`;
                  return (
                    <g key={edge.id}>
                      <path
                        d={pathD}
                        fill="none"
                        stroke={edge.stroke}
                        strokeWidth={2}
                        strokeLinecap="round"
                        opacity={0.85}
                      />
                      <circle
                        cx={edge.toX}
                        cy={edge.toY}
                        r={2.5}
                        fill={edge.stroke}
                      />
                    </g>
                  );
                })}

                {/* Paper-Cut Nodes */}
                {layout?.nodes.map((node) => {
                  const tokens = PALETTE_TOKENS[node.palette];
                  const isRoot = node.depth === 0;
                  const isBranch = node.depth === 1;
                  const clickable = node.page !== null;
                  const fill = isRoot || isBranch ? tokens.fill : "var(--sk-surface)";
                  const stroke = tokens.stroke;
                  const textColor = isRoot || isBranch ? tokens.ink : "var(--sk-ink)";
                  const lineHeight = isRoot ? 18 : 16;
                  const padY = isRoot ? 14 : 10;

                  const handleActivate = () => {
                    if (dragRef.current.moved) return;
                    if (node.page !== null) {
                      if (onSelectNodeSource) {
                        onSelectNodeSource(node.documentId, node.page);
                      } else {
                        onSelectPage(node.page);
                      }
                    }
                  };

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      role={clickable ? "button" : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      aria-label={
                        clickable && node.page !== null
                          ? node.documentTitle
                            ? `${node.label} — ${node.documentTitle} (${t.mindmapJumpToPage(node.page)})`
                            : `${node.label} — ${t.mindmapJumpToPage(node.page)}`
                          : undefined
                      }
                      onClick={clickable ? handleActivate : undefined}
                      onKeyDown={
                        clickable
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleActivate();
                              }
                            }
                          : undefined
                      }
                      className={clickable ? "cursor-pointer group" : undefined}
                    >
                      <title>
                        {clickable && node.page !== null
                          ? node.documentTitle
                            ? `${node.label} — ${node.documentTitle} ${t.pageCitation(node.page)}`
                            : `${node.label} ${t.pageCitation(node.page)}`
                          : node.label}
                      </title>

                      <rect
                        width={node.width}
                        height={node.height}
                        rx={isRoot ? 14 : 11}
                        fill={fill}
                        stroke={stroke}
                        strokeWidth={isRoot ? 2 : 1.5}
                        filter="url(#sk-mindmap-shadow)"
                      />

                      {/* Left pastel accent bar on deeper leaf cards */}
                      {!isRoot && !isBranch && (
                        <rect
                          x={0}
                          y={0}
                          width={5}
                          height={node.height}
                          rx={2.5}
                          fill={tokens.stroke}
                        />
                      )}

                      {node.lines.map((line, lineIdx) => (
                        <text
                          key={lineIdx}
                          x={isRoot || isBranch ? 12 : 14}
                          y={padY + 11 + lineIdx * lineHeight}
                          fill={textColor}
                          fontSize={isRoot ? 13 : isBranch ? 12 : 11.5}
                          fontWeight={isRoot ? 700 : isBranch ? 600 : 500}
                          fontFamily="var(--font-sans)"
                        >
                          {line}
                        </text>
                      ))}

                      {node.page !== null && (() => {
                        const pageLabel = t.pageCitation(node.page).replace(/^\[|\]$/g, "");
                        const pillText = node.documentTitle
                          ? `${shortenDocTitle(node.documentTitle)} · ${pageLabel}`
                          : t.pageCitation(node.page);
                        const maxPillW = Math.max(46, node.width - (isRoot || isBranch ? 24 : 26));
                        const pillW = Math.min(
                          maxPillW,
                          Math.max(46, Math.ceil(pillText.length * 5.9 + 14)),
                        );
                        const isCrossDoc = Boolean(node.documentTitle);
                        return (
                          <g
                            transform={`translate(${isRoot || isBranch ? 12 : 14}, ${
                              node.height - 22
                            })`}
                          >
                            <rect
                              width={pillW}
                              height={16}
                              rx={8}
                              fill={isCrossDoc ? "var(--sk-hl-sky)" : "var(--sk-hl-yellow)"}
                              stroke={
                                isCrossDoc ? "var(--sk-hl-sky-line)" : "var(--sk-hl-yellow-line)"
                              }
                              strokeWidth={1}
                            />
                            <text
                              x={pillW / 2}
                              y={11.5}
                              textAnchor="middle"
                              fill={
                                isCrossDoc ? "var(--sk-hl-sky-ink)" : "var(--sk-hl-yellow-ink)"
                              }
                              fontSize={9}
                              fontWeight={700}
                              fontFamily="var(--font-mono)"
                            >
                              {pillText}
                            </text>
                          </g>
                        );
                      })()}
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>

          <div className="border-t border-line bg-surface/90 px-3 py-1.5 text-center text-[11px] text-subtle">
            {hintText ?? t.mindmapHint}
          </div>
        </div>
      )}
    </div>
  );
}
