import {
  createFolder,
  isFoldersNotMigratedError,
  uploadPdf,
} from "./api";
import { upsertRecentWorkspace } from "./recent-workspaces";
import type { FolderColor } from "./types";

const WORKSPACE_COLORS: FolderColor[] = ["yellow", "sky", "mint", "pink"];

export function workspaceNameFromPdf(fileName: string): string {
  const stripped = fileName.replace(/\.pdf$/i, "").trim();
  if (!stripped) return "New Workspace";
  return stripped.slice(0, 80);
}

export function pickWorkspaceColor(seed: string): FolderColor {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return WORKSPACE_COLORS[hash % WORKSPACE_COLORS.length];
}

export interface QuickWorkspaceResult {
  documentId: string;
  folderId: string | null;
  workspaceTitle: string;
  href: string;
}

/**
 * Wraps a quick PDF upload inside a freshly created Workspace (folder) and
 * returns the destination `/workspace/folder/[folderId]?doc=[docId]` href.
 * Falls back gracefully to `/workspace/[docId]` if folders migration 003 is absent.
 */
export async function uploadPdfIntoNewWorkspace(
  file: File,
): Promise<QuickWorkspaceResult> {
  const workspaceTitle = workspaceNameFromPdf(file.name);
  let folderId: string | null = null;

  try {
    const created = await createFolder({
      name: workspaceTitle,
      color: pickWorkspaceColor(workspaceTitle),
      parent_id: null,
    });
    folderId = created.id;
  } catch (err) {
    if (!isFoldersNotMigratedError(err)) {
      throw err;
    }
  }

  const uploaded = await uploadPdf(file, folderId);

  if (folderId) {
    upsertRecentWorkspace({
      folderId,
      title: workspaceTitle,
      activeDocId: uploaded.document_id,
      activeDocTitle: uploaded.title || workspaceTitle,
      page: 1,
      selectedDocIds: [uploaded.document_id],
    });
    return {
      documentId: uploaded.document_id,
      folderId,
      workspaceTitle,
      href: `/workspace/folder/${encodeURIComponent(folderId)}?doc=${encodeURIComponent(uploaded.document_id)}`,
    };
  }

  return {
    documentId: uploaded.document_id,
    folderId: null,
    workspaceTitle: uploaded.title || workspaceTitle,
    href: `/workspace/${encodeURIComponent(uploaded.document_id)}`,
  };
}
