"use client";

import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  AlertTriangle,
  LoaderCircle,
  RefreshCw,
  Send,
  StickyNote,
  Trash2,
  Users,
} from "lucide-react";
import { HandCheckIcon, WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import {
  createSlideNote,
  deleteSlideNote,
  fetchSlideNotes,
  isGroupsNotMigratedError,
} from "@/lib/api";
import { groupNotesCopy } from "@/lib/group-notes-copy";
import type { SlideNote, SlideNoteColor } from "@/lib/types";

export interface GroupSlideNotesProps {
  groupId: string;
  groupName: string;
  documentId: string;
  currentPage: number;
  currentUserId?: string;
  isGroupOwner: boolean;
  onSelectPage: (page: number) => void;
}

const MAX_NOTE_LENGTH = 500;
const NOTE_COLORS: SlideNoteColor[] = ["yellow", "mint", "sky"];

const NOTE_TONE: Record<
  SlideNoteColor,
  {
    card: string;
    badge: string;
    swatch: string;
    avatar: string;
  }
> = {
  yellow: {
    card: "bg-hl-yellow/65 border-hl-yellow-line",
    badge: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
    swatch: "bg-hl-yellow border-hl-yellow-line text-hl-yellow-ink",
    avatar: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
  },
  mint: {
    card: "bg-hl-mint/65 border-hl-mint-line",
    badge: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
    swatch: "bg-hl-mint border-hl-mint-line text-hl-mint-ink",
    avatar: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
  },
  sky: {
    card: "bg-hl-sky/65 border-hl-sky-line",
    badge: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
    swatch: "bg-hl-sky border-hl-sky-line text-hl-sky-ink",
    avatar: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
  },
};

function formatNoteTime(iso: string, locale: "en" | "vi"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
}

interface NotesFetchState {
  key: string;
  items: SlideNote[];
  error: boolean;
  notMigrated: boolean;
}

export function GroupSlideNotes({
  groupId,
  groupName,
  documentId,
  currentPage,
  currentUserId,
  isGroupOwner,
  onSelectPage,
}: GroupSlideNotesProps) {
  const { locale } = usePreferences();
  const copy = groupNotesCopy[locale];

  const [scope, setScope] = useState<"page" | "all">("page");
  const [notesState, setNotesState] = useState<NotesFetchState>({
    key: "",
    items: [],
    error: false,
    notMigrated: false,
  });
  const [refreshing, setRefreshing] = useState(false);

  const [content, setContent] = useState("");
  const [color, setColor] = useState<SlideNoteColor>("yellow");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const requestKey = `${groupId}:${documentId}:${scope === "page" ? currentPage : "all"}`;
  const loading = notesState.key !== requestKey;
  const notes = loading ? [] : notesState.items;
  const loadError = !loading && notesState.error;
  const notMigrated = !loading && notesState.notMigrated;

  useEffect(() => {
    let active = true;
    const pageParam = scope === "page" ? currentPage : undefined;

    fetchSlideNotes(groupId, documentId, pageParam)
      .then((rows) => {
        if (!active) return;
        setNotesState({
          key: requestKey,
          items: rows,
          error: false,
          notMigrated: false,
        });
      })
      .catch((err) => {
        if (!active) return;
        if (isGroupsNotMigratedError(err)) {
          setNotesState({
            key: requestKey,
            items: [],
            error: false,
            notMigrated: true,
          });
        } else {
          setNotesState({
            key: requestKey,
            items: [],
            error: true,
            notMigrated: false,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [groupId, documentId, scope, currentPage, requestKey]);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setActionError(null);
    try {
      const pageParam = scope === "page" ? currentPage : undefined;
      const rows = await fetchSlideNotes(groupId, documentId, pageParam);
      setNotesState({
        key: requestKey,
        items: rows,
        error: false,
        notMigrated: false,
      });
    } catch (err) {
      if (isGroupsNotMigratedError(err)) {
        setNotesState({
          key: requestKey,
          items: [],
          error: false,
          notMigrated: true,
        });
      } else {
        setNotesState((prev) => ({
          ...prev,
          key: requestKey,
          error: true,
          notMigrated: false,
        }));
      }
    } finally {
      setRefreshing(false);
    }
  }, [currentPage, documentId, groupId, refreshing, requestKey, scope]);

  const submitCurrentNote = useCallback(async () => {
    const trimmed = content.trim();
    if (!trimmed || submitting || notMigrated) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const created = await createSlideNote(groupId, documentId, {
        page_number: currentPage,
        content: trimmed,
        color,
      });
      setContent("");
      setNotesState((prev) => {
        if (prev.key !== requestKey) {
          return {
            key: requestKey,
            items: [created],
            error: false,
            notMigrated: false,
          };
        }
        return {
          ...prev,
          items: [created, ...prev.items.filter((item) => item.id !== created.id)],
          error: false,
        };
      });
    } catch (err) {
      if (isGroupsNotMigratedError(err)) {
        setNotesState({
          key: requestKey,
          items: [],
          error: false,
          notMigrated: true,
        });
      } else {
        setActionError(copy.createNoteError);
      }
    } finally {
      setSubmitting(false);
    }
  }, [color, content, copy.createNoteError, currentPage, documentId, groupId, notMigrated, requestKey, submitting]);

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitCurrentNote();
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submitCurrentNote();
    }
  };

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      if (deletingId) return;
      setDeletingId(noteId);
      setActionError(null);
      try {
        await deleteSlideNote(groupId, noteId);
        setNotesState((prev) => ({
          ...prev,
          items: prev.items.filter((item) => item.id !== noteId),
        }));
      } catch {
        setActionError(copy.deleteNoteError);
      } finally {
        setDeletingId(null);
      }
    },
    [copy.deleteNoteError, deletingId, groupId],
  );

  const trimmedLength = content.length;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-canvas/70">
      {/* Top Toolbar: Scope Toggle + On-demand Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-3.5 py-2.5">
        <div
          role="group"
          aria-label={copy.scopeLabel}
          className="inline-flex rounded-xl border border-line bg-paper-alt p-0.5 text-xs"
        >
          <button
            type="button"
            aria-pressed={scope === "page"}
            onClick={() => {
              setScope("page");
              setActionError(null);
            }}
            className={`min-h-7 rounded-lg px-2.5 py-1 font-medium tabular-nums transition ${
              scope === "page"
                ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                : "text-muted hover:text-ink"
            }`}
          >
            {copy.scopeThisPage(currentPage)}
          </button>
          <button
            type="button"
            aria-pressed={scope === "all"}
            onClick={() => {
              setScope("all");
              setActionError(null);
            }}
            className={`min-h-7 rounded-lg px-2.5 py-1 font-medium transition ${
              scope === "all"
                ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                : "text-muted hover:text-ink"
            }`}
          >
            {copy.scopeAllPages}
          </button>
        </div>

        <button
          type="button"
          disabled={refreshing || loading}
          onClick={() => void handleRefresh()}
          title={copy.refresh}
          className="inline-flex min-h-7 items-center gap-1.5 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink disabled:opacity-55"
        >
          <RefreshCw
            aria-hidden="true"
            className={`h-3 w-3 ${refreshing ? "motion-safe:animate-spin" : ""}`}
          />
          <span>{refreshing ? copy.refreshing : copy.refresh}</span>
        </button>
      </div>

      {/* Group Context Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-line bg-paper-alt/65 px-3.5 py-1.5 text-[11px] text-subtle">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-muted">
          <Users aria-hidden="true" className="h-3 w-3 shrink-0 text-hl-pink-ink" />
          <span className="truncate">{copy.viewingInGroup(groupName)}</span>
        </span>
        {!loading && !loadError && !notMigrated && (
          <span className="shrink-0 font-mono tabular-nums">{copy.notesCount(notes.length)}</span>
        )}
      </div>

      {/* Scrollable Body: Composer + Sticky Notes Feed */}
      <div className="flex-1 overflow-y-auto p-3.5">
        {notMigrated && (
          <div
            role="status"
            className="mb-3 flex items-start gap-2.5 rounded-xl border border-warning-line bg-warning-soft px-3 py-2.5 text-xs text-warning"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 leading-relaxed">
              <p className="font-semibold">{copy.migrationTitle}</p>
              <p className="mt-0.5 opacity-95">{copy.migrationBody}</p>
            </div>
          </div>
        )}

        {/* Composer Form */}
        {!notMigrated && (
          <form
            onSubmit={handleFormSubmit}
            className="paper-card-alt mb-4 p-3"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <label
                htmlFor="group-slide-note-input"
                className="flex items-center gap-1.5 text-xs font-semibold text-ink"
              >
                <StickyNote aria-hidden="true" className="h-3.5 w-3.5 text-hl-yellow-ink" />
                <span>{copy.composerLabel}</span>
              </label>
              <span className="rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink">
                {copy.pageTag(currentPage)}
              </span>
            </div>

            <textarea
              id="group-slide-note-input"
              rows={3}
              maxLength={MAX_NOTE_LENGTH}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={copy.composerPlaceholder(currentPage)}
              disabled={submitting}
              className="w-full resize-none rounded-xl border border-line-strong bg-surface px-3 py-2 text-xs leading-relaxed text-ink transition focus:border-accent disabled:opacity-65"
            />

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              {/* 3 Pastel Sticky-Note Color Swatches + Counter */}
              <div className="flex items-center gap-2">
                <div
                  role="radiogroup"
                  aria-label={copy.colorLabel}
                  className="flex items-center gap-1.5"
                >
                  {NOTE_COLORS.map((swatchColor) => {
                    const tone = NOTE_TONE[swatchColor];
                    const selected = color === swatchColor;
                    return (
                      <button
                        key={swatchColor}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={copy.colorNames[swatchColor]}
                        title={copy.colorNames[swatchColor]}
                        onClick={() => setColor(swatchColor)}
                        className={`flex h-6 w-6 items-center justify-center rounded-lg border transition ${tone.swatch} ${
                          selected
                            ? "ring-2 ring-accent ring-offset-1 ring-offset-paper-alt"
                            : "opacity-80 hover:opacity-100"
                        }`}
                      >
                        {selected && <HandCheckIcon className="h-3.5 w-3.5" />}
                      </button>
                    );
                  })}
                </div>

                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    trimmedLength >= MAX_NOTE_LENGTH ? "font-semibold text-danger" : "text-subtle"
                  }`}
                >
                  {trimmedLength}/{MAX_NOTE_LENGTH}
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting || !content.trim()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-55"
              >
                {submitting ? (
                  <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 motion-safe:animate-spin" />
                ) : (
                  <Send aria-hidden="true" className="h-3.5 w-3.5" />
                )}
                <span>{submitting ? copy.submittingNote : copy.submitNote}</span>
              </button>
            </div>
          </form>
        )}

        {/* Inline Errors */}
        {(actionError || loadError) && (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs text-danger"
          >
            {actionError ?? copy.loadNotesError}
          </div>
        )}

        {/* Loading State */}
        {loading && (
          <div role="status" className="space-y-2.5" aria-label={copy.loadingNotes}>
            <div className="h-24 rounded-xl bg-inset motion-safe:animate-pulse" />
            <div className="h-20 rounded-xl bg-inset motion-safe:animate-pulse" />
          </div>
        )}

        {/* Empty State */}
        {!loading && !loadError && !notMigrated && notes.length === 0 && (
          <div className="sticky-note mx-auto mt-3 max-w-xs p-5 text-center">
            <WashiTape variant="yellow" className="-top-2.5 left-1/2 -translate-x-1/2" />
            <StickyNote aria-hidden="true" className="mx-auto h-6 w-6 text-hl-yellow-ink" />
            <p className="mt-2 font-display text-lg tracking-wide text-ink">
              {scope === "page" ? copy.emptyPageTitle(currentPage) : copy.emptyAllTitle}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {scope === "page" ? copy.emptyPageHint : copy.emptyAllHint}
            </p>
          </div>
        )}

        {/* Sticky Notes List */}
        {!loading && notes.length > 0 && (
          <ul className="space-y-3">
            {notes.map((note) => {
              const tone = NOTE_TONE[note.color] ?? NOTE_TONE.yellow;
              const isAuthor = Boolean(currentUserId && note.author_id === currentUserId);
              const canDelete = isAuthor || isGroupOwner;
              const isDeleting = deletingId === note.id;

              return (
                <li
                  key={note.id}
                  className={`relative rounded-[4px_12px_12px_12px] border p-3.5 shadow-[var(--sk-paper-shadow)] transition hover:shadow-[var(--sk-paper-shadow-lift)] ${tone.card}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${tone.avatar}`}
                      >
                        {getInitial(note.author_name)}
                      </span>
                      <span className="truncate text-xs font-semibold text-ink">
                        {note.author_name}
                      </span>
                      {isAuthor && (
                        <span className="rounded-full border border-line-strong/60 bg-surface/80 px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                          {copy.youBadge}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectPage(note.page_number)}
                        title={copy.jumpToPage(note.page_number)}
                        aria-label={copy.jumpToPage(note.page_number)}
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition hover:brightness-95 ${tone.badge}`}
                      >
                        {copy.pageTag(note.page_number)}
                      </button>
                    </div>

                    {canDelete && (
                      <button
                        type="button"
                        disabled={Boolean(deletingId)}
                        onClick={() => void handleDeleteNote(note.id)}
                        title={copy.deleteNote}
                        aria-label={copy.deleteNote}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                      >
                        {isDeleting ? (
                          <LoaderCircle
                            aria-hidden="true"
                            className="h-3.5 w-3.5 motion-safe:animate-spin"
                          />
                        ) : (
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">
                    {note.content}
                  </p>

                  {note.created_at && (
                    <p className="mt-2 font-mono text-[10px] tabular-nums text-muted">
                      {formatNoteTime(note.created_at, locale)}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
