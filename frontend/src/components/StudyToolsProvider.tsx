"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useAccountId } from "./AccountNav";
import { NotificationToasts } from "./NotificationToasts";
import { usePreferences } from "./Preferences";
import { accountCopy } from "@/lib/account-copy";

export type NotificationType = "pomodoro" | "document" | "quiz" | "reminder" | "warning";

export interface StudyNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  href?: string;
  read: boolean;
  createdAt: string;
  pomodoroAction?: "start_break" | "back_to_study";
}

export type TimerMode = "focus" | "break";
export type TimerStatus = "idle" | "running" | "paused";
export type AlarmSoundId = "chime" | "melody" | "classic";

interface PersistedTimer {
  mode: TimerMode;
  status: TimerStatus;
  durationMinutes: number;
  endTime: number | null;
  remainingMs: number;
}

interface DailyFocusRecord {
  date: string;
  minutes: number;
  goalNotified: boolean;
}

interface PersistedStudyToolsState {
  notifications: StudyNotification[];
  soundEnabled: boolean;
  alarmSound: AlarmSoundId;
  dailyGoalMinutes: number;
  dailyFocus: DailyFocusRecord;
  focusHistory: Record<string, number>;
  timer: PersistedTimer;
}

export const FOCUS_PRESETS = [5, 10, 15, 25, 30, 45] as const;
export const DAILY_GOAL_PRESETS = [15, 30, 45, 60, 90, 120] as const;
export const ALARM_SOUND_IDS: readonly AlarmSoundId[] = ["chime", "melody", "classic"];
export const BREAK_MINUTES = 5;

const STORAGE_KEY = "syllokite_study_tools_v1";
const MAX_NOTIFICATIONS = 30;
const MAX_FOCUS_HISTORY_DAYS = 30;
const AUTO_DISMISS_MS = 5000;
const ALARM_FULL_DURATION_MS = 15_000;
const ALARM_PREVIEW_DURATION_MS = 4_800;

function pruneFocusHistory(
  raw: Record<string, number>,
  todayKey: string,
  todayMinutes: number,
): Record<string, number> {
  const entries = new Map<string, number>();
  for (const [k, v] of Object.entries(raw)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v) && v > 0) {
      entries.set(k, Math.min(1440, Math.round(v)));
    }
  }
  if (todayMinutes > 0) {
    entries.set(todayKey, Math.min(1440, Math.round(todayMinutes)));
  }
  const sortedKeys = Array.from(entries.keys()).sort().slice(-MAX_FOCUS_HISTORY_DAYS);
  const out: Record<string, number> = {};
  for (const k of sortedKeys) {
    const val = entries.get(k);
    if (val) out[k] = val;
  }
  return out;
}

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const SERVER_SNAPSHOT: PersistedStudyToolsState = {
  notifications: [],
  soundEnabled: true,
  alarmSound: "chime",
  dailyGoalMinutes: 30,
  dailyFocus: {
    date: "1970-01-01",
    minutes: 0,
    goalNotified: false,
  },
  focusHistory: {},
  timer: {
    mode: "focus",
    status: "idle",
    durationMinutes: 25,
    endTime: null,
    remainingMs: 25 * 60_000,
  },
};

function sanitizeState(raw: unknown): PersistedStudyToolsState {
  const today = getTodayKey();
  const fallback: PersistedStudyToolsState = {
    ...SERVER_SNAPSHOT,
    dailyFocus: { date: today, minutes: 0, goalNotified: false },
  };
  if (!raw || typeof raw !== "object") return fallback;
  const obj = raw as Partial<PersistedStudyToolsState>;

  const notifications: StudyNotification[] = Array.isArray(obj.notifications)
    ? obj.notifications
        .filter(
          (item): item is StudyNotification =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof item.id === "string" &&
            typeof item.title === "string" &&
            typeof item.message === "string",
        )
        .slice(0, MAX_NOTIFICATIONS)
    : [];

  const soundEnabled = typeof obj.soundEnabled === "boolean" ? obj.soundEnabled : true;
  const alarmSound: AlarmSoundId =
    obj.alarmSound === "chime" || obj.alarmSound === "melody" || obj.alarmSound === "classic"
      ? obj.alarmSound
      : "chime";
  const rawGoal = Number(obj.dailyGoalMinutes);
  const dailyGoalMinutes =
    Number.isFinite(rawGoal) && rawGoal >= 5 && rawGoal <= 480 ? Math.round(rawGoal) : 30;

  const rawDaily = obj.dailyFocus;
  const dailyFocus: DailyFocusRecord =
    rawDaily && rawDaily.date === today && Number.isFinite(rawDaily.minutes)
      ? {
          date: today,
          minutes: Math.max(0, Math.round(rawDaily.minutes)),
          goalNotified: Boolean(rawDaily.goalNotified),
        }
      : { date: today, minutes: 0, goalNotified: false };

  const rawTimer = obj.timer;
  const mode: TimerMode = rawTimer?.mode === "break" ? "break" : "focus";
  const status: TimerStatus =
    rawTimer?.status === "running" || rawTimer?.status === "paused" ? rawTimer.status : "idle";
  const durationMinutes =
    rawTimer && Number.isFinite(rawTimer.durationMinutes) && rawTimer.durationMinutes > 0
      ? Math.round(rawTimer.durationMinutes)
      : mode === "break"
        ? BREAK_MINUTES
        : 25;
  const endTime =
    status === "running" && rawTimer && typeof rawTimer.endTime === "number"
      ? rawTimer.endTime
      : null;
  const remainingMs =
    rawTimer && typeof rawTimer.remainingMs === "number" && rawTimer.remainingMs >= 0
      ? rawTimer.remainingMs
      : durationMinutes * 60_000;

  const rawFocusHistory =
    obj.focusHistory && typeof obj.focusHistory === "object"
      ? (obj.focusHistory as Record<string, number>)
      : {};
  const focusHistory = pruneFocusHistory(rawFocusHistory, today, dailyFocus.minutes);

  return {
    notifications,
    soundEnabled,
    alarmSound,
    dailyGoalMinutes,
    dailyFocus,
    focusHistory,
    timer: {
      mode,
      status: status === "running" && endTime === null ? "idle" : status,
      durationMinutes,
      endTime,
      remainingMs,
    },
  };
}

let clientSnapshot: PersistedStudyToolsState | null = null;
const storeListeners = new Set<() => void>();

function readClientSnapshot(): PersistedStudyToolsState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  if (clientSnapshot) {
    const today = getTodayKey();
    if (clientSnapshot.dailyFocus.date !== today) {
      clientSnapshot = {
        ...clientSnapshot,
        dailyFocus: { date: today, minutes: 0, goalNotified: false },
      };
    }
    return clientSnapshot;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    clientSnapshot = stored ? sanitizeState(JSON.parse(stored)) : sanitizeState(null);
  } catch {
    clientSnapshot = sanitizeState(null);
  }
  return clientSnapshot;
}

function updateStore(
  updater: (prev: PersistedStudyToolsState) => PersistedStudyToolsState,
): PersistedStudyToolsState {
  const prev = readClientSnapshot();
  const next = updater(prev);
  clientSnapshot = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  for (const listener of storeListeners) listener();
  return next;
}

function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    try {
      clientSnapshot = event.newValue
        ? sanitizeState(JSON.parse(event.newValue))
        : sanitizeState(null);
    } catch {
      clientSnapshot = sanitizeState(null);
    }
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    storeListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

interface ActiveAlarmHandle {
  stop: () => void;
}

function scheduleNote(
  ctx: AudioContext,
  destination: AudioNode,
  opts: {
    freq: number;
    startTime: number;
    duration: number;
    peakGain: number;
    type?: OscillatorType;
    attack?: number;
    overtoneRatio?: number;
    overtoneGain?: number;
    lowpassHz?: number;
  },
) {
  const {
    freq,
    startTime,
    duration,
    peakGain,
    type = "sine",
    attack = 0.018,
    overtoneRatio,
    overtoneGain = 0.22,
    lowpassHz,
  } = opts;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startTime);
  env.gain.linearRampToValueAtTime(peakGain, startTime + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  let target: AudioNode = destination;
  if (lowpassHz) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(lowpassHz, startTime);
    filter.connect(destination);
    target = filter;
  }
  env.connect(target);

  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  osc.connect(env);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.03);

  if (overtoneRatio) {
    const overtone = ctx.createOscillator();
    const overtoneEnv = ctx.createGain();
    overtone.type = "sine";
    overtone.frequency.setValueAtTime(freq * overtoneRatio, startTime);
    overtoneEnv.gain.setValueAtTime(0.0001, startTime);
    overtoneEnv.gain.linearRampToValueAtTime(peakGain * overtoneGain, startTime + attack);
    overtoneEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.72);
    overtone.connect(overtoneEnv);
    overtoneEnv.connect(target);
    overtone.start(startTime);
    overtone.stop(startTime + duration + 0.03);
  }
}

function scheduleAlarmCycle(
  ctx: AudioContext,
  master: GainNode,
  sound: AlarmSoundId,
  cycleStart: number,
): number {
  if (sound === "chime") {
    // Gentle Cmaj9 wind-chime arpeggio (~2.5s cycle)
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((freq, idx) => {
      scheduleNote(ctx, master, {
        freq,
        startTime: cycleStart + idx * 0.21,
        duration: 1.45,
        peakGain: 0.14,
        type: "sine",
        attack: 0.025,
        overtoneRatio: 2,
        overtoneGain: 0.2,
      });
    });
    return 2.55;
  }

  if (sound === "melody") {
    // Warm Lo-fi marimba / electric-piano motif (~2.6s cycle)
    const sequence: Array<[number, number, number]> = [
      [349.23, 0.0, 0.55], // F4
      [440.0, 0.34, 0.55], // A4
      [523.25, 0.68, 0.6], // C5
      [659.25, 1.02, 0.75], // E5
      [587.33, 1.46, 0.55], // D5
      [523.25, 1.82, 0.85], // C5
    ];
    for (const [freq, offset, dur] of sequence) {
      scheduleNote(ctx, master, {
        freq,
        startTime: cycleStart + offset,
        duration: dur,
        peakGain: 0.17,
        type: "triangle",
        attack: 0.015,
        overtoneRatio: 2,
        overtoneGain: 0.15,
        lowpassHz: 1450,
      });
    }
    return 2.75;
  }

  // Classic clear double-pulse alarm bell (~1.5s cycle)
  const pulses = [0.0, 0.22, 0.44];
  for (const offset of pulses) {
    scheduleNote(ctx, master, {
      freq: 880,
      startTime: cycleStart + offset,
      duration: 0.16,
      peakGain: 0.16,
      type: "triangle",
      attack: 0.008,
      overtoneRatio: 1.5,
      overtoneGain: 0.28,
      lowpassHz: 2600,
    });
  }
  return 1.45;
}

function startSynthesizedAlarm(
  sound: AlarmSoundId,
  durationMs: number,
  onEnded: () => void,
): ActiveAlarmHandle | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }

    const master = ctx.createGain();
    const startAt = ctx.currentTime + 0.04;
    const totalSec = durationMs / 1000;
    master.gain.setValueAtTime(0.001, startAt);
    master.gain.linearRampToValueAtTime(0.95, startAt + 0.08);
    // Gentle fade-out at the end of the alarm duration
    const fadeStart = startAt + Math.max(0.2, totalSec - 0.55);
    master.gain.setValueAtTime(0.95, fadeStart);
    master.gain.exponentialRampToValueAtTime(0.0001, startAt + totalSec);
    master.connect(ctx.destination);

    let cursor = startAt;
    const limit = startAt + totalSec - 0.18;
    while (cursor < limit) {
      const cycleLen = scheduleAlarmCycle(ctx, master, sound, cursor);
      cursor += cycleLen;
    }

    let stopped = false;
    const endTimer = window.setTimeout(() => {
      if (stopped) return;
      stopped = true;
      void ctx.close().catch(() => {});
      onEnded();
    }, durationMs + 120);

    return {
      stop: () => {
        if (stopped) return;
        stopped = true;
        window.clearTimeout(endTimer);
        try {
          const now = ctx.currentTime;
          master.gain.cancelScheduledValues(now);
          master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
          master.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
        } catch {
          // Ignore gain ramp errors on closing context
        }
        window.setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 70);
      },
    };
  } catch {
    return null;
  }
}

function sendBrowserNotification(title: string, body: string) {
  if (typeof window === "undefined" || typeof Notification === "undefined") return;
  if (Notification.permission !== "granted") return;
  try {
    new Notification(title, {
      body,
      icon: "/logo.svg",
    });
  } catch {
    // Ignore browser notification errors
  }
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `n_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface AddNotificationInput {
  type: NotificationType;
  title: string;
  message: string;
  href?: string;
  pomodoroAction?: "start_break" | "back_to_study";
  showToast?: boolean;
}

export interface StudyToolsContextValue {
  // Clock & Pomodoro
  nowMs: number | null;
  timerMode: TimerMode;
  timerStatus: TimerStatus;
  durationMinutes: number;
  remainingMs: number;
  todayFocusMinutes: number;
  dailyGoalMinutes: number;
  focusHistory: Record<string, number>;
  soundEnabled: boolean;
  alarmSound: AlarmSoundId;
  isAlarmPlaying: boolean;
  previewingSound: AlarmSoundId | null;
  selectFocusPreset: (minutes: number) => void;
  startBreak: () => void;
  startOrResume: () => void;
  pauseTimer: () => void;
  resetTimer: () => void;
  setSoundEnabled: (enabled: boolean) => void;
  setAlarmSound: (sound: AlarmSoundId) => void;
  setDailyGoalMinutes: (minutes: number) => void;
  previewAlarm: (sound: AlarmSoundId) => void;
  stopAlarm: () => void;

  // Notifications & Toasts
  notifications: StudyNotification[];
  unreadCount: number;
  activeToasts: StudyNotification[];
  addNotification: (input: AddNotificationInput) => string;
  markAsRead: (id: string) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
  dismissToast: (id: string) => void;
}

const StudyToolsContext = createContext<StudyToolsContextValue | null>(null);

export function StudyToolsProvider({ children }: { children: ReactNode }) {
  const accountId = useAccountId();
  const { locale } = usePreferences();
  const copyRef = useRef(accountCopy[locale]);
  useEffect(() => {
    copyRef.current = accountCopy[locale];
  }, [locale]);

  const store = useSyncExternalStore(
    subscribeStore,
    readClientSnapshot,
    () => SERVER_SNAPSHOT,
  );

  const [nowMs, setNowMs] = useState<number | null>(null);
  const [activeToasts, setActiveToasts] = useState<StudyNotification[]>([]);
  const [isAlarmPlaying, setIsAlarmPlaying] = useState(false);
  const [previewingSound, setPreviewingSound] = useState<AlarmSoundId | null>(null);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const alarmHandleRef = useRef<ActiveAlarmHandle | null>(null);
  const requestedPermRef = useRef(false);

  const stopAlarm = useCallback(() => {
    const handle = alarmHandleRef.current;
    alarmHandleRef.current = null;
    if (handle) {
      handle.stop();
    }
    setIsAlarmPlaying(false);
    setPreviewingSound(null);
  }, []);

  const triggerAlarm = useCallback(
    (sound: AlarmSoundId, durationMs: number, isPreview: boolean) => {
      const existing = alarmHandleRef.current;
      alarmHandleRef.current = null;
      if (existing) {
        existing.stop();
      }
      const handle = startSynthesizedAlarm(sound, durationMs, () => {
        if (alarmHandleRef.current === handle) {
          alarmHandleRef.current = null;
          setIsAlarmPlaying(false);
          setPreviewingSound(null);
        }
      });
      if (handle) {
        alarmHandleRef.current = handle;
        setIsAlarmPlaying(true);
        setPreviewingSound(isPreview ? sound : null);
      } else {
        setIsAlarmPlaying(false);
        setPreviewingSound(null);
      }
    },
    [],
  );

  const previewAlarm = useCallback(
    (sound: AlarmSoundId) => {
      if (previewingSound === sound && isAlarmPlaying) {
        stopAlarm();
        return;
      }
      triggerAlarm(sound, ALARM_PREVIEW_DURATION_MS, true);
    },
    [isAlarmPlaying, previewingSound, stopAlarm, triggerAlarm],
  );

  const dismissToast = useCallback((id: string) => {
    const existing = toastTimersRef.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      toastTimersRef.current.delete(id);
    }
    setActiveToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const addNotification = useCallback(
    (input: AddNotificationInput): string => {
      const entry: StudyNotification = {
        id: makeId(),
        type: input.type,
        title: input.title,
        message: input.message,
        href: input.href,
        read: false,
        createdAt: new Date().toISOString(),
        pomodoroAction: input.pomodoroAction,
      };

      updateStore((prev) => ({
        ...prev,
        notifications: [entry, ...prev.notifications].slice(0, MAX_NOTIFICATIONS),
      }));

      if (input.showToast !== false) {
        setActiveToasts((prev) => [entry, ...prev].slice(0, 4));
        if (!entry.pomodoroAction) {
          const timerId = window.setTimeout(() => {
            toastTimersRef.current.delete(entry.id);
            setActiveToasts((prev) => prev.filter((item) => item.id !== entry.id));
          }, AUTO_DISMISS_MS);
          toastTimersRef.current.set(entry.id, timerId);
        }
      }
      return entry.id;
    },
    [],
  );

  const markAsRead = useCallback((id: string) => {
    updateStore((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllRead = useCallback(() => {
    updateStore((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.read ? n : { ...n, read: true })),
    }));
  }, []);

  const clearNotifications = useCallback(() => {
    updateStore((prev) => ({ ...prev, notifications: [] }));
  }, []);

  const maybeRequestNotificationPermission = useCallback(() => {
    if (requestedPermRef.current) return;
    if (typeof window === "undefined" || typeof Notification === "undefined") return;
    if (Notification.permission !== "default") {
      requestedPermRef.current = true;
      return;
    }
    requestedPermRef.current = true;
    try {
      void Notification.requestPermission().catch(() => {});
    } catch {
      // Ignore browsers that reject programmatic requests
    }
  }, []);

  const completeRunningTimer = useCallback(() => {
    const current = readClientSnapshot();
    if (current.timer.status !== "running") return;

    const finishedMode = current.timer.mode;
    const finishedMinutes = current.timer.durationMinutes;
    const soundOn = current.soundEnabled;
    const today = getTodayKey();
    const prevDaily =
      current.dailyFocus.date === today
        ? current.dailyFocus
        : { date: today, minutes: 0, goalNotified: false };

    const nextMinutes =
      finishedMode === "focus" ? prevDaily.minutes + finishedMinutes : prevDaily.minutes;
    const justHitGoal =
      finishedMode === "focus" &&
      !prevDaily.goalNotified &&
      nextMinutes >= current.dailyGoalMinutes;

    updateStore((prev) => ({
      ...prev,
      dailyFocus: {
        date: today,
        minutes: nextMinutes,
        goalNotified: prevDaily.goalNotified || justHitGoal,
      },
      focusHistory: pruneFocusHistory(prev.focusHistory ?? {}, today, nextMinutes),
      timer: {
        ...prev.timer,
        status: "idle",
        endTime: null,
        remainingMs: prev.timer.durationMinutes * 60_000,
      },
    }));

    if (soundOn) {
      triggerAlarm(current.alarmSound, ALARM_FULL_DURATION_MS, false);
    }

    const c = copyRef.current;
    if (finishedMode === "focus") {
      const title = c.timerFocusDoneTitle;
      const body = c.timerFocusDoneBody(finishedMinutes);
      addNotification({
        type: "pomodoro",
        title,
        message: body,
        pomodoroAction: "start_break",
      });
      sendBrowserNotification(title, body);

      if (justHitGoal) {
        const goalTitle = c.timerGoalReachedTitle;
        const goalBody = c.timerGoalReachedBody(current.dailyGoalMinutes);
        addNotification({
          type: "pomodoro",
          title: goalTitle,
          message: goalBody,
        });
        sendBrowserNotification(goalTitle, goalBody);
      }
    } else {
      const title = c.timerBreakDoneTitle;
      const body = c.timerBreakDoneBody;
      addNotification({
        type: "pomodoro",
        title,
        message: body,
        pomodoroAction: "back_to_study",
      });
      sendBrowserNotification(title, body);
    }
  }, [addNotification, triggerAlarm]);

  // 500ms clock & timestamp-based countdown tick + tab visibility sync
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      setNowMs(now);
      const snap = readClientSnapshot();
      if (snap.timer.status === "running" && snap.timer.endTime !== null && now >= snap.timer.endTime) {
        completeRunningTimer();
      }
    };

    const initialTimer = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [completeRunningTimer]);

  // Clean up any pending auto-dismiss timers and active audio on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const tId of timers.values()) window.clearTimeout(tId);
      timers.clear();
      const handle = alarmHandleRef.current;
      alarmHandleRef.current = null;
      if (handle) handle.stop();
    };
  }, []);

  const selectFocusPreset = useCallback((minutes: number) => {
    const clamped = Math.max(1, Math.min(180, Math.round(minutes)));
    updateStore((prev) => ({
      ...prev,
      timer: {
        mode: "focus",
        status: "idle",
        durationMinutes: clamped,
        endTime: null,
        remainingMs: clamped * 60_000,
      },
    }));
  }, []);

  const startBreak = useCallback(() => {
    stopAlarm();
    maybeRequestNotificationPermission();
    const ms = BREAK_MINUTES * 60_000;
    const now = Date.now();
    setNowMs(now);
    updateStore((prev) => ({
      ...prev,
      timer: {
        mode: "break",
        status: "running",
        durationMinutes: BREAK_MINUTES,
        endTime: now + ms,
        remainingMs: ms,
      },
    }));
  }, [maybeRequestNotificationPermission, stopAlarm]);

  const startOrResume = useCallback(() => {
    stopAlarm();
    maybeRequestNotificationPermission();
    const now = Date.now();
    setNowMs(now);
    updateStore((prev) => {
      if (prev.timer.status === "running") return prev;
      const ms =
        prev.timer.status === "paused" && prev.timer.remainingMs > 1000
          ? prev.timer.remainingMs
          : prev.timer.durationMinutes * 60_000;
      return {
        ...prev,
        timer: {
          ...prev.timer,
          status: "running",
          endTime: now + ms,
          remainingMs: ms,
        },
      };
    });
  }, [maybeRequestNotificationPermission, stopAlarm]);

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    setNowMs(now);
    updateStore((prev) => {
      if (prev.timer.status !== "running" || prev.timer.endTime === null) return prev;
      return {
        ...prev,
        timer: {
          ...prev.timer,
          status: "paused",
          endTime: null,
          remainingMs: Math.max(0, prev.timer.endTime - now),
        },
      };
    });
  }, []);

  const resetTimer = useCallback(() => {
    stopAlarm();
    updateStore((prev) => ({
      ...prev,
      timer: {
        ...prev.timer,
        status: "idle",
        endTime: null,
        remainingMs: prev.timer.durationMinutes * 60_000,
      },
    }));
  }, [stopAlarm]);

  const setSoundEnabled = useCallback(
    (enabled: boolean) => {
      if (!enabled) stopAlarm();
      updateStore((prev) => ({ ...prev, soundEnabled: enabled }));
    },
    [stopAlarm],
  );

  const setAlarmSound = useCallback((sound: AlarmSoundId) => {
    updateStore((prev) => ({ ...prev, alarmSound: sound }));
  }, []);

  const setDailyGoalMinutes = useCallback((minutes: number) => {
    const clamped = Math.max(5, Math.min(480, Math.round(minutes)));
    updateStore((prev) => ({
      ...prev,
      dailyGoalMinutes: clamped,
      dailyFocus: {
        ...prev.dailyFocus,
        goalNotified: prev.dailyFocus.minutes >= clamped ? prev.dailyFocus.goalNotified : false,
      },
    }));
  }, []);

  const remainingMs =
    store.timer.status === "running" && store.timer.endTime !== null
      ? Math.max(0, store.timer.endTime - (nowMs ?? store.timer.endTime))
      : store.timer.remainingMs;

  const unreadCount = useMemo(
    () => store.notifications.reduce((acc, item) => acc + (item.read ? 0 : 1), 0),
    [store.notifications],
  );

  const value = useMemo<StudyToolsContextValue>(
    () => ({
      nowMs,
      timerMode: store.timer.mode,
      timerStatus: store.timer.status,
      durationMinutes: store.timer.durationMinutes,
      remainingMs,
      todayFocusMinutes: store.dailyFocus.minutes,
      dailyGoalMinutes: store.dailyGoalMinutes,
      focusHistory: store.focusHistory,
      soundEnabled: store.soundEnabled,
      alarmSound: store.alarmSound,
      isAlarmPlaying,
      previewingSound,
      selectFocusPreset,
      startBreak,
      startOrResume,
      pauseTimer,
      resetTimer,
      setSoundEnabled,
      setAlarmSound,
      setDailyGoalMinutes,
      previewAlarm,
      stopAlarm,
      notifications: store.notifications,
      unreadCount,
      activeToasts,
      addNotification,
      markAsRead,
      markAllRead,
      clearNotifications,
      dismissToast,
    }),
    [
      nowMs,
      store.timer.mode,
      store.timer.status,
      store.timer.durationMinutes,
      remainingMs,
      store.dailyFocus.minutes,
      store.dailyGoalMinutes,
      store.focusHistory,
      store.soundEnabled,
      store.alarmSound,
      isAlarmPlaying,
      previewingSound,
      selectFocusPreset,
      startBreak,
      startOrResume,
      pauseTimer,
      resetTimer,
      setSoundEnabled,
      setAlarmSound,
      setDailyGoalMinutes,
      previewAlarm,
      stopAlarm,
      store.notifications,
      unreadCount,
      activeToasts,
      addNotification,
      markAsRead,
      markAllRead,
      clearNotifications,
      dismissToast,
    ],
  );

  return (
    <StudyToolsContext.Provider value={value}>
      {children}
      {accountId && <NotificationToasts />}
    </StudyToolsContext.Provider>
  );
}

export function useStudyTools(): StudyToolsContextValue {
  const ctx = useContext(StudyToolsContext);
  if (!ctx) {
    throw new Error("StudyToolsProvider is missing.");
  }
  return ctx;
}
