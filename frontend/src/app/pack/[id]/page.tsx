import type { Metadata } from "next";
import { cookies } from "next/headers";
import { cache } from "react";
import { PackClient } from "./PackClient";
import { messages } from "@/lib/messages";
import { LOCALE_COOKIE, resolveLocale, type Locale } from "@/lib/preferences";
import type { StudyPack } from "@/lib/types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

const loadPackServer = cache(async (id: string, locale: Locale): Promise<StudyPack | null> => {
  try {
    const res = await fetch(`${API_BASE}/api/study-packs/${encodeURIComponent(id)}`, {
      cache: "no-store",
      headers: { "Accept-Language": locale },
    });
    if (!res.ok) return null;
    return (await res.json()) as StudyPack;
  } catch {
    return null;
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const t = messages[locale];
  const pack = await loadPackServer(id, locale);
  const title = pack ? `${pack.title} — SylloKite` : `${t.packNotFound} — SylloKite`;
  const description = pack
    ? t.shareDescription(t.pageRange(pack.start_page, pack.end_page), pack.flashcards.length, pack.quizzes.length)
    : t.packNotFoundInfo;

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
      locale: locale === "vi" ? "vi_VN" : "en_US",
    },
  };
}

export default async function SharedPackPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  const pack = await loadPackServer(id, locale);
  return <PackClient pack={pack} />;
}
