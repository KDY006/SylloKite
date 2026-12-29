"use client";

import type { ReactNode } from "react";

// Fresh RegExp instantiated per call so recursive bold/italic parsing never shares `lastIndex`.
const SUMMARY_INLINE_SOURCE =
  "(`[^`\\n]+`|\\*\\*[^*\\n]+\\*\\*|\\*[^*\\n]+\\*|\\[(?:p|tr)\\.\\s*(\\d{1,3})\\])";
const MAX_INLINE_DEPTH = 4;

function renderInline(
  text: string,
  onSelectPage?: (page: number) => void,
  keyPrefix = "in",
  depth = 0,
): ReactNode[] {
  if (!text || depth > MAX_INLINE_DEPTH) {
    return text ? [text] : [];
  }

  const tokenRe = new RegExp(SUMMARY_INLINE_SOURCE, "gi");
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let tokenIdx = 0;

  let match = tokenRe.exec(text);
  while (match !== null) {
    if (match[0].length === 0) {
      tokenRe.lastIndex += 1;
      match = tokenRe.exec(text);
      continue;
    }

    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }

    const token = match[0];
    const citedPageStr = match[2];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      const inner = token.slice(1, -1);
      const innerCite = inner.match(/^\[(?:p|tr)\.\s*(\d{1,3})\]$/i);
      if (innerCite && onSelectPage) {
        const pageNum = Number(innerCite[1]);
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onSelectPage(pageNum)}
            className="mx-0.5 inline-flex items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink transition hover:brightness-95"
          >
            {inner}
          </button>,
        );
      } else {
        nodes.push(
          <code
            key={key}
            className="rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-xs font-semibold text-ink"
          >
            {inner}
          </code>,
        );
      }
    } else if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-ink">
          {renderInline(token.slice(2, -2), onSelectPage, `${key}-b`, depth + 1)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      nodes.push(
        <em key={key} className="italic text-muted">
          {renderInline(token.slice(1, -1), onSelectPage, `${key}-i`, depth + 1)}
        </em>,
      );
    } else if (citedPageStr && onSelectPage) {
      const pageNum = Number(citedPageStr);
      nodes.push(
        <button
          key={key}
          type="button"
          onClick={() => onSelectPage(pageNum)}
          className="mx-0.5 inline-flex items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink transition hover:brightness-95"
        >
          {token}
        </button>,
      );
    } else {
      nodes.push(token);
    }

    lastIdx = match.index + token.length;
    match = tokenRe.exec(text);
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

export function MarkdownSummary({
  content,
  onSelectPage,
}: {
  content: string;
  onSelectPage?: (page: number) => void;
}) {
  const lines = (content || "").split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let ulItems: string[] = [];
  let olItems: string[] = [];

  const flushLists = (keyBase: number) => {
    if (ulItems.length > 0) {
      blocks.push(
        <ul
          key={`ul-${keyBase}`}
          className="mt-2.5 max-w-[72ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink marker:text-subtle"
        >
          {ulItems.map((item, idx) => (
            <li key={idx}>{renderInline(item, onSelectPage, `ul-${keyBase}-${idx}`)}</li>
          ))}
        </ul>,
      );
      ulItems = [];
    }
    if (olItems.length > 0) {
      blocks.push(
        <ol
          key={`ol-${keyBase}`}
          className="mt-2.5 max-w-[72ch] list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink marker:font-mono marker:text-xs marker:text-subtle"
        >
          {olItems.map((item, idx) => (
            <li key={idx}>{renderInline(item, onSelectPage, `ol-${keyBase}-${idx}`)}</li>
          ))}
        </ol>,
      );
      olItems = [];
    }
  };

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      flushLists(idx);
      return;
    }

    if (/^[-*_]{3,}$/.test(line)) {
      flushLists(idx);
      blocks.push(
        <hr key={`hr-${idx}`} className="my-4 border-t border-dashed border-line" />,
      );
      return;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushLists(idx);
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].replace(/\s+#+\s*$/, "");
      if (level === 1) {
        blocks.push(
          <h2
            key={`h1-${idx}`}
            className="mt-4 max-w-[72ch] font-display text-2xl font-semibold tracking-wide text-ink first:mt-0"
          >
            {renderInline(headingText, onSelectPage, `h1-${idx}`)}
          </h2>,
        );
      } else if (level === 2) {
        blocks.push(
          <h3
            key={`h2-${idx}`}
            className="mt-4 max-w-[72ch] font-display text-xl font-semibold tracking-wide text-ink first:mt-0"
          >
            {renderInline(headingText, onSelectPage, `h2-${idx}`)}
          </h3>,
        );
      } else if (level === 3) {
        blocks.push(
          <h4
            key={`h3-${idx}`}
            className="mt-3.5 max-w-[72ch] text-base font-semibold text-ink first:mt-0"
          >
            {renderInline(headingText, onSelectPage, `h3-${idx}`)}
          </h4>,
        );
      } else {
        blocks.push(
          <h5
            key={`h4-${idx}`}
            className="mt-3 max-w-[72ch] text-sm font-semibold text-ink first:mt-0"
          >
            {renderInline(headingText, onSelectPage, `h4-${idx}`)}
          </h5>,
        );
      }
      return;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (olItems.length > 0) flushLists(idx);
      ulItems.push(ulMatch[1]);
      return;
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (ulItems.length > 0) flushLists(idx);
      olItems.push(olMatch[1]);
      return;
    }

    flushLists(idx);
    blocks.push(
      <p
        key={`p-${idx}`}
        className="mt-2.5 max-w-[72ch] text-sm leading-relaxed text-ink first:mt-0"
      >
        {renderInline(line, onSelectPage, `p-${idx}`)}
      </p>,
    );
  });

  flushLists(lines.length);

  return <div>{blocks}</div>;
}
