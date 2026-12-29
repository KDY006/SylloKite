"use client";

import { useEffect, useRef, useState } from "react";
import { GraduationCap, RotateCcw, Send, Sparkles } from "lucide-react";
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
}

export function ChatPanel({
  documentId,
  documentTitle,
  isSample,
  onSelectCitation,
  pendingPrompt = null,
  onPendingPromptHandled,
}: ChatPanelProps) {
  const { locale, t } = usePreferences();
  const accountId = useAccountId();
  const storageKey = `syllokite_chat_${documentId}`;
  const [mode, setMode] = useState<"direct" | "socratic">("direct");
  const [input, setInput] = useState("");
  const [lastQuestion, setLastQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [historyReady, setHistoryReady] = useState(!accountId);
  const [error, setError] = useState<ErrorMessage | "">("");
  const handledPromptIdRef = useRef<number | null>(null);
  const askQuestionRef = useRef<(questionText: string, appendUser: boolean) => Promise<void>>(
    async () => {},
  );
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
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
      const res = await sendChat(documentId, trimmed, mode, locale);
      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.answer,
        mode: res.mode,
        citations: res.citations,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (res.citations?.length) {
        onSelectCitation(res.citations[0]);
      }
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
    if (messages.length === 0 && !loading) return;
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void askQuestion(input, true);
  };

  return (
    <div className="flex h-full flex-col bg-canvas/70">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
        <div className="text-xs font-medium text-muted">
          {t.tutorMode}:{" "}
          <span className="font-semibold text-ink">
            {mode === "direct" ? t.directAnswer : t.guidedHint}
          </span>
        </div>

        <div
          className="inline-flex rounded-xl border border-line bg-paper-alt p-0.5 text-xs"
          role="group"
          aria-label={t.tutorMode}
        >
          <button
            type="button"
            aria-pressed={mode === "direct"}
            onClick={() => setMode("direct")}
            className={`inline-flex min-h-7 items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              mode === "direct"
                ? "bg-hl-sky text-hl-sky-ink shadow-2xs"
                : "text-muted hover:text-ink"
            }`}
          >
            <Sparkles aria-hidden="true" className="h-3 w-3" />
            {t.direct}
          </button>
          <button
            type="button"
            aria-pressed={mode === "socratic"}
            onClick={() => setMode("socratic")}
            className={`inline-flex min-h-7 items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              mode === "socratic"
                ? "bg-hl-yellow text-hl-yellow-ink shadow-2xs"
                : "text-muted hover:text-ink"
            }`}
          >
            <GraduationCap aria-hidden="true" className="h-3 w-3" />
            {t.guided}
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {messages.length === 0 && (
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

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
          >
            <div
              className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                msg.role === "user"
                  ? "bg-primary text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.12)]"
                  : "paper-card text-ink"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-dashed border-line pt-2">
                  {msg.citations.map((cit) => (
                    <button
                      key={cit.id}
                      type="button"
                      onClick={() => onSelectCitation(cit)}
                      className="inline-flex min-h-7 items-center gap-1 rounded-full border border-hl-yellow-line bg-hl-yellow px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink transition hover:brightness-95"
                      title={cit.quote || t.jumpToSource}
                    >
                      {t.pageCitation(cit.page)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div role="status" className="rounded-2xl border border-line bg-canvas px-4 py-3 text-xs font-medium text-subtle">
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
        <div ref={messagesEndRef} />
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
