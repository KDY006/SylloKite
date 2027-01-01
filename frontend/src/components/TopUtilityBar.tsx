"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  CheckCheck,
  Clock,
  Coffee,
  HelpCircle,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import {
  FOCUS_PRESETS,
  useStudyTools,
  type NotificationType,
} from "./StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";

function formatClock(nowMs: number | null): string {
  if (nowMs === null) return "--:--";
  const d = new Date(nowMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatShortTime(iso: string, locale: "en" | "vi"): string {
  try {
    return new Date(iso).toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

const notifRowTone: Record<
  NotificationType,
  { border: string; dot: string; badge: string }
> = {
  pomodoro: {
    border: "border-l-hl-yellow-line",
    dot: "bg-hl-yellow-line",
    badge: "bg-hl-yellow/75 text-hl-yellow-ink",
  },
  document: {
    border: "border-l-hl-mint-line",
    dot: "bg-hl-mint-line",
    badge: "bg-hl-mint/75 text-hl-mint-ink",
  },
  quiz: {
    border: "border-l-hl-mint-line",
    dot: "bg-hl-mint-line",
    badge: "bg-hl-mint/75 text-hl-mint-ink",
  },
  reminder: {
    border: "border-l-hl-sky-line",
    dot: "bg-hl-sky-line",
    badge: "bg-hl-sky/75 text-hl-sky-ink",
  },
  warning: {
    border: "border-l-hl-sky-line",
    dot: "bg-hl-sky-line",
    badge: "bg-hl-sky/75 text-hl-sky-ink",
  },
};

export function TopUtilityBar({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const { locale, theme, setTheme, t } = usePreferences();
  const copy = accountCopy[locale];
  const isWorkspaceRoute = pathname?.startsWith("/workspace/") ?? false;
  const isGuideRoute = pathname === "/guide";
  const {
    nowMs,
    timerMode,
    timerStatus,
    durationMinutes,
    remainingMs,
    todayFocusMinutes,
    dailyGoalMinutes,
    soundEnabled,
    selectFocusPreset,
    startBreak,
    startOrResume,
    pauseTimer,
    resetTimer,
    setSoundEnabled,
    notifications,
    unreadCount,
    markAsRead,
    markAllRead,
    clearNotifications,
  } = useStudyTools();

  const [openPanel, setOpenPanel] = useState<"timer" | "bell" | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openPanel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenPanel(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenPanel(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openPanel]);

  const isRunning = timerStatus === "running";
  const isPaused = timerStatus === "paused";
  const isTimerActive = isRunning || isPaused;
  const goalPct = Math.min(100, Math.round((todayFocusMinutes / Math.max(1, dailyGoalMinutes)) * 100));
  const goalDone = todayFocusMinutes >= dailyGoalMinutes;

  const pillClasses = isTimerActive
    ? timerMode === "break"
      ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
      : "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
    : "border-line bg-surface text-ink hover:border-line-strong hover:bg-paper-alt";

  const iconBtnSize = compact ? "h-8 w-8" : "h-9 w-9";

  return (
    <div ref={containerRef} className="no-print relative flex shrink-0 items-center gap-1 sm:gap-1.5">
      {/* 1. Clock / Pomodoro Pill */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === "timer" ? null : "timer"))}
          aria-expanded={openPanel === "timer"}
          aria-haspopup="dialog"
          aria-label={copy.timerTitle}
          className={`inline-flex items-center gap-1.5 rounded-full border font-mono text-xs font-semibold tabular-nums shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition ${
            compact ? "h-8 px-2 sm:px-2.5" : "h-9 px-3"
          } ${pillClasses}`}
        >
          {isTimerActive ? (
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                timerMode === "break" ? "bg-hl-mint-ink" : "bg-hl-yellow-ink"
              } ${isRunning ? "motion-safe:animate-pulse" : "opacity-60"}`}
            />
          ) : (
            <Clock aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
          )}
          <span>{isTimerActive ? formatCountdown(remainingMs) : formatClock(nowMs)}</span>
        </button>

        {openPanel === "timer" && (
          <div
            role="dialog"
            aria-label={copy.timerTitle}
            className="fixed right-3 top-14 z-50 w-[calc(100vw-1.5rem)] max-w-xs rounded-2xl border border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] p-4 text-ink shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:right-0 sm:top-full sm:mt-2.5 sm:w-80"
          >
            <WashiTape
              variant={timerMode === "break" ? "mint" : "yellow"}
              className="-top-2 left-8 -rotate-1"
            />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display text-xl leading-none tracking-wide text-ink">
                  {copy.timerTitle}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    timerMode === "break"
                      ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                      : "border-hl-yellow-line bg-surface/80 text-hl-yellow-ink"
                  }`}
                >
                  {timerMode === "break" ? copy.timerBreakMode : copy.timerFocusMode}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSoundEnabled(!soundEnabled)}
                aria-label={soundEnabled ? copy.timerSoundOn : copy.timerSoundOff}
                title={soundEnabled ? copy.timerSoundOn : copy.timerSoundOff}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line/70 bg-surface/80 text-muted transition hover:text-ink"
              >
                {soundEnabled ? (
                  <Volume2 aria-hidden="true" className="h-4 w-4 text-accent" />
                ) : (
                  <VolumeX aria-hidden="true" className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Large Countdown Readout */}
            <div className="mt-3 rounded-xl border border-line bg-surface/90 py-3 text-center">
              <p className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-ink">
                {formatCountdown(remainingMs)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-subtle">
                {formatClock(nowMs)}
              </p>
            </div>

            {/* Focus Preset Chips + 5m Break */}
            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {FOCUS_PRESETS.map((minutes) => {
                const selected = timerMode === "focus" && durationMinutes === minutes;
                return (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => selectFocusPreset(minutes)}
                    className={`min-h-8 rounded-lg border font-mono text-xs font-semibold tabular-nums transition ${
                      selected
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-surface/80 text-muted hover:bg-surface hover:text-ink"
                    }`}
                  >
                    {copy.timerMinutesShort(minutes)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={startBreak}
              className={`mt-2 flex min-h-8 w-full items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition ${
                timerMode === "break"
                  ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
                  : "border-line bg-surface/80 text-muted hover:border-hl-mint-line hover:bg-hl-mint/60 hover:text-hl-mint-ink"
              }`}
            >
              <Coffee aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{copy.timerBreakPreset}</span>
            </button>

            {/* Primary Controls */}
            <div className="mt-3 flex items-center gap-2">
              {isRunning ? (
                <button
                  type="button"
                  onClick={pauseTimer}
                  className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                >
                  <Pause aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{copy.timerPause}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startOrResume}
                  className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                >
                  <Play aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{isPaused ? copy.timerResume : copy.timerStart}</span>
                </button>
              )}

              <button
                type="button"
                onClick={resetTimer}
                aria-label={copy.timerReset}
                title={copy.timerReset}
                className="inline-flex h-9 items-center justify-center gap-1 rounded-xl border border-line-strong bg-surface px-3 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
              >
                <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{copy.timerReset}</span>
              </button>
            </div>

            {/* Today's Study Goal Progress */}
            <div className="mt-3.5 border-t border-dashed border-line-strong/60 pt-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-muted">{copy.timerTodayProgress}</span>
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {copy.timerMinutesProgress(todayFocusMinutes, dailyGoalMinutes)}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface/90 ring-1 ring-line">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    goalDone ? "bg-hl-mint-line" : "bg-hl-yellow-line"
                  }`}
                  style={{ width: `${goalPct}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 2. Notification Bell Button */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpenPanel((p) => (p === "bell" ? null : "bell"))}
          aria-expanded={openPanel === "bell"}
          aria-haspopup="dialog"
          aria-label={
            unreadCount > 0
              ? copy.notificationsUnreadLabel(unreadCount)
              : copy.notificationsTitle
          }
          className={`relative inline-flex ${iconBtnSize} items-center justify-center rounded-full border border-line bg-surface text-muted shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition hover:border-line-strong hover:bg-paper-alt hover:text-ink`}
        >
          <Bell aria-hidden="true" className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-surface bg-hl-pink-ink px-1 font-mono text-[10px] font-bold leading-none text-surface">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        {openPanel === "bell" && (
          <div
            role="dialog"
            aria-label={copy.notificationsTitle}
            className="fixed right-3 top-14 z-50 w-[calc(100vw-1.5rem)] max-w-xs rounded-2xl border border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] p-3.5 text-ink shadow-[var(--sk-paper-shadow-lift)] sm:absolute sm:right-0 sm:top-full sm:mt-2.5 sm:w-80"
          >
            <WashiTape variant="sky" className="-top-2 right-8 rotate-1" />

            <div className="flex items-center justify-between gap-2 pb-2">
              <h2 className="font-display text-xl leading-none tracking-wide text-ink">
                {copy.notificationsTitle}
              </h2>
              {notifications.length > 0 && (
                <div className="flex items-center gap-1">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      title={copy.notificationsMarkAllRead}
                      aria-label={copy.notificationsMarkAllRead}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface/85 px-2 text-[11px] font-medium text-muted transition hover:text-ink"
                    >
                      <CheckCheck aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearNotifications}
                    title={copy.notificationsClearAll}
                    aria-label={copy.notificationsClearAll}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface/85 px-2 text-[11px] font-medium text-muted transition hover:text-danger"
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line-strong/60 bg-surface/70 px-4 py-6 text-center text-xs text-muted">
                {copy.notificationsEmpty}
              </div>
            ) : (
              <>
                <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5">
                  {notifications.map((item) => {
                    const tone = notifRowTone[item.type] ?? notifRowTone.reminder;
                    const rowInner = (
                      <div
                        className={`flex items-start gap-2.5 rounded-xl border border-line border-l-4 bg-surface/95 px-3 py-2.5 text-left transition hover:bg-surface ${tone.border} ${
                          item.read ? "opacity-80" : ""
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            item.read ? "bg-line-strong/60" : tone.dot
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-ink">{item.title}</p>
                            <span className="shrink-0 font-mono text-[10px] tabular-nums text-subtle">
                              {formatShortTime(item.createdAt, locale)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-snug text-muted">{item.message}</p>
                        </div>
                      </div>
                    );

                    return (
                      <li key={item.id}>
                        {item.href ? (
                          <Link
                            href={item.href}
                            onClick={() => {
                              markAsRead(item.id);
                              setOpenPanel(null);
                            }}
                            className="block"
                          >
                            {rowInner}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            onClick={() => markAsRead(item.id)}
                            className="block w-full"
                          >
                            {rowInner}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-dashed border-line-strong/60 pt-2 text-[11px]">
                  <button
                    type="button"
                    onClick={markAllRead}
                    disabled={unreadCount === 0}
                    className="font-semibold text-accent transition hover:underline disabled:cursor-default disabled:opacity-45"
                  >
                    {copy.notificationsMarkAllRead}
                  </button>
                  <button
                    type="button"
                    onClick={clearNotifications}
                    className="font-medium text-muted transition hover:text-danger"
                  >
                    {copy.notificationsClearAll}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 3. Light / Dark Theme Toggle */}
      <button
        type="button"
        onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
        aria-label={t.appearance}
        aria-pressed={theme === "dark"}
        title={theme === "dark" ? t.dark : t.light}
        className={`inline-flex ${iconBtnSize} items-center justify-center rounded-full border border-line bg-surface text-muted shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition hover:border-line-strong hover:bg-paper-alt hover:text-ink`}
      >
        {theme === "dark" ? (
          <Sun aria-hidden="true" className="h-4 w-4 text-hl-yellow-ink" />
        ) : (
          <Moon aria-hidden="true" className="h-4 w-4" />
        )}
      </button>

      {/* 4. User Guide (?) Button — opens in new tab inside /workspace/* */}
      {isWorkspaceRoute ? (
        <a
          href="/guide"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={copy.userGuideNewTab}
          title={copy.userGuideNewTab}
          className={`inline-flex ${iconBtnSize} items-center justify-center rounded-full border border-line bg-surface text-muted shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition hover:border-hl-sky-line hover:bg-hl-sky/50 hover:text-hl-sky-ink`}
        >
          <HelpCircle aria-hidden="true" className="h-4 w-4" />
        </a>
      ) : (
        <Link
          href="/guide"
          aria-label={copy.userGuide}
          aria-current={isGuideRoute ? "page" : undefined}
          title={copy.userGuide}
          className={`inline-flex ${iconBtnSize} items-center justify-center rounded-full border shadow-[1px_2px_6px_rgba(43,43,43,0.06)] transition ${
            isGuideRoute
              ? "border-hl-sky-line bg-hl-sky text-hl-sky-ink ring-2 ring-hl-sky-line/40"
              : "border-line bg-surface text-muted hover:border-hl-sky-line hover:bg-hl-sky/50 hover:text-hl-sky-ink"
          }`}
        >
          <HelpCircle aria-hidden="true" className="h-4 w-4" />
        </Link>
      )}
    </div>
  );
}
