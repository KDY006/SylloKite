"use client";

import { StudyMarkdown } from "@/components/StudyMarkdown";

export function MarkdownSummary({
  content,
  onSelectPage,
}: {
  content: string;
  onSelectPage?: (page: number) => void;
}) {
  return (
    <StudyMarkdown
      content={content}
      variant="notebook"
      renderPageCitation={
        onSelectPage
          ? (pageNum, rawToken, key) => (
              <button
                key={key}
                type="button"
                onClick={() => onSelectPage(pageNum)}
                className="mx-0.5 inline-flex items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink transition hover:brightness-95"
              >
                {rawToken}
              </button>
            )
          : undefined
      }
    />
  );
}
