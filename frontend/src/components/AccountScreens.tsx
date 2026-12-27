"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Layers, MessageSquare } from "lucide-react";
import { NavigationHint } from "./AccountNav";
import { AppShell } from "./AppShell";
import { StudyProgressCharts } from "./StudyProgressCharts";
import { SubjectLibrary } from "./SubjectLibrary";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { fetchHistory } from "@/lib/api";
import type { StudyHistory } from "@/lib/types";

const panel = "paper-card p-5";

export function LibraryScreen() {
  const { locale } = usePreferences();
  const copy = accountCopy[locale];

  return (
    <AppShell mobileTitle={copy.library}>
      <SubjectLibrary />
    </AppShell>
  );
}

export function HistoryScreen() {
  const { locale, t } = usePreferences();
  const copy = accountCopy[locale];
  const [history, setHistory] = useState<StudyHistory | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchHistory()
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const date = (time: string) => new Date(time).toLocaleString(locale);

  return (
    <AppShell mobileTitle={copy.history}>
      <main className="mx-auto max-w-5xl px-4 py-7 sm:px-8 sm:py-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">
            {copy.history}
          </h1>
        </div>

        {failed && (
          <p
            role="alert"
            className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            {copy.loadFailed}
          </p>
        )}

        {!history && !failed && (
          <div className="space-y-5" role="status" aria-label={copy.loading}>
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="h-56 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse lg:col-span-7" />
              <div className="h-56 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse lg:col-span-5" />
            </div>
            <div className="h-40 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
              <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
            </div>
          </div>
        )}

        {history && (
          <>
            <StudyProgressCharts history={history} />

            <div className="grid gap-5 sm:grid-cols-2">
              <section className={panel}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-sky text-hl-sky-ink">
                      <MessageSquare aria-hidden="true" className="h-4 w-4" />
                    </span>
                    {copy.chats}
                  </h2>
                  <span className="font-mono text-xs font-medium tabular-nums text-subtle">
                    {history.chat_sessions.length}
                  </span>
                </div>
                {!history.chat_sessions.length && (
                  <p className="mt-3 text-sm text-muted">{copy.emptyHistory}</p>
                )}
                <ul className="mt-3 divide-y divide-dashed divide-line">
                  {history.chat_sessions.map((session) => (
                    <li key={session.id} className="py-2.5 text-sm">
                      <Link
                        className="font-medium text-accent hover:underline"
                        href={`/workspace/${session.document_id}`}
                      >
                        {session.title}
                        <NavigationHint label={copy.loading} />
                      </Link>
                      <p className="mt-0.5 tabular-nums text-xs text-subtle">
                        {date(session.updated_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={panel}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-mint text-hl-mint-ink">
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                    </span>
                    {copy.scores}
                  </h2>
                  <span className="font-mono text-xs font-medium tabular-nums text-subtle">
                    {history.quiz_attempts.length}
                  </span>
                </div>
                {!history.quiz_attempts.length && (
                  <p className="mt-3 text-sm text-muted">{copy.emptyHistory}</p>
                )}
                <ul className="mt-3 divide-y divide-dashed divide-line">
                  {history.quiz_attempts.map((attempt) => (
                    <li
                      key={attempt.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">
                          {attempt.study_packs?.title || t.studyPack}
                        </p>
                        <p className="mt-0.5 tabular-nums text-xs text-subtle">
                          {date(attempt.completed_at)}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-hl-mint-line bg-hl-mint px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-mint-ink">
                        {attempt.score}/{attempt.total_questions}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={panel}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-yellow text-hl-yellow-ink">
                      <Layers aria-hidden="true" className="h-4 w-4" />
                    </span>
                    {copy.flashcards}
                  </h2>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
                  <span className="rounded-lg border border-hl-mint-line bg-hl-mint px-2.5 py-1 tabular-nums text-hl-mint-ink">
                    {t.mastered}: {history.flashcard_summary.mastered}
                  </span>
                  <span className="rounded-lg border border-hl-yellow-line bg-hl-yellow px-2.5 py-1 tabular-nums text-hl-yellow-ink">
                    {t.review}: {history.flashcard_summary.review}
                  </span>
                </div>
                <ul className="mt-3 divide-y divide-dashed divide-line">
                  {history.flashcards_to_review.map((card) => (
                    <li key={`${card.pack_id}:${card.card_index}`} className="py-2.5 text-sm">
                      <Link
                        className="font-medium text-accent hover:underline"
                        href={
                          card.owned
                            ? `/workspace/${card.document_id}?pack=${card.pack_id}&card=${card.card_index}`
                            : `/pack/${card.pack_id}`
                        }
                      >
                        {card.question}
                        <NavigationHint label={copy.loading} />
                      </Link>
                      <p className="mt-0.5 text-xs text-subtle">{card.pack_title}</p>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={panel}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-xl tracking-wide text-ink">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-hl-pink text-hl-pink-ink">
                      <FileText aria-hidden="true" className="h-4 w-4" />
                    </span>
                    {copy.packs}
                  </h2>
                  <span className="font-mono text-xs font-medium tabular-nums text-subtle">
                    {history.study_packs.length}
                  </span>
                </div>
                {!history.study_packs.length && (
                  <p className="mt-3 text-sm text-muted">{copy.emptyHistory}</p>
                )}
                <ul className="mt-3 divide-y divide-dashed divide-line">
                  {history.study_packs.map((pack) => (
                    <li
                      key={pack.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <Link
                        className="min-w-0 truncate font-medium text-accent hover:underline"
                        href={`/workspace/${pack.document_id}?pack=${pack.id}`}
                      >
                        {pack.title}
                        <NavigationHint label={copy.loading} />
                      </Link>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                          pack.is_public
                            ? "border border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                            : "bg-inset text-muted"
                        }`}
                      >
                        {pack.is_public ? copy.public : copy.private}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}
      </main>
    </AppShell>
  );
}
