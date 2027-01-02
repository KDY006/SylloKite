"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RotateCcw, Send, Sparkles, Trash2 } from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { StudyMarkdown } from "@/components/StudyMarkdown";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import {
  getApiError,
  getErrorText,
  sendFolderChat,
  type ErrorMessage,
} from "@/lib/api";
import type { FolderChatMessage, FolderColor } from "@/lib/types";

const MAX_STORED_MESSAGES = 20;
const MAX_HISTORY_TURNS = 6;

function shortenTitle(title: string, maxLen = 22): string {
  const cleaned = title.replace(/\.pdf$/i, "").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export interface WorkspaceMultiChatProps {
  folderId: string;
  folderName: string;
  folderColor: FolderColor;
  selectedDocIds: string[];
  onJumpToDocumentPage: (documentId: string, page: number) => void;
  onMessageCountChange?: (count: number) => void;
  isVisible?: boolean;
  notificationHref?: string;
}

export function WorkspaceMultiChat({
  folderId,
  folderName,
  folderColor,
  selectedDocIds,
  onJumpToDocumentPage,
  onMessageCountChange,
  isVisible = true,
  notificationHref,
}: WorkspaceMultiChatProps) {
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const copy = accountCopy[locale];
  const storageKey = `syllokite_folder_chat_${folderId}`;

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
  const mountedRef = useRef(true);
  const isVisibleRef = useRef(isVisible);
  const didScrollInitialRef = useRef(false);
  const prevMessageCountRef = useRef(messages.length);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    isVisibleRef.current = isVisible;
  }, [isVisible]);

  // Persist up to 20 messages per Workspace in localStorage (0 DB bytes)
  useEffect(() => {
    onMessageCountChange?.(messages.length);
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
  }, [messages, onMessageCountChange, storageKey]);

  const askQuestion = async (questionText: string, appendUser: boolean) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading || selectedDocIds.length === 0) return;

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

    const notifyHref =
      notificationHref ?? `/workspace/folder/${encodeURIComponent(folderId)}?mode=chat`;

    try {
      const res = await sendFolderChat(
        folderId,
        {
          message: trimmed,
          document_ids: selectedDocIds.slice(0, 8),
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
      if (mountedRef.current) {
        setMessages((prev) => [...prev.slice(-(MAX_STORED_MESSAGES - 1)), assistantMsg]);
      } else {
        // Persist reply into localStorage even if user navigated away before response arrived
        try {
          const raw = window.localStorage.getItem(storageKey);
          const prev = raw ? (JSON.parse(raw) as FolderChatMessage[]) : [];
          window.localStorage.setItem(
            storageKey,
            JSON.stringify([...prev.slice(-(MAX_STORED_MESSAGES - 1)), assistantMsg]),
          );
        } catch {
          // ignore storage errors
        }
      }
      const userAway =
        !mountedRef.current ||
        !isVisibleRef.current ||
        (typeof document !== "undefined" && document.hidden);
      if (userAway) {
        addNotification({
          type: "reminder",
          title: copy.notifChatReplyTitle,
          message: copy.notifChatReplyBody(folderName),
          href: notifyHref,
        });
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(getApiError(err, "chatError"));
      }
      const userAway =
        !mountedRef.current ||
        !isVisibleRef.current ||
        (typeof document !== "undefined" && document.hidden);
      if (userAway) {
        addNotification({
          type: "warning",
          title: copy.notifAiErrorTitle,
          message: copy.notifAiErrorBody(copy.notifTaskChat, folderName),
          href: notifyHref,
        });
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!isVisible) return;
    const el = scrollContainerRef.current;
    if (!el) return;

    if (messages.length > 0 && !didScrollInitialRef.current) {
      didScrollInitialRef.current = true;
      prevMessageCountRef.current = messages.length;
      el.scrollTop = el.scrollHeight;
      return;
    }

    if (messages.length > prevMessageCountRef.current || loading) {
      prevMessageCountRef.current = messages.length;
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length, loading, isVisible]);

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

  return (
    <div className="flex h-full flex-col bg-canvas/70">
      {/* Compact Multi-Doc Context Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-line bg-paper-alt/80 px-3.5 py-2 text-[11px]">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-hl-sky-ink">
          <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t.workspaceMultiSourceBadge(selectedDocIds.length)}</span>
        </span>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleClearChat}
            title={t.folderChatClear}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-muted transition hover:border-danger-line hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 aria-hidden="true" className="h-3 w-3" />
            <span>{t.folderChatClear}</span>
          </button>
        )}
      </div>

      {/* Messages Feed */}
      <div ref={scrollContainerRef} className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {messages.length === 0 && (
          <div className="sticky-note relative mt-1 p-5 text-sm text-muted">
            <WashiTape variant={folderColor} className="-top-2.5 left-8 -rotate-2" />
            <p className="font-display text-xl tracking-wide text-ink">
              {t.folderChatEmptyTitle(folderName)}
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
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => onJumpToDocumentPage(cit.document_id, cit.page)}
                          title={
                            cit.quote
                              ? `${t.folderChatJumpTooltip(cit.document_title, cit.page)} — “${cit.quote}”`
                              : t.folderChatJumpTooltip(cit.document_title, cit.page)
                          }
                          className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0 font-mono text-[11px] font-bold leading-5 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                        >
                          [{ieeeIndex}]
                        </button>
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
                      const shortName = shortenTitle(cit.document_title, 20);
                      return (
                        <button
                          key={`${cit.index}-${cit.document_id}-${cit.page}`}
                          type="button"
                          onClick={() => onJumpToDocumentPage(cit.document_id, cit.page)}
                          title={
                            cit.quote
                              ? `${t.folderChatJumpTooltip(cit.document_title, cit.page)} — “${cit.quote}”`
                              : t.folderChatJumpTooltip(cit.document_title, cit.page)
                          }
                          className="inline-flex min-h-6 max-w-[230px] items-center truncate rounded-md border border-hl-yellow-line/80 bg-hl-yellow/75 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink transition hover:bg-hl-yellow"
                        >
                          {t.folderChatSourceRef(cit.index, shortName, cit.page)}
                        </button>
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
            disabled={loading || !input.trim() || selectedDocIds.length === 0}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
          >
            <Send aria-hidden="true" className="h-4 w-4" />
            <span>{t.ask}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
