"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ExternalLink,
  FileText,
  RotateCcw,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { AiQuotaStrip } from "@/components/AiQuotaStrip";
import { BrandLogo } from "@/components/BrandLogo";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { StudyMarkdown } from "@/components/StudyMarkdown";
import {
  getApiError,
  getErrorText,
  sendFolderChat,
  type ErrorMessage,
} from "@/lib/api";
import type {
  Folder,
  FolderChatMessage,
  FolderColor,
  LibraryDocument,
} from "@/lib/types";

const MAX_SELECTED_DOCS = 8;
const MAX_STORED_MESSAGES = 20;
const MAX_HISTORY_TURNS = 6;

const FOLDER_DOT_TONE: Record<FolderColor, string> = {
  yellow: "bg-hl-yellow border-hl-yellow-line",
  mint: "bg-hl-mint border-hl-mint-line",
  pink: "bg-hl-pink border-hl-pink-line",
  sky: "bg-hl-sky border-hl-sky-line",
};

function shortenTitle(title: string, maxLen = 24): string {
  const cleaned = title.replace(/\.pdf$/i, "").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export interface FolderChatDrawerProps {
  folder: Folder;
  documents: LibraryDocument[];
  onClose: () => void;
}

export function FolderChatDrawer({
  folder,
  documents,
  onClose,
}: FolderChatDrawerProps) {
  const { locale, t } = usePreferences();
  const storageKey = `syllokite_folder_chat_${folder.id}`;

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    documents.slice(0, MAX_SELECTED_DOCS).map((doc) => doc.id),
  );
  const [messages, setMessages] = useState<FolderChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as FolderChatMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [lastQuestion, setLastQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ErrorMessage | "">("");

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const validDocIds = useMemo(() => new Set(documents.map((d) => d.id)), [documents]);
  const effectiveSelectedIds = useMemo(() => {
    const filtered = selectedIds.filter((id) => validDocIds.has(id)).slice(0, MAX_SELECTED_DOCS);
    if (filtered.length > 0) return filtered;
    return documents.slice(0, MAX_SELECTED_DOCS).map((d) => d.id);
  }, [documents, selectedIds, validDocIds]);
  const selectedSet = useMemo(() => new Set(effectiveSelectedIds), [effectiveSelectedIds]);

  // Persist messages to localStorage (max 20 per folder, 0 DB bytes)
  useEffect(() => {
    try {
      if (messages.length === 0) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(
          storageKey,
          JSON.stringify(messages.slice(-MAX_STORED_MESSAGES)),
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }, [messages, storageKey]);

  // Close drawer on Escape
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // Keep chat scrolled to the latest message
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: messages.length > 0 ? "smooth" : "auto" });
  }, [messages.length, loading]);

  const toggleDocument = (docId: string) => {
    setError("");
    setSelectedIds((prev) => {
      const current = prev.filter((id) => validDocIds.has(id));
      if (current.includes(docId)) {
        if (current.length <= 1) return current;
        return current.filter((id) => id !== docId);
      }
      if (current.length >= MAX_SELECTED_DOCS) return current;
      return [...current, docId];
    });
  };

  const askQuestion = async (questionText: string, appendUser: boolean) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading || effectiveSelectedIds.length === 0) return;

    setError("");
    setLastQuestion(trimmed);

    const historyPayload = messages
      .slice(-MAX_HISTORY_TURNS)
      .map((m) => ({ role: m.role, content: m.content }));

    if (appendUser) {
      const userMsg: FolderChatMessage = {
        id: `fu-${Date.now()}`,
        role: "user",
        content: trimmed,
      };
      setMessages((prev) => [...prev.slice(-(MAX_STORED_MESSAGES - 1)), userMsg]);
      setInput("");
    }
    setLoading(true);

    try {
      const res = await sendFolderChat(
        folder.id,
        {
          message: trimmed,
          document_ids: effectiveSelectedIds,
          history: historyPayload,
        },
        locale,
      );
      const assistantMsg: FolderChatMessage = {
        id: `fa-${Date.now()}`,
        role: "assistant",
        content: res.answer,
        citations: res.citations,
        ai_fallback: res.ai_fallback,
        fallback_reason: res.fallback_reason,
      };
      setMessages((prev) => [...prev.slice(-(MAX_STORED_MESSAGES - 1)), assistantMsg]);
    } catch (err) {
      setError(getApiError(err, "chatError"));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void askQuestion(input, true);
  };

  const handleClearChat = () => {
    setMessages([]);
    setError("");
    setLastQuestion("");
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore storage errors
    }
    inputRef.current?.focus();
  };

  const atMaxDocs = effectiveSelectedIds.length >= MAX_SELECTED_DOCS;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="folder-chat-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="no-print fixed inset-0 z-50 flex justify-end bg-scrim/55 backdrop-blur-[1px]"
    >
      <div className="flex h-full w-full max-w-[540px] flex-col border-l border-line bg-surface shadow-2xl">
        {/* Drawer Header */}
        <header className="flex items-center justify-between gap-2 border-b border-line bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size={24} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-full border ${
                    FOLDER_DOT_TONE[folder.color] ?? FOLDER_DOT_TONE.yellow
                  }`}
                />
                <h2
                  id="folder-chat-drawer-title"
                  className="truncate font-display text-xl leading-tight tracking-wide text-ink"
                >
                  {folder.name}
                </h2>
              </div>
              <p className="truncate text-[11px] font-medium text-subtle">
                {t.folderChatSubtitle(effectiveSelectedIds.length)}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                title={t.folderChatClear}
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted transition hover:border-danger-line hover:bg-danger-soft hover:text-danger"
              >
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.folderChatClear}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.folderChatClose}
              title={t.folderChatClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-paper-alt text-muted transition hover:bg-inset hover:text-ink"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Document Selection Chips Strip */}
        <section
          aria-label={t.folderChatDocsLabel}
          className="border-b border-line bg-paper-alt/80 px-4 py-2.5"
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px]">
            <span className="font-semibold text-muted">{t.folderChatDocsLabel}</span>
            <span className="font-mono tabular-nums text-subtle">
              {effectiveSelectedIds.length}/{Math.min(documents.length, MAX_SELECTED_DOCS)}
              {documents.length > MAX_SELECTED_DOCS ? ` (max ${MAX_SELECTED_DOCS})` : ""}
            </span>
          </div>

          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-0.5">
            {documents.map((doc) => {
              const checked = selectedSet.has(doc.id);
              const disabledAdd = !checked && atMaxDocs;
              const disabledRemove = checked && effectiveSelectedIds.length <= 1;
              return (
                <button
                  key={doc.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  disabled={disabledAdd}
                  onClick={() => toggleDocument(doc.id)}
                  title={
                    disabledAdd
                      ? t.folderChatMaxDocsHint
                      : disabledRemove
                        ? t.folderChatMinDocsHint
                        : doc.title
                  }
                  className={`inline-flex max-w-[205px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    checked
                      ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink shadow-2xs"
                      : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink"
                  } disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {checked ? (
                    <Check aria-hidden="true" className="h-3 w-3 shrink-0" />
                  ) : (
                    <FileText aria-hidden="true" className="h-3 w-3 shrink-0 opacity-70" />
                  )}
                  <span className="truncate">{shortenTitle(doc.title, 26)}</span>
                </button>
              );
            })}
          </div>

          {atMaxDocs && documents.length > MAX_SELECTED_DOCS && (
            <p className="mt-1.5 text-[11px] font-medium text-warning">
              {t.folderChatMaxDocsHint}
            </p>
          )}
        </section>

        {/* Messages Feed */}
        <div
          ref={scrollContainerRef}
          className="flex-1 space-y-4 overflow-y-auto bg-canvas/70 p-4 sm:p-5"
        >
          {messages.length === 0 && (
            <div className="sticky-note relative mt-2 p-5 text-sm text-muted">
              <WashiTape variant={folder.color} className="-top-2.5 left-8 -rotate-2" />
              <p className="font-display text-xl tracking-wide text-ink">
                {t.folderChatEmptyTitle(folder.name)}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {t.folderChatEmptyBody}
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                {t.folderChatSamplePrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      setInput(prompt);
                      inputRef.current?.focus();
                    }}
                    className="rounded-full border border-line-strong/70 bg-surface px-3 py-1.5 text-left text-xs font-medium text-ink shadow-2xs transition hover:border-accent hover:bg-hl-sky/50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const msgCitations = msg.citations ?? [];
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[94%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "bg-primary text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.12)]"
                      : "paper-card text-ink"
                  }`}
                >
                  {msg.role === "assistant" ? (
                    <StudyMarkdown
                      content={msg.content}
                      renderIeeeCitation={(ieeeIndex, _raw, key) => {
                        const cit =
                          msgCitations.find((c) => c.index === ieeeIndex) ??
                          msgCitations[ieeeIndex - 1];
                        if (!cit) return null;
                        const href = `/workspace/${cit.document_id}?page=${cit.page}`;
                        return (
                          <Link
                            key={key}
                            href={href}
                            title={
                              cit.quote
                                ? `${t.folderChatOpenTooltip(cit.document_title, cit.page)} — “${cit.quote}”`
                                : t.folderChatOpenTooltip(cit.document_title, cit.page)
                            }
                            className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0 font-mono text-[11px] font-bold leading-5 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                          >
                            [{ieeeIndex}]
                          </Link>
                        );
                      }}
                    />
                  ) : (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  )}

                  {msg.role === "assistant" && msgCitations.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-dashed border-line pt-2 text-[11px] text-subtle">
                      <span className="font-semibold text-muted">{t.chatSourcesLabel}</span>
                      {msgCitations.map((cit) => {
                        const href = `/workspace/${cit.document_id}?page=${cit.page}`;
                        const shortName = shortenTitle(cit.document_title, 22);
                        return (
                          <span
                            key={`${cit.index}-${cit.document_id}-${cit.page}`}
                            className="inline-flex max-w-full items-center overflow-hidden rounded-md border border-hl-yellow-line/80 bg-hl-yellow/75 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink"
                          >
                            <Link
                              href={href}
                              title={
                                cit.quote
                                  ? `${t.folderChatOpenTooltip(cit.document_title, cit.page)} — “${cit.quote}”`
                                  : t.folderChatOpenTooltip(cit.document_title, cit.page)
                              }
                              className="inline-flex min-h-6 max-w-[230px] items-center truncate px-1.5 py-0.5 transition hover:bg-hl-yellow"
                            >
                              {t.folderChatSourceRef(cit.index, shortName, cit.page)}
                            </Link>
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${t.folderChatOpenNewTab}: ${cit.document_title}`}
                              title={t.folderChatOpenNewTab}
                              className="inline-flex min-h-6 items-center border-l border-hl-yellow-line/60 px-1.5 py-0.5 transition hover:bg-hl-yellow"
                            >
                              <ExternalLink aria-hidden="true" className="h-3 w-3 shrink-0" />
                            </a>
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {msg.role === "assistant" && msg.ai_fallback && msg.fallback_reason && (
                    <p
                      role="status"
                      className="mt-2 flex items-start gap-1.5 rounded-lg border border-warning-line/80 bg-warning-soft/75 px-2.5 py-1.5 text-[11px] leading-snug text-warning"
                    >
                      <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{msg.fallback_reason || t.chatFallbackDefault}</span>
                    </p>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div
              role="status"
              className="rounded-2xl border border-line bg-canvas px-4 py-3 text-xs font-medium text-subtle"
            >
              <span className="animate-pulse">{t.folderChatLoading}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
            >
              <span>{getErrorText(error, t)}</span>
              {lastQuestion && (
                <button
                  type="button"
                  onClick={() => void askQuestion(lastQuestion, false)}
                  className="inline-flex min-h-7 items-center gap-1 rounded-lg bg-surface px-2.5 py-1 font-semibold text-danger ring-1 ring-danger-line hover:bg-inset"
                >
                  <RotateCcw aria-hidden="true" className="h-3 w-3" />
                  {t.retry}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="border-t border-line bg-surface p-3">
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label={t.folderChatPlaceholder}
              placeholder={t.folderChatPlaceholder}
              className="min-h-10 flex-1 rounded-xl border border-line-strong bg-canvas px-3.5 py-2 text-sm text-ink transition focus:border-accent"
            />
            <button
              type="submit"
              disabled={loading || !input.trim() || effectiveSelectedIds.length === 0}
              className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
            >
              <Send aria-hidden="true" className="h-4 w-4" />
              <span>{t.ask}</span>
            </button>
          </div>
        </form>

        <AiQuotaStrip className="border-t border-dashed border-line bg-paper-alt/90 px-4 py-2" />
      </div>
    </div>
  );
}
