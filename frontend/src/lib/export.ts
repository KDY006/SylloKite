import type { Flashcard } from "./types";

function escapeCsvCell(value: string): string {
  const needsQuote = /[",\r\n]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuote ? `"${escaped}"` : escaped;
}

export function exportFlashcardsCsv(
  title: string,
  flashcards: Flashcard[],
  pageLabel: (page: number) => string
): void {
  const header = "Front,Back";
  const rows = flashcards.map((fc) => {
    const front = escapeCsvCell(fc.q);
    const back = escapeCsvCell(`${fc.a} [${pageLabel(fc.page)}]`);
    return `${front},${back}`;
  });
  const csv = "\uFEFF" + [header, ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${slugify(title)}-flashcards.csv`);
}

export function exportSummaryMarkdown(title: string, summaryMd: string): void {
  const content = `# ${title}\n\n${summaryMd || ""}\n`;
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8;" });
  triggerDownload(blob, `${slugify(title)}-summary.md`);
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/đ/g, "d")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "syllokite"
  );
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
