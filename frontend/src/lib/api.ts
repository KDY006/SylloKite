import type { ChatResponse, DocumentMeta, StudyPack } from "./types";
import type { messages } from "./messages";
import type { Locale } from "./preferences";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const BYOK_STORAGE_KEY = "syllokite_byok_gemini_key";

type ErrorFallback = "pdfOnly" | "fileTooLarge" | "uploadFailed" | "sampleFailed"
  | "workspaceError" | "chatError" | "packError" | "deleteError" | "copyError";
export type ErrorMessage = ErrorFallback | { code: string; fallback: ErrorFallback };

class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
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

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") message = body.detail;
      if (typeof body?.code === "string") code = body.code;
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(message, code);
  }
  return res.json() as Promise<T>;
}

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/health`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

export async function getSampleIds(): Promise<{ document_id: string; pack_id: string }> {
  const res = await fetch(`${getApiBaseUrl()}/api/sample`, { cache: "no-store" });
  return handleJson(res);
}

export async function uploadPdf(file: File): Promise<{
  document_id: string;
  title: string;
  page_count: number;
  cached: boolean;
}> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${getApiBaseUrl()}/api/documents/upload`, {
    method: "POST",
    body: form,
  });
  return handleJson(res);
}

export async function fetchDocument(id: string): Promise<DocumentMeta> {
  const res = await fetch(`${getApiBaseUrl()}/api/documents/${id}`, { cache: "no-store" });
  return handleJson(res);
}

export function getDocumentPdfUrl(id: string): string {
  return `${getApiBaseUrl()}/api/documents/${id}/pdf`;
}

export async function sendChat(
  documentId: string,
  question: string,
  mode: "direct" | "socratic",
  locale: Locale = "en"
): Promise<ChatResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/chat`, {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
    body: JSON.stringify({ document_id: documentId, question, mode }),
  });
  return handleJson(res);
}

export async function generateStudyPack(params: {
  document_id: string;
  start_page: number;
  end_page: number;
  regenerate?: boolean;
}, locale: Locale = "en"): Promise<StudyPack> {
  const res = await fetch(`${getApiBaseUrl()}/api/study-packs/generate`, {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
    body: JSON.stringify(params),
  });
  return handleJson(res);
}

export async function fetchStudyPack(id: string): Promise<StudyPack> {
  const res = await fetch(`${getApiBaseUrl()}/api/study-packs/${id}`, { cache: "no-store" });
  return handleJson(res);
}

export async function deleteStudyPack(id: string, editToken: string): Promise<void> {
  const res = await fetch(`${getApiBaseUrl()}/api/study-packs/${id}`, {
    method: "DELETE",
    headers: { "X-Edit-Token": editToken },
  });
  await handleJson(res);
}
