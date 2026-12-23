"use client";

import type { ReactNode } from "react";

function renderCodeAndText(text: string): ReactNode[] {
  return text.split(/(`[^`]+`)/g).map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-warning-hover px-1.5 py-0.5 font-mono text-xs font-semibold text-warning"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderInline(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*)/g);
  return tokens.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {renderCodeAndText(part.slice(2, -2))}
        </strong>
      );
    }
    return <span key={idx}>{renderCodeAndText(part)}</span>;
  });
}

export function MarkdownSummary({ content }: { content: string }) {
  const lines = (content || "").split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: number) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={`list-${keyBase}`} className="mt-2.5 max-w-[58ch] space-y-2 pl-4 text-sm leading-relaxed text-ink list-disc marker:text-subtle">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    if (line.startsWith("### ")) {
      flushList(idx);
      blocks.push(
        <h4 key={`h4-${idx}`} className="mt-4 max-w-[58ch] text-sm font-semibold text-ink">
          {renderInline(line.slice(4))}
        </h4>
      );
      return;
    }
    if (line.startsWith("## ")) {
      flushList(idx);
      blocks.push(
        <h3 key={`h3-${idx}`} className="mt-3 max-w-[58ch] text-base font-semibold text-ink first:mt-0">
          {renderInline(line.slice(3))}
        </h3>
      );
      return;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      listItems.push(line.slice(2));
      return;
    }
    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} className="mt-2 max-w-[58ch] text-sm leading-relaxed text-ink first:mt-0">
        {renderInline(line)}
      </p>
    );
  });

  flushList(lines.length);

  return <div>{blocks}</div>;
}
