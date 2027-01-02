"use client";

import { useCallback, useSyncExternalStore } from "react";

export type FolderStudyCacheMode = "summary" | "mindmap" | "study-pack";

const CACHE_PREFIX = "syllokite_folder_study_v1";
const INDEX_KEY = `${CACHE_PREFIX}:__index__`;
const MAX_CACHE_ENTRIES = 10;

interface CacheIndexEntry {
  key: string;
  updatedAt: number;
}

const listeners = new Set<() => void>();
const parsedCache = new Map<string, { raw: string; value: unknown }>();

function emitChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === "undefined") {
    return () => {
      listeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(CACHE_PREFIX)) {
      emitChange();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function buildFolderStudyCacheKey(
  folderId: string,
  mode: FolderStudyCacheMode,
  docIds: string[],
): string {
  const sortedDocIds = [...new Set(docIds)].sort().join(",");
  return `${CACHE_PREFIX}:${folderId}:${mode}:${sortedDocIds}`;
}

function readIndex(): CacheIndexEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CacheIndexEntry =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as CacheIndexEntry).key === "string" &&
        typeof (item as CacheIndexEntry).updatedAt === "number",
    );
  } catch {
    return [];
  }
}

function writeIndex(entries: CacheIndexEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

export function readFolderStudyCache<T>(cacheKey: string): T | null {
  if (typeof window === "undefined" || !cacheKey) return null;
  try {
    const raw = window.localStorage.getItem(cacheKey);
    if (!raw) {
      parsedCache.delete(cacheKey);
      return null;
    }
    const memo = parsedCache.get(cacheKey);
    if (memo && memo.raw === raw) {
      return memo.value as T;
    }
    const parsed = JSON.parse(raw) as T;
    parsedCache.set(cacheKey, { raw, value: parsed });
    return parsed;
  } catch {
    return null;
  }
}

export function writeFolderStudyCache<T>(cacheKey: string, value: T): void {
  if (typeof window === "undefined" || !cacheKey) return;
  try {
    const serialized = JSON.stringify(value);
    window.localStorage.setItem(cacheKey, serialized);
    parsedCache.set(cacheKey, { raw: serialized, value });
    const now = Date.now();
    const existing = readIndex().filter((entry) => entry.key !== cacheKey);
    const next = [{ key: cacheKey, updatedAt: now }, ...existing];
    const evicted = next.slice(MAX_CACHE_ENTRIES);
    for (const stale of evicted) {
      try {
        window.localStorage.removeItem(stale.key);
        parsedCache.delete(stale.key);
      } catch {
        // ignore removal failures
      }
    }
    writeIndex(next.slice(0, MAX_CACHE_ENTRIES));
    emitChange();
  } catch {
    // ignore storage quota errors
  }
}

export function useFolderStudyCache<T>(cacheKey: string): T | null {
  const getSnapshot = useCallback(
    () => (cacheKey ? readFolderStudyCache<T>(cacheKey) : null),
    [cacheKey],
  );
  const getServerSnapshot = useCallback(() => null, []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
