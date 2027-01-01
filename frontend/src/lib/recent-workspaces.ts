"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "syllokite_recent_workspaces_v1";
const CHANGE_EVENT = "syllokite:recent-workspaces";
const MAX_RECENT_WORKSPACES = 5;

export interface RecentWorkspaceEntry {
  folderId: string;
  title: string;
  activeDocId: string | null;
  activeDocTitle: string | null;
  page: number;
  selectedDocIds: string[];
  updatedAt: number;
}

const EMPTY_SNAPSHOT: RecentWorkspaceEntry[] = [];
let cachedRaw: string | null = null;
let cachedParsed: RecentWorkspaceEntry[] = EMPTY_SNAPSHOT;

function isValidEntry(value: unknown): value is RecentWorkspaceEntry {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.folderId === "string" &&
    v.folderId.length > 0 &&
    typeof v.title === "string" &&
    (typeof v.activeDocId === "string" || v.activeDocId === null) &&
    (typeof v.activeDocTitle === "string" || v.activeDocTitle === null) &&
    typeof v.page === "number" &&
    Array.isArray(v.selectedDocIds) &&
    typeof v.updatedAt === "number"
  );
}

function readSnapshot(): RecentWorkspaceEntry[] {
  if (typeof window === "undefined") return EMPTY_SNAPSHOT;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = EMPTY_SNAPSHOT;
      return cachedParsed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedParsed = EMPTY_SNAPSHOT;
      return cachedParsed;
    }
    const valid = parsed.filter(isValidEntry).slice(0, MAX_RECENT_WORKSPACES);
    cachedParsed = valid.length > 0 ? valid : EMPTY_SNAPSHOT;
    return cachedParsed;
  } catch {
    cachedRaw = null;
    cachedParsed = EMPTY_SNAPSHOT;
    return cachedParsed;
  }
}

function writeEntries(entries: RecentWorkspaceEntry[]): void {
  if (typeof window === "undefined") return;
  const trimmed = entries.slice(0, MAX_RECENT_WORKSPACES);
  try {
    if (trimmed.length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      cachedRaw = null;
      cachedParsed = EMPTY_SNAPSHOT;
    } else {
      const serialized = JSON.stringify(trimmed);
      window.localStorage.setItem(STORAGE_KEY, serialized);
      cachedRaw = serialized;
      cachedParsed = trimmed;
    }
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onChange = () => callback();
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      cachedRaw = null;
      callback();
    }
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function getServerSnapshot(): RecentWorkspaceEntry[] {
  return EMPTY_SNAPSHOT;
}

export function useRecentWorkspaces(): RecentWorkspaceEntry[] {
  return useSyncExternalStore(subscribe, readSnapshot, getServerSnapshot);
}

export function getRecentWorkspaceById(folderId: string): RecentWorkspaceEntry | null {
  return readSnapshot().find((item) => item.folderId === folderId) ?? null;
}

export function upsertRecentWorkspace(
  input: Omit<RecentWorkspaceEntry, "updatedAt">,
): void {
  const cleanTitle = input.title.trim();
  if (!input.folderId || !cleanTitle) return;
  const current = readSnapshot();
  const normalizedPage = Number.isFinite(input.page) && input.page >= 1 ? Math.floor(input.page) : 1;
  const nextEntry: RecentWorkspaceEntry = {
    folderId: input.folderId,
    title: cleanTitle,
    activeDocId: input.activeDocId || null,
    activeDocTitle: input.activeDocTitle ? input.activeDocTitle.trim() : null,
    page: normalizedPage,
    selectedDocIds: Array.from(new Set(input.selectedDocIds)).slice(0, 8),
    updatedAt: Date.now(),
  };

  // Avoid noisy writes if the top entry already matches identically (except timestamp)
  const existing = current[0];
  if (
    existing &&
    existing.folderId === nextEntry.folderId &&
    existing.title === nextEntry.title &&
    existing.activeDocId === nextEntry.activeDocId &&
    existing.activeDocTitle === nextEntry.activeDocTitle &&
    existing.page === nextEntry.page &&
    existing.selectedDocIds.length === nextEntry.selectedDocIds.length &&
    existing.selectedDocIds.every((id, idx) => id === nextEntry.selectedDocIds[idx])
  ) {
    return;
  }

  const remaining = current.filter((item) => item.folderId !== nextEntry.folderId);
  writeEntries([nextEntry, ...remaining]);
}

export function removeRecentWorkspace(folderId: string): void {
  const current = readSnapshot();
  const filtered = current.filter((item) => item.folderId !== folderId);
  if (filtered.length !== current.length) {
    writeEntries(filtered);
  }
}

export function getRecentWorkspaceHref(entry: RecentWorkspaceEntry): string {
  const base = `/workspace/folder/${encodeURIComponent(entry.folderId)}`;
  if (!entry.activeDocId) return base;
  const params = new URLSearchParams();
  params.set("doc", entry.activeDocId);
  if (entry.page > 1) params.set("page", String(entry.page));
  return `${base}?${params.toString()}`;
}
