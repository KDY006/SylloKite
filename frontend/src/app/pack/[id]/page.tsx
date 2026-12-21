import type { Metadata } from "next";
import Link from "next/link";
import { PackClient } from "./PackClient";
import type { StudyPack } from "@/lib/types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

async function loadPackServer(id: string): Promise<StudyPack | null> {
  try {
    const res = await fetch(`${API_BASE}/api/study-packs/${id}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as StudyPack;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const pack = await loadPackServer(id);
  const title = pack ? `${pack.title} — SylloKite Study Pack` : "SylloKite Study Pack";
  const description = pack
    ? `Pages ${pack.start_page}–${pack.end_page} · ${pack.flashcards.length} flashcards & ${pack.quizzes.length} quiz questions with cited PDF highlights.`
    : "Shared AI study pack on SylloKite.";

  return {
    title,
    description,
    robots: {
      index: false,
      follow: false,
    },
    openGraph: {
      title,
      description,
      type: "article",
    },
  };
}

export default async function SharedPackPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const pack = await loadPackServer(id);

  if (!pack) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <h1 className="text-lg font-bold text-slate-900">Study Pack Not Found</h1>
        <p className="mt-1 text-sm text-slate-600">
          This study pack may have been deleted or the backend API is currently offline.
        </p>
        <Link
          href="/"
          className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
        >
          Go to SylloKite Home
        </Link>
      </div>
    );
  }

  return <PackClient pack={pack} />;
}
