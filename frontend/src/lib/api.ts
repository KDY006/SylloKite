import type {
  CardProgress, ChatMessage, ChatResponse, DocumentMeta, Folder, FolderColor, LibraryDocument, Profile, QuizAttempt, StudyHistory, StudyPack,
} from "./types";
import { browserAuth } from "./supabase/browser";
import type { messages } from "./messages";
import type { Locale } from "./preferences";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const BYOK_STORAGE_KEY = "syllokite_byok_gemini_key";
const pendingGets = new Map<string, Promise<unknown>>();

type ErrorFallback = "pdfOnly" | "fileTooLarge" | "uploadFailed" | "sampleFailed"
  | "workspaceError" | "chatError" | "packError" | "deleteError" | "copyError";
export type ErrorMessage = ErrorFallback | { code: string; fallback: ErrorFallback };

class ApiError extends Error {
  constructor(message: string, readonly code?: string, readonly status?: number) {
    super(message);
  }
}

export function isFoldersNotMigratedError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === "folders_not_migrated" || error.status === 503;
  }
  if (error && typeof error === "object" && "code" in error) {
    return (error as { code?: unknown }).code === "folders_not_migrated";
  }
  return false;
}

export function getApiError(error: unknown, fallback: ErrorFallback): ErrorMessage {
  return error instanceof ApiError && error.code ? { code: error.code, fallback } : fallback;
}

export function getErrorText(error: ErrorMessage, t: (typeof messages)[Locale]): string {
  if (typeof error === "string") return t[error];
  if (Object.hasOwn(t.errors, error.code)) return t.errors[error.code as keyof typeof t.errors];
  return t[error.fallback];
}

export function getApiBaseUrl(): string {
  return API_BASE.replace(/\/+$/, "");
}

export function getByokKey(): string {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(BYOK_STORAGE_KEY) || "";
}

export function setByokKey(key: string): void {
  if (typeof window === "undefined") return;
  const trimmed = key.trim();
  if (trimmed) {
    window.sessionStorage.setItem(BYOK_STORAGE_KEY, trimmed);
  } else {
    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
  }
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const byok = getByokKey();
  if (byok) {
    headers["X-Gemini-Api-Key"] = byok;
  }
  return headers;
}

async function accountToken(required: boolean): Promise<string | undefined> {
  const supabase = browserAuth();
  const result = await supabase?.auth.getSession();
  const accessToken = result?.data.session?.access_token;
  if (required && !accessToken) throw new ApiError("Sign in to continue.", "auth_required");
  return accessToken;
}

async function accountFetch(path: string, options: RequestInit = {}, required = true): Promise<Response> {
  const accessToken = await accountToken(required);
  const headers = new Headers(options.headers);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(`${getApiBaseUrl()}${path}`, { ...options, headers, cache: "no-store" });
}

async function privateJson<T>(path: string, options?: RequestInit): Promise<T> {
  if (!options) return getJson<T>(path, await accountToken(true));
  return handleJson(await accountFetch(path, options));
}

function getJson<T>(path: string, accessToken?: string): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  // A token change starts a separate request, including sign-in and sign-out.
  const key = JSON.stringify([url, accessToken]);
  const pending = pendingGets.get(key);
  if (pending) return pending as Promise<T>;

  const request = fetch(url, {
    cache: "no-store",
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  }).then(handleJson<T>).finally(() => pendingGets.delete(key));
  pendingGets.set(key, request);
  return request;
}

function jsonBody(method: string, body: object): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = res.status === 401 ? "auth_required" : undefined;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") {
        message = body.detail;
      } else if (body?.detail && typeof body.detail === "object") {
        if (typeof body.detail.message === "string") message = body.detail.message;
        if (typeof body.detail.code === "string") code = body.detail.code;
      }
      if (typeof body?.code === "string") code = body.code;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(message, code, res.status);
  }
  return res.json() as Promise<T>;
}

export async function checkHealth(): Promise<boolean> {
  try {
    await getJson("/health");
    return true;
  } catch {
    return false;
  }
}

export async function getSampleIds(): Promise<{ document_id: string; pack_id: string }> {
  return getJson("/api/sample");
}

export async function uploadPdf(
  file: File,
  folderId?: string | null,
): Promise<{
  document_id: string;
  title: string;
  page_count: number;
  cached: boolean;
}> {
  const form = new FormData();
  form.append("file", file);
  if (folderId) {
    form.append("folder_id", folderId);
  }
  const res = await accountFetch("/api/documents/upload", {
    method: "POST",
    body: form,
  });
  return handleJson(res);
}

export async function fetchDocument(id: string): Promise<DocumentMeta> {
  return getJson(`/api/documents/${id}`, await accountToken(false));
}

export function getDocumentPdfUrl(id: string, packId?: string): string {
  const url = `${getApiBaseUrl()}/api/documents/${id}/pdf`;
  return packId ? `${url}?pack_id=${encodeURIComponent(packId)}` : url;
}

export async function fetchPrivatePdfUrl(id: string): Promise<{ url: string; expiresIn: number }> {
  const result = await privateJson<{ ticket: string; expires_in: number }>(
    `/api/documents/${id}/pdf-ticket`, { method: "POST" },
  );
  return { url: `${getDocumentPdfUrl(id)}?ticket=${encodeURIComponent(result.ticket)}`, expiresIn: result.expires_in };
}

export async function sendChat(
  documentId: string,
  question: string,
  mode: "direct" | "socratic",
  locale: Locale = "en"
): Promise<ChatResponse> {
  const res = await accountFetch("/api/chat", {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
    body: JSON.stringify({ document_id: documentId, question, mode }),
  }, false);
  return handleJson(res);
}

export async function generateStudyPack(params: {
  document_id: string;
  start_page: number;
  end_page: number;
  regenerate?: boolean;
}, locale: Locale = "en"): Promise<StudyPack> {
  const res = await accountFetch("/api/study-packs/generate", {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
    body: JSON.stringify(params),
  }, false);
  return handleJson(res);
}

export async function fetchStudyPack(id: string): Promise<StudyPack> {
  return getJson(`/api/study-packs/${id}`);
}

export async function deleteStudyPack(id: string): Promise<void> {
  await privateJson(`/api/study-packs/${id}`, { method: "DELETE" });
}

export const fetchProfile = () => privateJson<Profile>("/api/me");
export const fetchLibrary = () => privateJson<LibraryDocument[]>("/api/documents");
export const deleteDocument = (id: string) => privateJson(`/api/documents/${id}`, { method: "DELETE" });
export const updateDocument = (
  id: string,
  values: { title?: string; folder_id?: string | null },
) =>
  privateJson<{ id: string; title: string; folder_id: string | null }>(
    `/api/documents/${id}`,
    jsonBody("PATCH", values),
  );
export const fetchFolders = () => privateJson<Folder[]>("/api/folders");
export const createFolder = (values: {
  name: string;
  color?: FolderColor;
  parent_id?: string | null;
}) => privateJson<Folder>("/api/folders", jsonBody("POST", values));
export const updateFolder = (
  id: string,
  values: { name?: string; color?: FolderColor; parent_id?: string | null },
) => privateJson<Folder>(`/api/folders/${id}`, jsonBody("PATCH", values));
export const deleteFolder = (id: string) =>
  privateJson<{ deleted: boolean }>(`/api/folders/${id}`, { method: "DELETE" });
export const fetchHistory = () => privateJson<StudyHistory>("/api/history");
export const fetchChat = (id: string) => privateJson<ChatMessage[]>(`/api/documents/${id}/chat`);
export const fetchOwnedPack = (id: string) => privateJson<StudyPack>(`/api/packs/${id}`);
export const fetchLatestPack = (id: string) => privateJson<StudyPack | null>(`/api/documents/${id}/latest-pack`);
export const fetchProgress = (id: string) => privateJson<CardProgress[]>(`/api/packs/${id}/progress`);
export const saveProgress = (id: string, index: number, status: CardProgress["status"]) =>
  privateJson<CardProgress>(`/api/packs/${id}/flashcards/${index}/progress`, jsonBody("PUT", { status }));
export const saveQuiz = (id: string, answers: number[]) =>
  privateJson<QuizAttempt>(`/api/packs/${id}/quiz-attempts`, jsonBody("POST", { answers }));
export const setPackSharing = (id: string, isPublic: boolean) =>
  privateJson<{ is_public: boolean }>(`/api/packs/${id}/visibility`, jsonBody("PUT", { is_public: isPublic }));
export const updateProfilePreferences = (values: Partial<Pick<Profile, "preferred_locale" | "preferred_theme">>) =>
  privateJson<Profile>("/api/me", jsonBody("PATCH", values));
export const updateProfile = (values: Partial<Pick<Profile, "display_name" | "preferred_locale" | "preferred_theme">>) =>
  privateJson<Profile>("/api/me", jsonBody("PATCH", values));
export const updateCredentials = (values: { email?: string; password?: string }) =>
  privateJson<{ updated: boolean }>("/api/me/credentials", jsonBody("PATCH", values));
export const deleteAccount = () => privateJson<{ deleted: boolean }>("/api/me", { method: "DELETE" });
