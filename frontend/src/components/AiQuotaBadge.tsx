"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, KeyRound, Settings, Sparkles } from "lucide-react";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { useAiQuota } from "@/lib/ai-quota-store";
import { formatAiModelName } from "@/lib/messages";

export interface AiQuotaBadgeProps {
  enabled?: boolean;
  compact?: boolean;
  className?: string;
}

export function AiQuotaBadge({
  enabled = true,
  compact = false,
  className = "",
}: AiQuotaBadgeProps) {
  const { t } = usePreferences();
  const { quota, activeModel, usedFallbackModel, used, limit, isPersonalKey } = useAiQuota(enabled);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  if (!enabled || !quota) return null;

  const ratio = limit > 0 ? used / limit : 0;
  const percent = Math.min(100, Math.max(0, Math.round(ratio * 100)));
  const remaining = Math.max(0, limit - used);
  const tone = isPersonalKey
    ? "byok"
    : ratio >= 0.9
      ? "danger"
      : ratio >= 0.7
        ? "warning"
        : "normal";

  const pillClasses =
    tone === "byok"
      ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink hover:brightness-95"
      : tone === "danger"
        ? "border-danger-line bg-danger-soft text-danger ring-1 ring-danger-line/50 hover:opacity-90"
        : tone === "warning"
          ? "border-warning-line bg-warning-soft text-warning hover:opacity-90"
          : "border-line bg-surface text-ink hover:border-line-strong hover:bg-paper-alt";

  const modelLabel = formatAiModelName(activeModel || quota.model);

  return (
    <div ref={containerRef} className={`no-print relative shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${t.aiQuotaAriaLabel}: ${
          isPersonalKey ? t.aiQuotaHeaderByok : t.aiQuotaToday(used, limit)
        }`}
        title={
          isPersonalKey
            ? `${modelLabel} · ${t.aiQuotaHeaderByok}`
            : `${modelLabel} · ${t.aiQuotaToday(used, limit)}`
        }
        className={`inline-flex items-center gap-1.5 rounded-full border font-mono text-xs font-semibold tabular-nums shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition ${
          compact ? "h-7 px-2 text-[11px]" : "h-8 px-2.5"
        } ${pillClasses}`}
      >
        {isPersonalKey ? (
          <>
            <KeyRound aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="font-sans text-[11px] font-semibold">
              {compact ? t.aiQuotaByokBadge : t.aiQuotaHeaderByok}
            </span>
          </>
        ) : (
          <>
            {tone === "danger" ? (
              <AlertTriangle
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 motion-safe:animate-pulse"
              />
            ) : (
              <Sparkles
                aria-hidden="true"
                className={`h-3.5 w-3.5 shrink-0 ${
                  tone === "warning" ? "text-warning" : "text-muted"
                }`}
              />
            )}
            <span>
              {used}/{limit}
            </span>
          </>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t.aiQuotaPopoverTitle}
          className="fixed right-3 top-14 z-50 w-[calc(100vw-1.5rem)] max-w-xs rounded-2xl border border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] p-4 text-ink shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:right-0 sm:top-full sm:mt-2.5 sm:w-80"
        >
          <WashiTape
            variant={tone === "byok" ? "mint" : tone === "danger" ? "pink" : "yellow"}
            className="-top-2 left-8 -rotate-1"
          />

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-display text-xl leading-none tracking-wide text-ink">
                {t.aiQuotaPopoverTitle}
              </p>
              <p className="mt-1 truncate text-xs font-medium text-muted">
                {t.aiQuotaActiveModelLabel(modelLabel)}
              </p>
              {usedFallbackModel && (
                <span className="mt-1 inline-flex items-center rounded-full border border-warning-line bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning">
                  {t.aiQuotaFallbackBadge}
                </span>
              )}
            </div>

            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                tone === "byok"
                  ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                  : tone === "danger"
                    ? "border-danger-line bg-danger-soft text-danger"
                    : tone === "warning"
                      ? "border-warning-line bg-warning-soft text-warning"
                      : "border-hl-yellow-line bg-surface text-ink"
              }`}
            >
              {isPersonalKey ? t.aiQuotaHeaderByok : `${used} / ${limit}`}
            </span>
          </div>

          {isPersonalKey ? (
            <p className="mt-3 rounded-xl border border-hl-mint-line bg-hl-mint/65 px-3 py-2 text-xs leading-relaxed text-hl-mint-ink">
              {t.aiQuotaByokPopoverNote}
            </p>
          ) : (
            <div className="mt-3 rounded-xl border border-line bg-surface/95 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-muted">{t.aiQuotaRemaining(remaining)}</span>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-subtle">
                  {percent}%
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-inset">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    tone === "danger"
                      ? "bg-danger"
                      : tone === "warning"
                        ? "bg-warning"
                        : "bg-success"
                  }`}
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] leading-snug text-subtle">{t.aiQuotaResetNote}</p>

              <p className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-snug text-muted">
                <Info aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 text-subtle" />
                <span>{t.aiQuotaInternalCounterNote}</span>
              </p>

              {tone === "danger" && (
                <p className="mt-2 rounded-lg border border-danger-line bg-danger-soft px-2.5 py-1.5 text-[11px] font-medium leading-snug text-danger">
                  {t.aiQuotaHighWarning}
                </p>
              )}
            </div>
          )}

          <div className="mt-3 space-y-2 border-t border-dashed border-line-strong/60 pt-3 text-xs">
            <div className="flex items-start gap-2">
              <Sparkles aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
              <p className="leading-snug text-muted">
                <span className="font-semibold text-ink">{t.aiQuotaUsesAiLabel}: </span>
                {t.aiQuotaUsesAiList}
              </p>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hl-mint-ink"
              />
              <p className="leading-snug text-muted">
                <span className="font-semibold text-ink">{t.aiQuotaFreeLabel}: </span>
                {t.aiQuotaFreeList}
              </p>
            </div>
          </div>

          <div className="mt-3 border-t border-dashed border-line-strong/60 pt-2.5">
            <Link
              href="/settings?tab=preferences"
              onClick={() => setOpen(false)}
              className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
            >
              <Settings aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t.aiQuotaOpenSettings}</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
