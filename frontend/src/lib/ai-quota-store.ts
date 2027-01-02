"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AI_USED_EVENT, fetchAiQuota, type AiUsedEventDetail } from "@/lib/api";
import type { AiQuotaStatus } from "@/lib/types";

export interface AiQuotaSnapshot {
  quota: AiQuotaStatus | null;
  activeModel: string | null;
  usedFallbackModel: boolean;
  used: number;
  limit: number;
  isPersonalKey: boolean;
  updatedAt: number | null;
  loaded: boolean;
  error: boolean;
  refreshing: boolean;
}

const INITIAL_SNAPSHOT: AiQuotaSnapshot = {
  quota: null,
  activeModel: null,
  usedFallbackModel: false,
  used: 0,
  limit: 0,
  isPersonalKey: false,
  updatedAt: null,
  loaded: false,
  error: false,
  refreshing: false,
};

let snapshot: AiQuotaSnapshot = INITIAL_SNAPSHOT;
let lastModelUsed: string | null = null;
let inFlight: Promise<void> | null = null;
let listenerInstalled = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function buildSnapshot(
  quota: AiQuotaStatus | null,
  overrides: {
    loaded: boolean;
    error: boolean;
    refreshing: boolean;
    updatedAt?: number | null;
  },
): AiQuotaSnapshot {
  const defaultModel = quota?.model ?? null;
  const activeModel = lastModelUsed || defaultModel;
  const usedFallbackModel = Boolean(lastModelUsed && defaultModel && lastModelUsed !== defaultModel);
  return {
    quota,
    activeModel,
    usedFallbackModel,
    used: quota?.rpd_used ?? 0,
    limit: quota?.rpd_limit ?? 0,
    isPersonalKey: Boolean(quota?.is_byok),
    updatedAt: overrides.updatedAt !== undefined ? overrides.updatedAt : snapshot.updatedAt,
    loaded: overrides.loaded,
    error: overrides.error,
    refreshing: overrides.refreshing,
  };
}

function setSnapshot(next: AiQuotaSnapshot): void {
  snapshot = next;
  emit();
}

export async function refreshAiQuota(): Promise<void> {
  if (typeof window === "undefined") return;
  if (inFlight) return inFlight;

  setSnapshot({ ...snapshot, refreshing: true });

  inFlight = fetchAiQuota()
    .then((data) => {
      setSnapshot(
        buildSnapshot(data, {
          loaded: true,
          error: false,
          refreshing: false,
          updatedAt: Date.now(),
        }),
      );
    })
    .catch(() => {
      setSnapshot(
        buildSnapshot(snapshot.quota, {
          loaded: true,
          error: snapshot.quota === null,
          refreshing: false,
        }),
      );
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

function ensureGlobalListener(): void {
  if (typeof window === "undefined" || listenerInstalled) return;
  listenerInstalled = true;
  window.addEventListener(AI_USED_EVENT, (event: Event) => {
    const detail = (event as CustomEvent<AiUsedEventDetail | undefined>).detail;
    if (detail?.resetModel) {
      lastModelUsed = null;
    } else if (typeof detail?.modelUsed === "string" && detail.modelUsed.trim()) {
      lastModelUsed = detail.modelUsed.trim();
      setSnapshot(
        buildSnapshot(snapshot.quota, {
          loaded: snapshot.loaded,
          error: snapshot.error,
          refreshing: snapshot.refreshing,
          updatedAt: Date.now(),
        }),
      );
    }
    if (listeners.size > 0) {
      void refreshAiQuota();
    }
  });
}

function subscribe(listener: () => void): () => void {
  ensureGlobalListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): AiQuotaSnapshot {
  return snapshot;
}

function getServerSnapshot(): AiQuotaSnapshot {
  return INITIAL_SNAPSHOT;
}

export function useAiQuota(enabled = true): AiQuotaSnapshot & { refresh: () => Promise<void> } {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    if (!enabled) return;
    if (!snapshot.loaded && !inFlight) {
      void refreshAiQuota();
    }
  }, [enabled]);

  const refresh = useCallback(() => refreshAiQuota(), []);

  if (!enabled) {
    return { ...INITIAL_SNAPSHOT, refresh };
  }

  return { ...state, refresh };
}
