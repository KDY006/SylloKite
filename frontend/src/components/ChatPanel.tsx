"use client";

import { useEffect, useState } from "react";
import { GraduationCap, Send, Sparkles } from "lucide-react";
import { sendChat } from "@/lib/api";
import type { Citation } from "@/lib/types";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: "direct" | "socratic";
  citations?: Citation[];
}

interface ChatPanelProps {
  documentId: string;
  documentTitle: string;
  onSelectCitation: (citation: Citation) => void;
}

export function ChatPanel({ documentId, documentTitle, onSelectCitation }: ChatPanelProps) {
  const storageKey = `syllokite_chat_${documentId}`;
  const [mode, setMode] = useState<"direct" | "socratic">("direct");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved ? (JSON.parse(saved) as ChatMessage[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(messages.slice(-20)));
    } catch {
      // ignore storage errors
    }
  }, [messages, storageKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    setError("");
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await sendChat(documentId, trimmed, mode);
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
      setError(err instanceof Error ? err.message : "Failed to get answer.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
        <div className="text-xs font-medium text-slate-600">
          Tutor Mode:{" "}
          <span className="text-slate-900">
            {mode === "direct" ? "Direct Answer" : "Socratic Hint"}
          </span>
        </div>

        <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("direct")}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              mode === "direct" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Direct
          </button>
          <button
            type="button"
            onClick={() => setMode("socratic")}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              mode === "socratic" ? "bg-white text-amber-700 shadow-xs" : "text-slate-600"
            }`}
          >
            <GraduationCap className="h-3 w-3" />
            Socratic
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-sm text-slate-600">
            <p className="font-medium text-slate-800">Ask anything about {documentTitle}</p>
            <p className="mt-1 text-xs text-slate-500">
              Answers include clickable page citations like <code>[p. 1]</code> that highlight the exact source passage on the PDF viewer.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                "What does gradient descent update?",
                "What happens if learning rate is too large?",
              ].map((sampleQ) => (
                <button
                  key={sampleQ}
                  type="button"
                  onClick={() => setInput(sampleQ)}
                  className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:text-indigo-700"
                >
                  {sampleQ}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
          >
            <div
              className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                msg.role === "user"
                  ? "bg-indigo-600 text-white"
                  : "border border-slate-200 bg-slate-50 text-slate-800"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.content}</p>
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200/80 pt-2">
                  {msg.citations.map((cit) => (
                    <button
                      key={cit.id}
                      type="button"
                      onClick={() => onSelectCitation(cit)}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-300 hover:bg-amber-200"
                      title={cit.quote || "Jump to cited slide"}
                    >
                      [p. {cit.page}]
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}

        {loading && (
          <div className="text-xs font-medium text-slate-500">Searching pages and locating highlights...</div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-slate-200 p-3">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question (English or Vietnamese)..."
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            Ask
          </button>
        </div>
      </form>
    </div>
  );
}
