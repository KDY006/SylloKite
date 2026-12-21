import type { ChatResponse, DocumentMeta, StudyPack } from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const BYOK_STORAGE_KEY = "syllokite_byok_gemini_key";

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
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") message = body.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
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
  mode: "direct" | "socratic"
): Promise<ChatResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/chat`, {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ document_id: documentId, question, mode }),
  });
  return handleJson(res);
}

export async function generateStudyPack(params: {
  document_id: string;
  start_page: number;
  end_page: number;
  regenerate?: boolean;
}): Promise<StudyPack> {
  const res = await fetch(`${getApiBaseUrl()}/api/study-packs/generate`, {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json" }),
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
