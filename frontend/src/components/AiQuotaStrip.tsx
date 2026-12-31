"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import { AI_USED_EVENT, fetchAiQuota } from "@/lib/api";
import { formatAiModelName } from "@/lib/messages";
import type { AiQuotaStatus } from "@/lib/types";

export function AiQuotaStrip({
  enabled = true,
  className = "border-t border-dashed border-line bg-paper-alt/90 px-3.5 py-2",
}: {
  enabled?: boolean;
  className?: string;
}) {
  const { t } = usePreferences();
  const [aiQuota, setAiQuota] = useState<AiQuotaStatus | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    const loadQuota = () => {
      fetchAiQuota()
        .then((data) => {
          if (active) setAiQuota(data);
        })
        .catch(() => {
          // Quota display is best-effort
        });
    };

    loadQuota();
    window.addEventListener(AI_USED_EVENT, loadQuota);
    return () => {
      active = false;
      window.removeEventListener(AI_USED_EVENT, loadQuota);
    };
  }, [enabled]);

  if (!enabled || !aiQuota) return null;

  const quotaRatio = aiQuota.rpd_limit > 0 ? aiQuota.rpd_used / aiQuota.rpd_limit : 0;
  const quotaPercent = Math.min(100, Math.max(0, Math.round(quotaRatio * 100)));
  const quotaTone = quotaRatio > 0.9 ? "danger" : quotaRatio >= 0.7 ? "warning" : "mint";

  return (
    <div aria-label={t.aiQuotaAriaLabel} className={className}>
      {aiQuota.is_byok ? (
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex shrink-0 items-center rounded-full border border-hl-mint-line bg-hl-mint px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide text-hl-mint-ink">
              {t.aiQuotaByokBadge}
            </span>
            <span className="truncate font-medium text-ink">
              {formatAiModelName(aiQuota.model)}
            </span>
          </div>
          <span className="shrink-0 text-subtle">{t.aiQuotaByokHint}</span>
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px]">
            <span className="min-w-0 truncate font-medium text-muted">
              <span className="text-ink">{formatAiModelName(aiQuota.model)}</span>
              <span aria-hidden="true"> · </span>
              <span
                className={`font-mono tabular-nums ${
                  quotaTone === "danger"
                    ? "font-semibold text-danger"
                    : quotaTone === "warning"
                      ? "font-semibold text-warning"
                      : "text-muted"
                }`}
              >
                {t.aiQuotaToday(aiQuota.rpd_used, aiQuota.rpd_limit)}
              </span>
            </span>

            {quotaTone === "danger" && (
              <Link
                href="/settings"
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-danger-line bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger transition hover:opacity-90"
              >
                <KeyRound aria-hidden="true" className="h-2.5 w-2.5" />
                <span>{t.aiQuotaAddKey}</span>
              </Link>
            )}
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-inset">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                quotaTone === "danger"
                  ? "bg-danger"
                  : quotaTone === "warning"
                    ? "bg-warning"
                    : "bg-success"
              }`}
              style={{ width: `${quotaPercent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
