"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertTriangle, Bell, CheckCircle2, Coffee, Play, Timer, X } from "lucide-react";
import { WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { useStudyTools, type NotificationType } from "./StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";

const toastMeta: Record<
  NotificationType,
  {
    tape: "yellow" | "mint" | "sky" | "pink";
    badge: string;
    icon: typeof Timer;
  }
> = {
  pomodoro: {
    tape: "yellow",
    badge: "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink",
    icon: Timer,
  },
  document: {
    tape: "mint",
    badge: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
    icon: CheckCircle2,
  },
  quiz: {
    tape: "mint",
    badge: "border-hl-mint-line bg-hl-mint text-hl-mint-ink",
    icon: CheckCircle2,
  },
  reminder: {
    tape: "sky",
    badge: "border-hl-sky-line bg-hl-sky text-hl-sky-ink",
    icon: Bell,
  },
  warning: {
    tape: "pink",
    badge: "border-hl-pink-line bg-hl-pink text-hl-pink-ink",
    icon: AlertTriangle,
  },
};

export function NotificationToasts() {
  const pathname = usePathname();
  const { locale } = usePreferences();
  const copy = accountCopy[locale];
  const {
    activeToasts,
    dismissToast,
    markAsRead,
    startBreak,
    selectFocusPreset,
    startOrResume,
    durationMinutes,
  } = useStudyTools();

  if (activeToasts.length === 0) return null;

  const positionClass = pathname?.startsWith("/workspace/")
    ? "bottom-24 right-5"
    : "bottom-4 right-4";

  return (
    <div
      aria-live="polite"
      aria-label={copy.notificationsTitle}
      className={`no-print pointer-events-none fixed z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-3 ${positionClass}`}
    >
      {activeToasts.map((toast) => {
        const meta = toastMeta[toast.type] ?? toastMeta.reminder;
        const Icon = meta.icon;

        return (
          <div
            key={toast.id}
            role={toast.type === "warning" ? "alert" : "status"}
            className="paper-card pointer-events-auto relative px-4 pb-3.5 pt-4 shadow-[var(--sk-paper-shadow-lift)]"
          >
            <WashiTape variant={meta.tape} className="-top-2 left-6 -rotate-1" />

            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${meta.badge}`}
              >
                <Icon className="h-4 w-4" />
              </span>

              <div className="min-w-0 flex-1">
                <p className="font-display text-lg leading-tight tracking-wide text-ink">
                  {toast.title}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{toast.message}</p>

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  {toast.pomodoroAction === "start_break" && (
                    <button
                      type="button"
                      onClick={() => {
                        startBreak();
                        markAsRead(toast.id);
                        dismissToast(toast.id);
                      }}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-hl-mint-line bg-hl-mint px-3 py-1 text-xs font-semibold text-hl-mint-ink transition hover:opacity-90"
                    >
                      <Coffee aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{copy.timerStartBreakAction}</span>
                    </button>
                  )}

                  {toast.pomodoroAction === "back_to_study" && (
                    <button
                      type="button"
                      onClick={() => {
                        selectFocusPreset(durationMinutes === 5 ? 25 : durationMinutes);
                        startOrResume();
                        markAsRead(toast.id);
                        dismissToast(toast.id);
                      }}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-xl bg-primary px-3 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                    >
                      <Play aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{copy.timerBackToStudyAction}</span>
                    </button>
                  )}

                  {toast.href && (
                    <Link
                      href={toast.href}
                      onClick={() => {
                        markAsRead(toast.id);
                        dismissToast(toast.id);
                      }}
                      className="inline-flex min-h-7 items-center rounded-lg border border-line-strong bg-paper-alt px-2.5 py-1 text-xs font-semibold text-accent transition hover:bg-accent-soft"
                    >
                      {copy.openItem} →
                    </Link>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  markAsRead(toast.id);
                  dismissToast(toast.id);
                }}
                aria-label={copy.dismissNotification}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
