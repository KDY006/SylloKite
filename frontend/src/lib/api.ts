import type {
  AiQuotaStatus,
  CardProgress,
  ChatMessage,
  ChatResponse,
  DocumentInsights,
  DocumentMeta,
  DocumentSummaryResponse,
  ExamAnswerValue,
  Folder,
  FolderChatHistoryItem,
  FolderChatResponse,
  FolderColor,
  FolderInsights,
  FolderMindmapResponse,
  FolderStudyPackResponse,
  FolderSummaryResponse,
  FolderWorkspaceDetail,
  LibraryDocument,
  MindmapNode,
  NoteRect,
  Profile,
  QuestionType,
  QuizAttempt,
  SlideNote,
  SlideNoteColor,
  StudyCoachAdviceResponse,
  StudyGroupDetail,
  StudyGroupSummary,
  StudyHistory,
  StudyPack,
  StudyPackTarget,
} from "./types";
import { browserAuth } from "./supabase/browser";
import type { messages } from "./messages";
import type { Locale } from "./preferences";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const BYOK_STORAGE_KEY = "syllokite_byok_gemini_key";
const pendingGets = new Map<string, Promise<unknown>>();
export const AI_USED_EVENT = "syllokite:ai-used";

export interface AiUsedEventDetail {
  modelUsed?: string | null;
  resetModel?: boolean;
}

function notifyAiUsed(detail?: AiUsedEventDetail): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<AiUsedEventDetail>(AI_USED_EVENT, { detail: detail ?? {} }));
  }
}

type ErrorFallback = "pdfOnly" | "fileTooLarge" | "uploadFailed" | "sampleFailed"
  | "workspaceError" | "chatError" | "packError" | "deleteError" | "copyError"
  | "summaryError" | "mindmapError";
export type ErrorMessage = ErrorFallback | { code: string; fallback: ErrorFallback };

class ApiError extends Error {
  constructor(message: string, readonly code?: string, readonly status?: number) {
    super(message);
  }
}

function isMigrationError(error: unknown, expectedCode: string): boolean {
  if (error instanceof ApiError) {
    return error.code === expectedCode || error.status === 503;
  }
  if (error && typeof error === "object" && "code" in error) {
    return (error as { code?: unknown }).code === expectedCode;
  }
  return false;
}

export function isFoldersNotMigratedError(error: unknown): boolean {
  return isMigrationError(error, "folders_not_migrated");
}

export function isGroupsNotMigratedError(error: unknown): boolean {
  return isMigrationError(error, "groups_not_migrated");
}

export function isSharedWorkspacesNotMigratedError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.code === "shared_workspaces_not_migrated";
  }
  if (error && typeof error === "object" && "code" in error) {
    return (error as { code?: unknown }).code === "shared_workspaces_not_migrated";
  }
  return false;
}

export function getApiErrorCode(error: unknown): string | undefined {
  if (error instanceof ApiError) return error.code;
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export function getApiError(error: unknown, fallback: ErrorFallback): ErrorMessage {
  return error instanceof ApiError && error.code ? { code: error.code, fallback } : fallback;
}

export function getErrorText(error: ErrorMessage, t: (typeof messages)[Locale]): string {
  if (typeof error === "string") return t[error];
  if (Object.hasOwn(t.errors, error.code)) return t.errors[error.code as keyof typeof t.errors];
  return t[error.fallback];
}

function getApiBaseUrl(): string {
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
  notifyAiUsed({ resetModel: true });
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
    if (res.status === 429) {
      notifyAiUsed();
    }
    throw new ApiError(message, code, res.status);
  }
  return res.json() as Promise<T>;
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
  locale: Locale = "en"
): Promise<ChatResponse> {
  const res = await accountFetch("/api/chat", {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
    body: JSON.stringify({ document_id: documentId, question }),
  }, false);
  const data = await handleJson<ChatResponse>(res);
  notifyAiUsed({ modelUsed: data.model_used });
  return data;
}

export async function sendFolderChat(
  folderId: string,
  params: {
    message: string;
    document_ids?: string[];
    history?: FolderChatHistoryItem[];
  },
  locale: Locale = "en",
): Promise<FolderChatResponse> {
  const res = await accountFetch(
    `/api/folders/${encodeURIComponent(folderId)}/chat`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify(params),
    },
    true,
  );
  const data = await handleJson<FolderChatResponse>(res);
  notifyAiUsed({ modelUsed: data.model_used });
  return data;
}

export async function generateFolderSummary(
  folderId: string,
  params: { document_ids: string[]; force?: boolean },
  locale: Locale = "en",
): Promise<FolderSummaryResponse> {
  const res = await accountFetch(
    `/api/folders/${encodeURIComponent(folderId)}/summary`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify({
        document_ids: params.document_ids,
        force: Boolean(params.force),
      }),
    },
    true,
  );
  const data = await handleJson<FolderSummaryResponse>(res);
  notifyAiUsed({ modelUsed: data.model_used });
  return data;
}

export async function generateFolderMindmap(
  folderId: string,
  params: { document_ids: string[]; force?: boolean },
  locale: Locale = "en",
): Promise<FolderMindmapResponse> {
  const res = await accountFetch(
    `/api/folders/${encodeURIComponent(folderId)}/mindmap`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify({
        document_ids: params.document_ids,
        force: Boolean(params.force),
      }),
    },
    true,
  );
  const data = await handleJson<FolderMindmapResponse>(res);
  notifyAiUsed({ modelUsed: data.model_used });
  return data;
}

export async function generateFolderStudyPack(
  folderId: string,
  params: {
    document_ids: string[];
    force?: boolean;
    target?: StudyPackTarget;
    flashcard_count?: number;
    question_count?: number;
    question_types?: QuestionType[];
  },
  locale: Locale = "en",
): Promise<FolderStudyPackResponse> {
  const res = await accountFetch(
    `/api/folders/${encodeURIComponent(folderId)}/study-pack`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify({
        document_ids: params.document_ids,
        force: Boolean(params.force),
        ...(params.target ? { target: params.target } : {}),
        ...(typeof params.flashcard_count === "number"
          ? { flashcard_count: params.flashcard_count }
          : {}),
        ...(typeof params.question_count === "number"
          ? { question_count: params.question_count }
          : {}),
        ...(params.question_types?.length ? { question_types: params.question_types } : {}),
      }),
    },
    true,
  );
  const data = await handleJson<FolderStudyPackResponse>(res);
  notifyAiUsed({ modelUsed: data.model_used });
  return data;
}

export async function recordFolderExamAttempt(
  folderId: string,
  params: {
    document_ids: string[];
    mode: "questions" | "flashcards_exam";
    score: number;
    total_questions: number;
  },
  locale: Locale = "en",
): Promise<QuizAttempt> {
  const res = await accountFetch(
    `/api/folders/${encodeURIComponent(folderId)}/exam-attempts`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify(params),
    },
    true,
  );
  return handleJson<QuizAttempt>(res);
}

export async function generateStudyPack(params: {
  document_id: string;
  start_page: number;
  end_page: number;
  regenerate?: boolean;
  target?: StudyPackTarget;
  flashcard_count?: number;
  question_count?: number;
  question_types?: QuestionType[];
}, locale: Locale = "en"): Promise<StudyPack> {
  const res = await accountFetch("/api/study-packs/generate", {
    method: "POST",
    headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
    body: JSON.stringify(params),
  }, false);
  const data = await handleJson<StudyPack>(res);
  if (!data.cached) {
    notifyAiUsed({ modelUsed: data.model_used });
  }
  return data;
}

export async function fetchDocumentInsights(id: string): Promise<DocumentInsights> {
  const res = await accountFetch(
    `/api/documents/${id}/insights`,
    {
      method: "GET",
      headers: buildHeaders(),
    },
    false,
  );
  return handleJson(res);
}

export async function generateDocumentSummary(
  id: string,
  params: {
    scope: "document" | "page" | "range";
    page?: number;
    start_page?: number;
    end_page?: number;
    force?: boolean;
  },
  locale: Locale = "en",
): Promise<DocumentSummaryResponse> {
  const payload: {
    scope: "document" | "page" | "range";
    page?: number;
    start_page?: number;
    end_page?: number;
    force: boolean;
  } = {
    scope: params.scope,
    force: Boolean(params.force),
  };
  if (params.scope === "page" && typeof params.page === "number") {
    payload.page = params.page;
  }
  if (
    params.scope === "range" &&
    typeof params.start_page === "number" &&
    typeof params.end_page === "number"
  ) {
    payload.start_page = params.start_page;
    payload.end_page = params.end_page;
  }
  const res = await accountFetch(
    `/api/documents/${id}/summary`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify(payload),
    },
    false,
  );
  const data = await handleJson<DocumentSummaryResponse>(res);
  if (!data.cached) {
    notifyAiUsed({ modelUsed: data.model_used });
  }
  return data;
}

export async function generateDocumentMindmap(
  id: string,
  options: { force?: boolean } = {},
  locale: Locale = "en",
): Promise<{ mindmap: MindmapNode; cached: boolean; model_used?: string | null }> {
  const res = await accountFetch(
    `/api/documents/${id}/mindmap`,
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify({ force: Boolean(options.force) }),
    },
    false,
  );
  const data = await handleJson<{ mindmap: MindmapNode; cached: boolean; model_used?: string | null }>(res);
  if (!data.cached) {
    notifyAiUsed({ modelUsed: data.model_used });
  }
  return data;
}

export async function fetchAiQuota(): Promise<AiQuotaStatus> {
  const res = await accountFetch(
    "/api/ai/quota",
    {
      method: "GET",
      headers: buildHeaders(),
    },
    true,
  );
  return handleJson<AiQuotaStatus>(res);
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
export const fetchFolderWorkspace = (folderId: string) =>
  privateJson<FolderWorkspaceDetail>(`/api/folders/${folderId}`);
export const fetchFolderInsights = (folderId: string) =>
  privateJson<FolderInsights>(`/api/folders/${folderId}/insights`);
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
export async function generateStudyCoachAdvice(
  payload: {
    focus_minutes_today: number;
    daily_goal_minutes: number;
    streak_days: number;
    focus_days_14d: number;
  },
  locale: Locale = "en",
): Promise<StudyCoachAdviceResponse> {
  const res = await accountFetch(
    "/api/history/ai-advice",
    {
      method: "POST",
      headers: buildHeaders({ "Content-Type": "application/json", "Accept-Language": locale }),
      body: JSON.stringify(payload),
    },
    true,
  );
  const data = await handleJson<StudyCoachAdviceResponse>(res);
  notifyAiUsed({ modelUsed: data.model_used });
  return data;
}
export const fetchChat = (id: string) => privateJson<ChatMessage[]>(`/api/documents/${id}/chat`);
export const fetchOwnedPack = (id: string) => privateJson<StudyPack>(`/api/packs/${id}`);
export const fetchLatestPack = (id: string) => privateJson<StudyPack | null>(`/api/documents/${id}/latest-pack`);
export const fetchProgress = (id: string) => privateJson<CardProgress[]>(`/api/packs/${id}/progress`);
export const saveProgress = (id: string, index: number, status: CardProgress["status"]) =>
  privateJson<CardProgress>(`/api/packs/${id}/flashcards/${index}/progress`, jsonBody("PUT", { status }));
export const saveQuiz = (
  id: string,
  payload:
    | ExamAnswerValue[]
    | { mode: "questions"; answers: ExamAnswerValue[] }
    | { mode: "flashcards_exam"; score: number; total_questions: number },
) =>
  privateJson<QuizAttempt>(
    `/api/packs/${id}/quiz-attempts`,
    jsonBody("POST", Array.isArray(payload) ? { mode: "questions", answers: payload } : payload),
  );
export const setPackSharing = (id: string, isPublic: boolean) =>
  privateJson<{ is_public: boolean }>(`/api/packs/${id}/visibility`, jsonBody("PUT", { is_public: isPublic }));
export const updateProfilePreferences = (values: Partial<Pick<Profile, "preferred_locale" | "preferred_theme">>) =>
  privateJson<Profile>("/api/me", jsonBody("PATCH", values));
export const updateProfile = (values: Partial<Pick<Profile, "display_name" | "preferred_locale" | "preferred_theme">>) =>
  privateJson<Profile>("/api/me", jsonBody("PATCH", values));
export const updateCredentials = (values: { email?: string; password?: string }) =>
  privateJson<{ updated: boolean }>("/api/me/credentials", jsonBody("PATCH", values));
export const deleteAccount = () => privateJson<{ deleted: boolean }>("/api/me", { method: "DELETE" });

export const fetchGroups = () => privateJson<StudyGroupSummary[]>("/api/groups");
export const fetchDocumentGroups = (documentId: string) =>
  privateJson<StudyGroupSummary[]>(`/api/documents/${documentId}/groups`);
export const createGroup = (values: {
  name: string;
  subject?: string | null;
  max_members?: number;
}) => privateJson<StudyGroupSummary>("/api/groups", jsonBody("POST", values));
export const joinGroup = (inviteCode: string) =>
  privateJson<StudyGroupSummary>("/api/groups/join", jsonBody("POST", { invite_code: inviteCode }));
export const fetchGroupDetail = (groupId: string) =>
  privateJson<StudyGroupDetail>(`/api/groups/${groupId}`);
export const regenerateGroupCode = (groupId: string) =>
  privateJson<{ invite_code: string }>(`/api/groups/${groupId}/regenerate-code`, {
    method: "POST",
  });
export const deleteGroup = (groupId: string) =>
  privateJson<{ deleted: boolean }>(`/api/groups/${groupId}`, { method: "DELETE" });
export const leaveOrKickGroupMember = (groupId: string, userId?: string) =>
  privateJson<{ removed: boolean; user_id: string }>(
    userId
      ? `/api/groups/${groupId}/leave?user_id=${encodeURIComponent(userId)}`
      : `/api/groups/${groupId}/leave`,
    { method: "DELETE" },
  );
export const shareDocumentToGroup = (
  groupId: string,
  documentId: string,
  shareOwnerNotes = false,
) =>
  privateJson<{
    group_id: string;
    document_id: string;
    shared_by: string;
    shared_at: string;
    share_owner_notes: boolean;
  }>(
    `/api/groups/${groupId}/documents`,
    jsonBody("POST", { document_id: documentId, share_owner_notes: shareOwnerNotes }),
  );
export const updateGroupDocumentSettings = (
  groupId: string,
  documentId: string,
  values: { share_owner_notes: boolean },
) =>
  privateJson<{
    group_id: string;
    document_id: string;
    share_owner_notes: boolean;
  }>(`/api/groups/${groupId}/documents/${documentId}`, jsonBody("PATCH", values));
export const unshareDocumentFromGroup = (groupId: string, documentId: string) =>
  privateJson<{ removed: boolean }>(`/api/groups/${groupId}/documents/${documentId}`, {
    method: "DELETE",
  });
export const shareFolderToGroup = (
  groupId: string,
  folderId: string,
  shareOwnerNotes = false,
) =>
  privateJson<{
    group_id: string;
    folder_id: string;
    shared_by: string;
    shared_at: string;
    share_owner_notes: boolean;
  }>(
    `/api/groups/${groupId}/folders`,
    jsonBody("POST", { folder_id: folderId, share_owner_notes: shareOwnerNotes }),
  );
export const updateGroupFolderSettings = (
  groupId: string,
  folderId: string,
  values: { share_owner_notes: boolean },
) =>
  privateJson<{
    group_id: string;
    folder_id: string;
    share_owner_notes: boolean;
  }>(`/api/groups/${groupId}/folders/${folderId}`, jsonBody("PATCH", values));
export const unshareFolderFromGroup = (groupId: string, folderId: string) =>
  privateJson<{ removed: boolean }>(`/api/groups/${groupId}/folders/${folderId}`, {
    method: "DELETE",
  });
export const fetchDocumentNotes = (
  documentId: string,
  options?: { groupId?: string | null; page?: number },
) => {
  const params = new URLSearchParams();
  if (options?.groupId) params.set("group_id", options.groupId);
  if (typeof options?.page === "number") params.set("page", String(options.page));
  const query = params.toString();
  return privateJson<SlideNote[]>(
    query ? `/api/documents/${documentId}/notes?${query}` : `/api/documents/${documentId}/notes`,
  );
};
export const createDocumentNote = (
  documentId: string,
  values: {
    page_number: number;
    content: string;
    color?: SlideNoteColor;
    group_id?: string | null;
    selected_text?: string | null;
    rects_json?: NoteRect[] | null;
  },
) => privateJson<SlideNote>(`/api/documents/${documentId}/notes`, jsonBody("POST", values));
export const deleteDocumentNote = (documentId: string, noteId: string) =>
  privateJson<{ deleted: boolean }>(`/api/documents/${documentId}/notes/${noteId}`, {
    method: "DELETE",
  });
