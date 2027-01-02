"use client";

import { Fragment, type ReactNode } from "react";

// Pattern source for inline markdown: inline code, bold, italic, multi-doc [1 · tr. 3] / [1 · p. 3], IEEE [1], or page [p. 3] / [tr. 3].
// SAFETY INVARIANT: Always instantiate a fresh RegExp per renderInline call — NEVER share a stateful
// `/g` RegExp across recursive calls (resetting `lastIndex` mid-recursion causes an infinite loop).
const INLINE_TOKEN_SOURCE =
  "(`[^`\\n]+`|\\*\\*[^*\\n]+\\*\\*|\\*[^*\\n]+\\*|\\[(?:DOC_)?(\\d{1,2})\\s*[·\\-–|]\\s*(?:p|tr)\\.\\s*(\\d{1,3})\\]|\\[(\\d{1,2})\\]|\\[(?:p|tr)\\.\\s*(\\d{1,3})\\])";
const MAX_INLINE_DEPTH = 4;

export interface StudyMarkdownProps {
  content: string;
  variant?: "chat" | "notebook";
  renderIeeeCitation?: (index: number, rawToken: string, key: string) => ReactNode;
  renderPageCitation?: (page: number, rawToken: string, key: string) => ReactNode;
  renderDocPageCitation?: (
    docIndex: number,
    page: number,
    rawToken: string,
    key: string,
  ) => ReactNode;
}

function renderInline(
  text: string,
  options: Pick<
    StudyMarkdownProps,
    "variant" | "renderIeeeCitation" | "renderPageCitation" | "renderDocPageCitation"
  >,
  keyPrefix: string,
  depth = 0,
): ReactNode[] {
  if (!text || depth > MAX_INLINE_DEPTH) {
    return text ? [text] : [];
  }

  const tokenRe = new RegExp(INLINE_TOKEN_SOURCE, "gi");
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let matchIdx = 0;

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
    const docIdxStr = match[2];
    const docPageStr = match[3];
    const ieeeNumStr = match[4];
    const pageNumStr = match[5];
    const key = `${keyPrefix}-${matchIdx++}`;

    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      const inner = token.slice(1, -1);
      const innerDocPageCite = inner.match(
        /^\[(?:DOC_)?(\d{1,2})\s*[·\-–|]\s*(?:p|tr)\.\s*(\d{1,3})\]$/i,
      );
      const innerPageCite = inner.match(/^\[(?:p|tr)\.\s*(\d{1,3})\]$/i);
      if (innerDocPageCite && options.renderDocPageCitation) {
        const rendered = options.renderDocPageCitation(
          Number(innerDocPageCite[1]),
          Number(innerDocPageCite[2]),
          inner,
          key,
        );
        nodes.push(rendered ?? inner);
      } else if (innerPageCite && options.renderPageCitation) {
        const rendered = options.renderPageCitation(Number(innerPageCite[1]), inner, key);
        nodes.push(rendered ?? inner);
      } else {
        nodes.push(
          <code
            key={key}
            className={
              options.variant === "notebook"
                ? "rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-xs font-semibold text-ink"
                : "rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-[12px] text-ink"
            }
          >
            {inner}
          </code>,
        );
      }
    } else if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      nodes.push(
        <strong key={key} className="font-semibold text-ink">
          {renderInline(token.slice(2, -2), options, `${key}-b`, depth + 1)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      nodes.push(
        <em key={key} className="italic text-muted">
          {renderInline(token.slice(1, -1), options, `${key}-i`, depth + 1)}
        </em>,
      );
    } else if (docIdxStr && docPageStr && options.renderDocPageCitation) {
      const rendered = options.renderDocPageCitation(
        Number(docIdxStr),
        Number(docPageStr),
        token,
        key,
      );
      nodes.push(rendered ?? token);
    } else if (ieeeNumStr && options.renderIeeeCitation) {
      const rendered = options.renderIeeeCitation(Number(ieeeNumStr), token, key);
      nodes.push(rendered ?? token);
    } else if (pageNumStr && options.renderPageCitation) {
      const rendered = options.renderPageCitation(Number(pageNumStr), token, key);
      nodes.push(rendered ?? token);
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

export function StudyMarkdown({
  content,
  variant = "chat",
  renderIeeeCitation,
  renderPageCitation,
  renderDocPageCitation,
}: StudyMarkdownProps) {
  const inlineOpts = { variant, renderIeeeCitation, renderPageCitation, renderDocPageCitation };
  const isNotebook = variant === "notebook";
  const lines = (content || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const start = i;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`code-${start}`}
          className="overflow-x-auto rounded-xl border border-line bg-paper-alt px-3 py-2 font-mono text-xs leading-relaxed text-ink"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(
        <hr
          key={`hr-${i}`}
          className={isNotebook ? "my-4 border-t border-dashed border-line" : "my-2 border-t border-dashed border-line"}
        />,
      );
      i += 1;
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].replace(/\s+#+\s*$/, "");
      const children = renderInline(headingText, inlineOpts, `h-${i}`);
      if (isNotebook) {
        if (level === 1) {
          blocks.push(
            <h2
              key={`h1-${i}`}
              className="mt-4 max-w-[72ch] font-display text-2xl font-semibold tracking-wide text-ink first:mt-0"
            >
              {children}
            </h2>,
          );
        } else if (level === 2) {
          blocks.push(
            <h3
              key={`h2-${i}`}
              className="mt-4 max-w-[72ch] font-display text-xl font-semibold tracking-wide text-ink first:mt-0"
            >
              {children}
            </h3>,
          );
        } else if (level === 3) {
          blocks.push(
            <h4 key={`h3-${i}`} className="mt-3.5 max-w-[72ch] text-base font-semibold text-ink first:mt-0">
              {children}
            </h4>,
          );
        } else {
          blocks.push(
            <h5 key={`h4-${i}`} className="mt-3 max-w-[72ch] text-sm font-semibold text-ink first:mt-0">
              {children}
            </h5>,
          );
        }
      } else {
        blocks.push(
          <p key={`h-${i}`} className="font-semibold text-ink">
            {children}
          </p>,
        );
      }
      i += 1;
      continue;
    }

    // Unordered list (- / * / •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul
          key={`ul-${start}`}
          className={
            isNotebook
              ? "mt-2.5 max-w-[72ch] list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink marker:text-subtle"
              : "list-disc space-y-1 pl-4"
          }
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, inlineOpts, `ul-${start}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. / 1))
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol
          key={`ol-${start}`}
          className={
            isNotebook
              ? "mt-2.5 max-w-[72ch] list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink marker:font-mono marker:text-xs marker:text-subtle"
              : "list-decimal space-y-1 pl-4"
          }
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, inlineOpts, `ol-${start}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Regular paragraph
    if (isNotebook) {
      blocks.push(
        <p key={`p-${i}`} className="mt-2.5 max-w-[72ch] text-sm leading-relaxed text-ink first:mt-0">
          {renderInline(trimmed, inlineOpts, `p-${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    const paraLines: string[] = [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^[-*_]{3,}$/.test(lines[i].trim()) &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (i === start) {
      paraLines.push(trimmed);
      i += 1;
    }
    blocks.push(
      <p key={`p-${start}`}>
        {paraLines.map((line, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(line, inlineOpts, `p-${start}-${idx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className={isNotebook ? undefined : "space-y-2"}>{blocks}</div>;
}
