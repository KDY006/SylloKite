"use client";

import { StudyMarkdown } from "@/components/StudyMarkdown";
import type { FolderStudySource } from "@/lib/types";

export function MarkdownSummary({
  content,
  onSelectPage,
  sources,
  onSelectDocPage,
}: {
  content: string;
  onSelectPage?: (page: number) => void;
  sources?: FolderStudySource[];
  onSelectDocPage?: (docIndex: number, page: number) => void;
}) {
  return (
    <StudyMarkdown
      content={content}
      variant="notebook"
      renderDocPageCitation={
        onSelectDocPage
          ? (docIndex, pageNum, rawToken, key) => {
              const source = sources?.find((s) => s.index === docIndex);
              const title = source
                ? `${source.document_title} · ${rawToken}`
                : rawToken;
              return (
                <button
                  key={key}
                  type="button"
                  title={title}
                  onClick={() => onSelectDocPage(docIndex, pageNum)}
                  className="mx-0.5 inline-flex items-center rounded-md border border-hl-sky-line bg-hl-sky px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-sky-ink transition hover:brightness-95"
                >
                  {rawToken}
                </button>
              );
            }
          : undefined
      }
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
