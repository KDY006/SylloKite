"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  CheckCircle2,
  FileText,
  Layers,
  LoaderCircle,
  MessageSquare,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { NavigationHint, useAccountProfile } from "./AccountNav";
import { AppShell } from "./AppShell";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";
import { deleteDocument, fetchHistory, fetchLibrary, uploadPdf } from "@/lib/api";
import type { LibraryDocument, StudyHistory } from "@/lib/types";

const panel = "rounded-2xl border border-line bg-surface p-5 shadow-2xs";

export function LibraryScreen() {
  const { locale, t } = usePreferences();
  const profile = useAccountProfile();
  const copy = accountCopy[locale];
  const router = useRouter();
  const [documents, setDocuments] = useState<LibraryDocument[] | null>(null);
  const [history, setHistory] = useState<StudyHistory | null>(null);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState<"upload" | "delete" | null>(null);
  const [openingDocument, startOpeningDocument] = useTransition();
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [error, setError] = useState<"deleteFailed" | "uploadFailed" | null>(null);
  const visibleError = error ?? (libraryFailed ? "loadFailed" : null);
  const uploading = action === "upload" || openingDocument;
  const busy = action !== null || openingDocument;

  useEffect(() => {
    let active = true;
    fetchLibrary()
      .then((rows) => {
        if (active) setDocuments(rows);
      })
      .catch(() => {
        if (active) setLibraryFailed(true);
      });
    fetchHistory()
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch(() => {
        // Keep library usable if study stats cannot be fetched.
      });
    return () => {
      active = false;
    };
  }, []);

  async function upload(file: File) {
    setAction("upload");
    setError(null);
    try {
      const result = await uploadPdf(file);
      startOpeningDocument(() => router.push(`/workspace/${result.document_id}`));
    } catch {
      setError("uploadFailed");
    } finally {
      setAction(null);
    }
  }

  async function remove(id: string) {
    setAction("delete");
    setError(null);
    try {
      await deleteDocument(id);
      setDocuments((rows) => rows?.filter((row) => row.id !== id) ?? []);
      setPendingDeleteId(null);
    } catch {
      setError("deleteFailed");
    } finally {
      setAction(null);
    }
  }

  const visible = documents?.filter((row) =>
    row.title.toLocaleLowerCase(locale).includes(search.toLocaleLowerCase(locale).trim())
  );
  const displayName = (profile?.display_name || "").trim();
  const pageTitle = displayName ? `${copy.library} · ${displayName}` : copy.myLibrary;

  const packCount = history
    ? String(history.study_packs.length)
    : documents
      ? String(documents.reduce((sum, doc) => sum + (doc.study_packs[0]?.count ?? 0), 0))
      : "—";

  const cardStats = history
    ? `${history.flashcard_summary.mastered} / ${history.flashcard_summary.review}`
    : "—";

  const validAttempts = (history?.quiz_attempts ?? []).filter((a) => a.total_questions > 0);
  const quizAvg =
    validAttempts.length > 0
      ? `${Math.round(
          (validAttempts.reduce((sum, a) => sum + a.score / a.total_questions, 0) /
            validAttempts.length) *
            100
        )}%`
      : "—";

  const stats = [
    { label: copy.statDocuments, value: documents ? String(documents.length) : "—" },
    { label: copy.statPacks, value: packCount },
    { label: copy.statCards, value: cardStats },
    { label: copy.statQuizAvg, value: quizAvg },
  ];

  return (
    <AppShell mobileTitle={copy.library}>
      <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {pageTitle}
          </h1>
          {documents && (
            <span className="tabular-nums text-xs font-medium text-subtle">
              {copy.documentsCount(documents.length)}
            </span>
          )}
        </div>

        {/* Real Study Stats Strip — single bordered surface, hairline dividers */}
        <section
          aria-label={copy.studyNav}
          className="mb-5 grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-surface shadow-2xs lg:grid-cols-4"
        >
          {stats.map((item, idx) => (
            <div
              key={item.label}
              className={`px-5 py-4 ${
                idx === 0
                  ? "border-b border-r border-line lg:border-b-0"
                  : idx === 1
                    ? "border-b border-line lg:border-b-0 lg:border-r"
                    : idx === 2
                      ? "border-r border-line"
                      : ""
              }`}
            >
              <p className="text-xs font-medium text-subtle">{item.label}</p>
              <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
                {item.value}
              </p>
            </div>
          ))}
        </section>

        <div className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle"
            />
            <input
              placeholder={copy.search}
              aria-label={copy.search}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-xl border border-line-strong bg-canvas py-2 pl-9 pr-8 text-sm text-ink transition focus:border-accent"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label={copy.clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-subtle hover:bg-inset hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover focus-within:ring-2 focus-within:ring-accent has-disabled:cursor-default has-disabled:opacity-75">
            {uploading ? (
              <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
            ) : (
              <Upload aria-hidden="true" className="size-3.5" />
            )}
            <span aria-live="polite">{openingDocument ? copy.openingWorkspace : uploading ? t.uploading : t.upload}</span>
            <input
              className="sr-only"
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
        </div>

        {visibleError && (
          <p role="alert" className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
            {visibleError === "uploadFailed" ? t.uploadFailed : copy[visibleError]}
          </p>
        )}

        {documents === null && !libraryFailed && (
          <div className="mt-4 space-y-2.5" role="status" aria-label={copy.loading}>
            <div className="h-14 rounded-xl bg-inset motion-safe:animate-pulse" />
            <div className="h-14 rounded-xl bg-inset motion-safe:animate-pulse" />
            <div className="h-14 rounded-xl bg-inset motion-safe:animate-pulse" />
          </div>
        )}

        {visible?.length === 0 && (
          <div className="mt-5 rounded-xl border border-dashed border-line bg-canvas p-6 text-center">
            <p className="text-sm font-medium text-muted">
              {search ? copy.emptyHistory : copy.emptyLibrary}
            </p>
            <p className="mt-1 text-xs text-subtle">{t.uploadLimits}</p>
          </div>
        )}

        <ul className="mt-4 divide-y divide-line">
          {visible?.map((doc) => {
            const confirming = pendingDeleteId === doc.id;
            return (
              <li
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    className="break-words text-sm font-semibold text-accent hover:underline"
                    href={`/workspace/${doc.id}`}
                  >
                    {doc.title}
                    <NavigationHint label={copy.loading} />
                  </Link>
                  <p className="mt-0.5 tabular-nums text-xs text-subtle">
                    {t.pages(doc.page_count)} · {new Date(doc.created_at).toLocaleDateString(locale)} ·{" "}
                    {t.studyPack} ({doc.study_packs[0]?.count ?? 0})
                  </p>
                </div>

                {doc.is_seed_protected ? (
                  <span className="rounded-full bg-inset px-2.5 py-1 text-xs font-medium text-muted">
                    {copy.protectedDocument}
                  </span>
                ) : confirming ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void remove(doc.id)}
                      aria-busy={action === "delete"}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger ring-1 ring-danger-line hover:opacity-90"
                    >
                      {action === "delete" && <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />}
                      {action === "delete" ? copy.deleting : copy.confirmDelete}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingDeleteId(null)}
                      className="min-h-8 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-muted hover:bg-inset"
                    >
                      {copy.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingDeleteId(doc.id)}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-transparent px-2.5 py-1 text-xs font-semibold text-danger transition hover:border-danger-line hover:bg-danger-soft"
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    {copy.deleteDocument}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      </main>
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
      <main className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {copy.history}
          </h1>
        </div>
        {failed && (
        <p role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger">
          {copy.loadFailed}
        </p>
      )}
      {!history && !failed && (
        <div className="grid gap-4 sm:grid-cols-2" role="status" aria-label={copy.loading}>
          <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
          <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
          <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
          <div className="h-44 rounded-2xl bg-surface ring-1 ring-line motion-safe:animate-pulse" />
        </div>
      )}
      {history && (
        <div className="grid gap-4 sm:grid-cols-2">
          <section className={panel}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <MessageSquare aria-hidden="true" className="h-4 w-4 text-accent" />
                {copy.chats}
              </h2>
              <span className="tabular-nums text-xs font-medium text-subtle">
                {history.chat_sessions.length}
              </span>
            </div>
            {!history.chat_sessions.length && (
              <p className="mt-3 text-sm text-muted">{copy.emptyHistory}</p>
            )}
            <ul className="mt-3 divide-y divide-line">
              {history.chat_sessions.map((session) => (
                <li key={session.id} className="py-2.5 text-sm">
                  <Link
                    className="font-medium text-accent hover:underline"
                    href={`/workspace/${session.document_id}`}
                  >
                    {session.title}
                    <NavigationHint label={copy.loading} />
                  </Link>
                  <p className="mt-0.5 tabular-nums text-xs text-subtle">{date(session.updated_at)}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className={panel}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-success" />
                {copy.scores}
              </h2>
              <span className="tabular-nums text-xs font-medium text-subtle">
                {history.quiz_attempts.length}
              </span>
            </div>
            {!history.quiz_attempts.length && (
              <p className="mt-3 text-sm text-muted">{copy.emptyHistory}</p>
            )}
            <ul className="mt-3 divide-y divide-line">
              {history.quiz_attempts.map((attempt) => (
                <li key={attempt.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      {attempt.study_packs?.title || t.studyPack}
                    </p>
                    <p className="mt-0.5 tabular-nums text-xs text-subtle">{date(attempt.completed_at)}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-success-soft px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-success">
                    {attempt.score}/{attempt.total_questions}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className={panel}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Layers aria-hidden="true" className="h-4 w-4 text-warning" />
                {copy.flashcards}
              </h2>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
              <span className="rounded-lg bg-success-soft px-2.5 py-1 tabular-nums text-success">
                {t.mastered}: {history.flashcard_summary.mastered}
              </span>
              <span className="rounded-lg bg-warning-soft px-2.5 py-1 tabular-nums text-warning">
                {t.review}: {history.flashcard_summary.review}
              </span>
            </div>
            <ul className="mt-3 divide-y divide-line">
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
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
                <FileText aria-hidden="true" className="h-4 w-4 text-accent" />
                {copy.packs}
              </h2>
              <span className="tabular-nums text-xs font-medium text-subtle">
                {history.study_packs.length}
              </span>
            </div>
            {!history.study_packs.length && (
              <p className="mt-3 text-sm text-muted">{copy.emptyHistory}</p>
            )}
            <ul className="mt-3 divide-y divide-line">
              {history.study_packs.map((pack) => (
                <li key={pack.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <Link
                    className="min-w-0 truncate font-medium text-accent hover:underline"
                    href={`/workspace/${pack.document_id}?pack=${pack.id}`}
                  >
                    {pack.title}
                    <NavigationHint label={copy.loading} />
                  </Link>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                      pack.is_public ? "bg-success-soft text-success" : "bg-inset text-muted"
                    }`}
                  >
                    {pack.is_public ? copy.public : copy.private}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      </main>
    </AppShell>
  );
}
