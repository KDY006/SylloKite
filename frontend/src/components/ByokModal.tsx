"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck, X } from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { Modal } from "@/components/Modal";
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
    <Modal titleId="byok-modal-title" onClose={onClose} className="items-center justify-center p-4">
      <div className="paper-card relative w-full max-w-md p-6">
        <WashiTape variant="sky" className="-top-2.5 left-1/2 -translate-x-1/2 -rotate-1" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound aria-hidden="true" className="h-5 w-5 text-accent" />
            <h2 id="byok-modal-title" className="font-display text-xl tracking-wide text-ink">
              {t.apiSettings}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
            aria-label={t.closeSettings}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-sm leading-relaxed text-muted">{t.apiKeyDescription}</p>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="byok-input" className="block text-xs font-medium text-muted">
              {t.apiKeyLabel}
            </label>
            <input
              id="byok-input"
              type="password"
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="AIza..."
              className="mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2 text-sm text-ink transition focus:border-accent"
            />
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-success-line/50 bg-success-soft px-3 py-2.5 text-xs text-success">
            <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{t.apiKeyStorage}</span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleClear}
              className="min-h-9 rounded-xl px-3 py-2 text-sm font-medium text-muted transition hover:bg-inset hover:text-ink"
            >
              {t.clearKey}
            </button>
            <button
              type="submit"
              className="min-h-9 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover"
            >
              {saved ? t.saved : t.saveKey}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
