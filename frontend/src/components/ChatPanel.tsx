"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { AlertTriangle, RotateCcw, Send } from "lucide-react";
import { useAccountId } from "@/components/AccountNav";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { StudyMarkdown } from "@/components/StudyMarkdown";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import { fetchChat, getApiError, getErrorText, sendChat, type ErrorMessage } from "@/lib/api";
import type { ChatMessage, Citation } from "@/lib/types";

interface ChatPanelProps {
  documentId: string;
  documentTitle: string;
  isSample: boolean;
  onSelectCitation: (citation: Citation) => void;
  registerAppendMessages?: (docId: string, fn: ((msgs: ChatMessage[]) => void) | null) => void;
  onMessageCountChange?: (count: number) => void;
  isVisible?: boolean;
  notificationHref?: string;
}

export function ChatPanel({
  documentId,
  documentTitle,
  isSample,
  onSelectCitation,
  registerAppendMessages,
  onMessageCountChange,
  isVisible = true,
  notificationHref,
}: ChatPanelProps) {
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const copy = accountCopy[locale];
  const accountId = useAccountId();
  const storageKey = `syllokite_chat_${documentId}`;
  const [input, setInput] = useState("");
  const [lastQuestion, setLastQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyReady, setHistoryReady] = useState(!accountId);
  const [error, setError] = useState<ErrorMessage | "">("");
  const mountedRef = useRef(true);
  const isVisibleRef = useRef(isVisible);
  const didScrollInitialHistoryRef = useRef(false);
  const prevMessageCountRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    isVisibleRef.current = isVisible;
  }, [isVisible]);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === "undefined" || accountId) return [];
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as ChatMessage[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (accountId) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-20)));
    } catch {
      // ignore storage errors
    }
  }, [accountId, messages, storageKey]);

  useEffect(() => {
    onMessageCountChange?.(messages.length);
  }, [messages.length, onMessageCountChange]);

  // Expose live append callback so Inline Quick-Ask syncs straight into ChatPanel history
  useEffect(() => {
    if (!registerAppendMessages) return;
    registerAppendMessages(documentId, (incoming) => {
      if (incoming.length === 0) return;
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const fresh = incoming.filter((m) => !seen.has(m.id));
        return fresh.length > 0 ? [...prev, ...fresh] : prev;
      });
    });
    return () => registerAppendMessages(documentId, null);
  }, [documentId, registerAppendMessages]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    fetchChat(documentId)
      .then((history) => {
        if (active) setMessages(history);
      })
      .catch((err) => {
        if (active) setError(getApiError(err, "chatError"));
      })
      .finally(() => {
        if (active) setHistoryReady(true);
      });
    return () => {
      active = false;
    };
  }, [accountId, documentId]);

  const askQuestion = async (questionText: string, appendUser: boolean) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading || !historyReady) return;

    setError("");
    setLastQuestion(trimmed);
    if (appendUser) {
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: trimmed,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput("");
    }
    setLoading(true);

    const notifyHref =
      notificationHref ?? `/workspace/${encodeURIComponent(documentId)}?mode=chat`;

    try {
      const res = await sendChat(documentId, trimmed, locale);
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer,
        citations: res.citations,
        ai_fallback: res.ai_fallback,
        fallback_reason: res.fallback_reason,
      };
      if (mountedRef.current) {
        setMessages((prev) => [...prev, assistantMsg]);
      }
      const userAway =
        !mountedRef.current ||
        !isVisibleRef.current ||
        (typeof document !== "undefined" && document.hidden);
      if (userAway) {
        addNotification({
          type: "reminder",
          title: copy.notifChatReplyTitle,
          message: copy.notifChatReplyBody(documentTitle),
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
          message: copy.notifAiErrorBody(copy.notifTaskChat, documentTitle),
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

    if (messages.length > 0 && !didScrollInitialHistoryRef.current && historyReady) {
      didScrollInitialHistoryRef.current = true;
      prevMessageCountRef.current = messages.length;
      el.scrollTop = el.scrollHeight;
      return;
    }

    if (messages.length > prevMessageCountRef.current || loading) {
      prevMessageCountRef.current = messages.length;
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length, loading, historyReady, isVisible]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askQuestion(input, true);
  };

  return (
    <div className="flex h-full flex-col bg-canvas/70">
      <div ref={scrollContainerRef} className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {!historyReady && messages.length === 0 && (
          <div
            role="status"
            className="rounded-2xl border border-line bg-canvas px-4 py-3 text-xs font-medium text-subtle"
          >
            <span className="animate-pulse">{t.chatHistoryLoading}</span>
          </div>
        )}

        {historyReady && messages.length === 0 && (
          <div className="sticky-note mt-2 p-5 text-sm text-muted">
            <WashiTape variant="sky" className="-top-2.5 left-8 -rotate-2" />
            <p className="font-display text-xl tracking-wide text-ink">
              {t.askAbout(documentTitle)}
            </p>
            <p className="mt-1 text-xs text-muted">{t.chatIntro}</p>
            {isSample && (
              <div className="mt-3.5 flex flex-wrap gap-2">
                {t.sampleQuestions.map((sampleQ) => (
                  <button
                    key={sampleQ}
                    type="button"
                    onClick={() => setInput(sampleQ)}
                    className="rounded-full border border-line-strong/70 bg-surface px-3 py-1.5 text-xs font-medium text-ink shadow-2xs transition hover:border-accent hover:bg-hl-sky/50"
                  >
                    {sampleQ}
                  </button>
                ))}
              </div>
            )}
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
                className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === "user"
                    ? "bg-primary text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.12)]"
                    : "paper-card text-ink"
                }`}
              >
                {msg.role === "assistant" ? (
                  <StudyMarkdown
                    content={msg.content}
                    renderIeeeCitation={(ieeeIndex, _raw, key) => {
                      const cit = msgCitations[ieeeIndex - 1];
                      if (!cit) return null;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => onSelectCitation(cit)}
                          title={
                            cit.quote
                              ? `${t.pageNumber(cit.page)} — “${cit.quote}”`
                              : `${t.pageNumber(cit.page)} · ${t.jumpToSource}`
                          }
                          className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0 font-mono text-[11px] font-bold leading-5 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                        >
                          [{ieeeIndex}]
                        </button>
                      );
                    }}
                    renderPageCitation={(pageNum, rawToken, key) => {
                      const cit = msgCitations.find((c) => c.page === pageNum);
                      if (!cit) return null;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => onSelectCitation(cit)}
                          title={cit.quote || t.jumpToSource}
                          className="mx-0.5 inline-flex items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0 font-mono text-[11px] font-semibold leading-5 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                        >
                          {rawToken}
                        </button>
                      );
                    }}
                  />
                ) : (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                )}

                {msg.role === "assistant" && msgCitations.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-dashed border-line pt-2 text-[11px] text-subtle">
                    <span className="font-semibold text-muted">{t.chatSourcesLabel}</span>
                    {msgCitations.map((cit, idx) => (
                      <Fragment key={cit.id}>
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <button
                          type="button"
                          onClick={() => onSelectCitation(cit)}
                          title={
                            cit.quote
                              ? `${t.pageNumber(cit.page)} — “${cit.quote}”`
                              : t.jumpToSource
                          }
                          className="inline-flex min-h-6 items-center rounded-md border border-hl-yellow-line/80 bg-hl-yellow/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-yellow-ink transition hover:bg-hl-yellow"
                        >
                          {t.chatSourceRef(idx + 1, cit.page)}
                        </button>
                      </Fragment>
                    ))}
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
            <span className="animate-pulse">{t.chatLoading}</span>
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

      <form onSubmit={handleSubmit} className="border-t border-line bg-surface p-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label={t.questionPlaceholder}
            placeholder={t.questionPlaceholder}
            className="min-h-10 flex-1 rounded-xl border border-line-strong bg-canvas px-3.5 py-2 text-sm text-ink transition focus:border-accent"
          />
          <button
            type="submit"
            disabled={loading || !historyReady || !input.trim()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
          >
            <Send aria-hidden="true" className="h-4 w-4" />
            {t.ask}
          </button>
        </div>
      </form>
    </div>
  );
}
