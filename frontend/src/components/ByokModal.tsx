"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import { getByokKey, setByokKey } from "@/lib/api";

interface ByokModalProps {
  open: boolean;
  onClose: () => void;
}

export function ByokModal({ open, onClose }: ByokModalProps) {
  const { t } = usePreferences();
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/65 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-semibold text-ink">{t.apiSettings}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-subtle hover:bg-inset hover:text-muted"
            aria-label={t.closeSettings}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-sm text-muted">
          {t.apiKeyDescription}
        </p>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="byok-input" className="block text-xs font-medium text-muted">
              {t.apiKeyLabel}
            </label>
            <input
              id="byok-input"
              type="password"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="AIza..."
              className="mt-1.5 w-full rounded-xl border border-line-strong px-3 py-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2 text-xs text-success">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{t.apiKeyStorage}</span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleClear}
              className="rounded-xl px-3 py-2 text-sm font-medium text-muted hover:bg-inset"
            >
              {t.clearKey}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {saved ? t.saved : t.saveKey}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
