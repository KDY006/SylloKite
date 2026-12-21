"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import { getByokKey, setByokKey } from "@/lib/api";

interface ByokModalProps {
  open: boolean;
  onClose: () => void;
}

export function ByokModal({ open, onClose }: ByokModalProps) {
  const [value, setValue] = useState(() => getByokKey());
  const [saved, setSaved] = useState(false);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setByokKey(value);
    setSaved(true);
    setTimeout(() => {
      setSaved(false);
      onClose();
    }, 550);
  };

  const handleClear = () => {
    setValue("");
    setByokKey("");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            <h2 className="text-lg font-semibold text-slate-900">API Key Settings (BYOK)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-sm text-slate-600">
          Optional: supply your own Gemini API key to bypass shared rate limits. Stored strictly in{" "}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">sessionStorage</code> for this tab only and never saved on the server.
        </p>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="byok-input" className="block text-xs font-medium text-slate-700">
              Gemini API Key
            </label>
            <input
              id="byok-input"
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="AIza..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Transmitted over HTTPS via X-Gemini-Api-Key only during active AI requests.</span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleClear}
              className="rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              Clear Key
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {saved ? "Saved!" : "Save for Session"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
