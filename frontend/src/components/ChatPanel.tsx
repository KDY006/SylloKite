"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, RotateCcw, Send } from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { useAccountId } from "@/components/AccountNav";
import { fetchChat, getApiError, getErrorText, sendChat, type ErrorMessage } from "@/lib/api";
import type { ChatMessage, Citation } from "@/lib/types";

export interface PendingChatPrompt {
  id: number;
  text: string;
}

interface ChatPanelProps {
  documentId: string;
  documentTitle: string;
  isSample: boolean;
  onSelectCitation: (citation: Citation) => void;
  pendingPrompt?: PendingChatPrompt | null;
  onPendingPromptHandled?: () => void;
  isVisible?: boolean;
}

// Pattern source for inline markdown: inline code, bold, italic, IEEE [1], or legacy [p. 3] / [tr. 3].
// IMPORTANT: Always instantiate a fresh RegExp per call inside renderInlineContent — never share a
// stateful `/g` RegExp across recursive calls (resetting `lastIndex = 0` causes an infinite loop).
const INLINE_TOKEN_SOURCE =
  "(`[^`\\n]+`|\\*\\*[^*\\n]+\\*\\*|\\*[^*\\n]+\\*|\\[(\\d{1,2})\\]|\\[(?:p|tr)\\.\\s*(\\d{1,3})\\])";
const MAX_INLINE_DEPTH = 4;

function renderInlineContent(
  text: string,
  citations: Citation[],
  onSelectCitation: (citation: Citation) => void,
  pageNumberLabel: (page: number) => string,
  jumpLabel: string,
  keyPrefix: string,
  depth = 0,
): ReactNode[] {
  if (!text || depth > MAX_INLINE_DEPTH) {
    return text ? [text] : [];
  }
  const tokenRe = new RegExp(INLINE_TOKEN_SOURCE, "gi");
  const nodes: ReactNode[] = [];
  let lastIdx = 0;
  let matchIdx = 0;

  let match = tokenRe.exec(text);
  while (match !== null) {
    if (match[0].length === 0) {
      tokenRe.lastIndex += 1;
      match = tokenRe.exec(text);
      continue;
    }
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }

    const token = match[0];
    const ieeeNumStr = match[2];
    const legacyPageStr = match[3];
    const key = `${keyPrefix}-${matchIdx++}`;

    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded-md border border-line bg-paper-alt px-1.5 py-0.5 font-mono text-[12px] text-ink"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-ink">
          {renderInlineContent(
            token.slice(2, -2),
            citations,
            onSelectCitation,
            pageNumberLabel,
            jumpLabel,
            `${key}-b`,
            depth + 1,
          )}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic text-muted">
          {renderInlineContent(
            token.slice(1, -1),
            citations,
            onSelectCitation,
            pageNumberLabel,
            jumpLabel,
            `${key}-i`,
            depth + 1,
          )}
        </em>,
      );
    } else if (ieeeNumStr) {
      const idx = Number(ieeeNumStr) - 1;
      const cit = citations[idx];
      if (cit) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onSelectCitation(cit)}
            title={
              cit.quote
                ? `${pageNumberLabel(cit.page)} — “${cit.quote}”`
                : `${pageNumberLabel(cit.page)} · ${jumpLabel}`
            }
            className="mx-0.5 inline-flex -translate-y-0.5 items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0 font-mono text-[11px] font-bold leading-5 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
          >
            [{ieeeNumStr}]
          </button>,
        );
      } else {
        nodes.push(token);
      }
    } else if (legacyPageStr) {
      const pageNum = Number(legacyPageStr);
      const cit = citations.find((c) => c.page === pageNum);
      if (cit) {
        nodes.push(
          <button
            key={key}
            type="button"
            onClick={() => onSelectCitation(cit)}
            title={cit.quote || jumpLabel}
            className="mx-0.5 inline-flex items-center rounded-md border border-hl-yellow-line bg-hl-yellow px-1.5 py-0 font-mono text-[11px] font-semibold leading-5 tabular-nums text-hl-yellow-ink transition hover:brightness-95"
          >
            {token}
          </button>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIdx = match.index + token.length;
    match = tokenRe.exec(text);
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

function ChatMarkdown({
  content,
  citations,
  onSelectCitation,
  pageNumberLabel,
  jumpLabel,
}: {
  content: string;
  citations: Citation[];
  onSelectCitation: (citation: Citation) => void;
  pageNumberLabel: (page: number) => string;
  jumpLabel: string;
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <pre
          key={`code-${i}`}
          className="overflow-x-auto rounded-xl border border-line bg-paper-alt px-3 py-2 font-mono text-xs leading-relaxed text-ink"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Heading (# / ## / ###)
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${i}`} className="font-semibold text-ink">
          {renderInlineContent(
            headingMatch[1],
            citations,
            onSelectCitation,
            pageNumberLabel,
            jumpLabel,
            `h-${i}`,
          )}
        </p>,
      );
      i += 1;
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${start}`} className="list-disc space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInlineContent(
                item,
                citations,
                onSelectCitation,
                pageNumberLabel,
                jumpLabel,
                `ul-${start}-${idx}`,
              )}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      const start = i;
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${start}`} className="list-decimal space-y-1 pl-4">
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInlineContent(
                item,
                citations,
                onSelectCitation,
                pageNumberLabel,
                jumpLabel,
                `ol-${start}-${idx}`,
              )}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Regular paragraph (group consecutive non-empty plain lines)
    const paraLines: string[] = [];
    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (i === start) {
      paraLines.push(trimmed);
      i += 1;
    }
    blocks.push(
      <p key={`p-${start}`}>
        {paraLines.map((line, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInlineContent(
              line,
              citations,
              onSelectCitation,
              pageNumberLabel,
              jumpLabel,
              `p-${start}-${idx}`,
            )}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-2">{blocks}</div>;
}

export function ChatPanel({
  documentId,
  documentTitle,
  isSample,
  onSelectCitation,
  pendingPrompt = null,
  onPendingPromptHandled,
  isVisible = true,
}: ChatPanelProps) {
  const { locale, t } = usePreferences();
  const accountId = useAccountId();
  const storageKey = `syllokite_chat_${documentId}`;
  const [input, setInput] = useState("");
  const [lastQuestion, setLastQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyReady, setHistoryReady] = useState(!accountId);
  const [error, setError] = useState<ErrorMessage | "">("");
  const handledPromptIdRef = useRef<number | null>(null);
  const didScrollInitialHistoryRef = useRef(false);
  const prevMessageCountRef = useRef(0);
  const askQuestionRef = useRef<(questionText: string, appendUser: boolean) => Promise<void>>(
    async () => {},
  );
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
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
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setError(getApiError(err, "chatError"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    askQuestionRef.current = askQuestion;
  });

  useEffect(() => {
    if (!pendingPrompt || !historyReady || loading) return;
    if (handledPromptIdRef.current === pendingPrompt.id) return;

    const timer = window.setTimeout(() => {
      if (handledPromptIdRef.current === pendingPrompt.id) return;
      handledPromptIdRef.current = pendingPrompt.id;
      onPendingPromptHandled?.();
      void askQuestionRef.current(pendingPrompt.text, true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [pendingPrompt, historyReady, loading, onPendingPromptHandled]);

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
                  <ChatMarkdown
                    content={msg.content}
                    citations={msgCitations}
                    onSelectCitation={onSelectCitation}
                    pageNumberLabel={t.pageNumber}
                    jumpLabel={t.jumpToSource}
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
