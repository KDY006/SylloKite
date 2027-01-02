"use client";

import {
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  Check,
  FileText,
  LoaderCircle,
  MoreVertical,
  Pencil,
  Plus,
  Share2,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { usePreferences } from "@/components/Preferences";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import {
  deleteDocument,
  fetchGroups,
  isGroupsNotMigratedError,
  shareDocumentToGroup,
  updateDocument,
} from "@/lib/api";
import { groupNotesCopy } from "@/lib/group-notes-copy";
import type { LibraryDocument, StudyGroupSummary } from "@/lib/types";

export const MAX_AI_SELECTED_DOCS = 8;

type FileMenuState = { doc: LibraryDocument; x: number; y: number } | null;
type FileDialogState =
  | { kind: "rename"; doc: LibraryDocument }
  | { kind: "delete"; doc: LibraryDocument }
  | { kind: "share"; doc: LibraryDocument }
  | null;

function clampMenu(rawX: number, rawY: number): { x: number; y: number } {
  if (typeof window === "undefined") return { x: rawX, y: rawY };
  const w = 212;
  const h = 176;
  const pad = 12;
  return {
    x: Math.max(pad, Math.min(rawX, window.innerWidth - w - pad)),
    y: Math.max(pad, Math.min(rawY, window.innerHeight - h - pad)),
  };
}

export interface WorkspaceSourcesSidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  documents: LibraryDocument[];
  activeDocId: string | null;
  selectedDocIds: string[];
  uploading: boolean;
  uploadError: string | null;
  readOnly?: boolean;
  onUploadFiles: (files: File[]) => void;
  onSelectActiveDoc: (docId: string) => void;
  onToggleDocForAi: (docId: string) => void;
  onSelectAllForAi: () => void;
  onDeselectAllForAi: () => void;
  onDocumentRenamed: (docId: string, nextTitle: string) => void;
  onDocumentDeleted: (docId: string) => void;
}

export function WorkspaceSourcesSidebar({
  open,
  onCloseMobile,
  documents,
  activeDocId,
  selectedDocIds,
  uploading,
  uploadError,
  readOnly = false,
  onUploadFiles,
  onSelectActiveDoc,
  onToggleDocForAi,
  onSelectAllForAi,
  onDeselectAllForAi,
  onDocumentRenamed,
  onDocumentDeleted,
}: WorkspaceSourcesSidebarProps) {
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const copy = accountCopy[locale];
  const gn = groupNotesCopy[locale];

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const dragCounterRef = useRef(0);

  const [isDragging, setIsDragging] = useState(false);
  const [menu, setMenu] = useState<FileMenuState>(null);
  const [dialog, setDialog] = useState<FileDialogState>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  // Share to group dialog state
  const [shareGroups, setShareGroups] = useState<StudyGroupSummary[] | null>(null);
  const [shareGroupsLoading, setShareGroupsLoading] = useState(false);
  const [shareGroupsNotMigrated, setShareGroupsNotMigrated] = useState(false);
  const [selectedShareGroupId, setSelectedShareGroupId] = useState<string | null>(null);
  const [shareOwnerNotes, setShareOwnerNotes] = useState(false);

  const selectedSet = new Set(selectedDocIds);
  const maxSelectable = Math.min(documents.length, MAX_AI_SELECTED_DOCS);
  const atMaxSelected = selectedDocIds.length >= MAX_AI_SELECTED_DOCS;
  const allMaxSelected = documents.length > 0 && selectedDocIds.length >= maxSelectable;

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !dialogBusy) setDialog(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialog, dialogBusy]);

  const handleDragEnter = (event: ReactDragEvent<HTMLElement>) => {
    if (readOnly || uploading) return;
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (readOnly || uploading) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    if (readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    const related = event.relatedTarget as Node | null;
    if (dragCounterRef.current === 0 || (related && !event.currentTarget.contains(related))) {
      dragCounterRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);
    if (uploading) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) {
      onUploadFiles(files);
    }
  };

  const openMenu = (event: ReactMouseEvent<HTMLButtonElement>, doc: LibraryDocument) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ doc, ...clampMenu(rect.right - 204, rect.bottom + 6) });
  };

  const openShareDialog = (doc: LibraryDocument) => {
    setMenu(null);
    setDialogError(null);
    setShareGroups(null);
    setShareGroupsNotMigrated(false);
    setSelectedShareGroupId(null);
    setShareOwnerNotes(false);
    setShareGroupsLoading(true);
    setDialog({ kind: "share", doc });

    fetchGroups()
      .then((rows) => {
        setShareGroups(rows);
        if (rows.length > 0) setSelectedShareGroupId(rows[0].id);
      })
      .catch((err) => {
        if (isGroupsNotMigratedError(err)) {
          setShareGroupsNotMigrated(true);
        } else {
          setDialogError(gn.shareLoadFailed);
        }
      })
      .finally(() => setShareGroupsLoading(false));
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dialog?.kind !== "rename") return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setDialogBusy(true);
    setDialogError(null);
    try {
      const updated = await updateDocument(dialog.doc.id, { title: trimmed });
      onDocumentRenamed(updated.id, updated.title);
      setDialog(null);
    } catch {
      setDialogError(copy.saveFailed);
    } finally {
      setDialogBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (dialog?.kind !== "delete") return;
    const targetId = dialog.doc.id;
    setDialogBusy(true);
    setDialogError(null);
    try {
      await deleteDocument(targetId);
      onDocumentDeleted(targetId);
      setDialog(null);
    } catch {
      setDialogError(copy.deleteFailed);
    } finally {
      setDialogBusy(false);
    }
  };

  const handleShareConfirm = async () => {
    if (dialog?.kind !== "share" || !selectedShareGroupId) return;
    const targetDoc = dialog.doc;
    const targetGroup = shareGroups?.find((g) => g.id === selectedShareGroupId) ?? null;
    setDialogBusy(true);
    setDialogError(null);
    try {
      await shareDocumentToGroup(selectedShareGroupId, targetDoc.id, shareOwnerNotes);
      setDialog(null);
      addNotification({
        type: "document",
        title: gn.sharedToastTitle,
        message: gn.sharedToastBody(targetDoc.title, targetGroup?.name ?? ""),
        href: `/groups/${selectedShareGroupId}`,
      });
    } catch (err) {
      if (isGroupsNotMigratedError(err)) {
        setShareGroupsNotMigrated(true);
      } else {
        setDialogError(gn.shareFailed);
      }
    } finally {
      setDialogBusy(false);
    }
  };

  const sidebarBody = (
    <aside
      aria-label={t.workspaceSourcesTitle}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`no-print relative flex h-full w-[272px] max-w-[85vw] shrink-0 flex-col border-r border-line bg-sidebar transition-colors xl:w-[268px] ${
        isDragging ? "bg-hl-sky/25 ring-2 ring-inset ring-accent" : ""
      }`}
    >
      {/* Hidden Multi-PDF File Picker */}
      {!readOnly && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="application/pdf,.pdf"
          className="hidden"
          disabled={uploading}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length > 0) onUploadFiles(files);
          }}
        />
      )}

      {/* Sidebar Header */}
      <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-display text-lg leading-none tracking-wide text-ink">
            {t.workspaceSourcesTitle}
          </span>
          <span className="rounded-full bg-paper-alt px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-subtle">
            {documents.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {!readOnly && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1 rounded-xl bg-primary px-2.5 text-xs font-semibold text-primary-ink shadow-2xs transition hover:bg-primary-hover disabled:opacity-60"
            >
              {uploading ? (
                <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 motion-safe:animate-spin" />
              ) : (
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              <span>{uploading ? t.workspaceAddingPdf : t.workspaceAddPdf}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label={copy.closeNavigation}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-inset hover:text-ink xl:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* AI Source Selection Controls */}
      {documents.length > 0 && (
        <div className="border-b border-dashed border-line bg-paper-alt/65 px-3.5 py-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-muted">
              {t.workspaceSelectedCount(selectedDocIds.length, documents.length)}
            </span>
            <button
              type="button"
              onClick={allMaxSelected ? onDeselectAllForAi : onSelectAllForAi}
              className="shrink-0 font-semibold text-accent hover:underline"
            >
              {allMaxSelected
                ? t.workspaceDeselectAll
                : t.workspaceSelectAllMax(MAX_AI_SELECTED_DOCS)}
            </button>
          </div>

          {atMaxSelected && documents.length > MAX_AI_SELECTED_DOCS && (
            <p className="mt-1 text-[10px] leading-snug font-medium text-warning">
              {t.folderChatMaxDocsHint}
            </p>
          )}
        </div>
      )}

      {/* Upload Error Banner */}
      {uploadError && (
        <div
          role="alert"
          className="mx-3 mt-2.5 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-[11px] font-medium text-danger"
        >
          {uploadError}
        </div>
      )}

      {/* Drag Overlay Hint */}
      {isDragging && (
        <div className="pointer-events-none mx-3 mt-2.5 flex items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-accent bg-accent-soft px-3 py-3 text-xs font-semibold text-accent">
          <Upload aria-hidden="true" className="h-4 w-4" />
          <span>{t.workspaceDropSidebarHint}</span>
        </div>
      )}

      {/* Source Files List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5">
        {documents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong/80 bg-paper-alt/65 p-4 text-center">
            <FileText aria-hidden="true" className="mx-auto h-5 w-5 text-subtle" />
            <p className="mt-2 text-xs font-medium text-muted">
              {readOnly ? t.workspaceSharedEmptyBody : t.workspaceDropSidebarHint}
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {documents.map((doc) => {
              const isActive = doc.id === activeDocId;
              const isChecked = selectedSet.has(doc.id);
              const lockAdd = !isChecked && atMaxSelected;

              return (
                <li
                  key={doc.id}
                  onContextMenu={
                    readOnly
                      ? undefined
                      : (e) => {
                          e.preventDefault();
                          setMenu({ doc, ...clampMenu(e.clientX, e.clientY) });
                        }
                  }
                  className={`group flex items-start gap-2 rounded-xl border px-2.5 py-2 transition ${
                    isActive
                      ? "border-hl-sky-line bg-hl-sky/55 shadow-2xs"
                      : "border-transparent bg-surface/75 hover:border-line hover:bg-surface"
                  }`}
                >
                  {/* AI Source Checkbox */}
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    aria-label={t.workspaceSelectDocForAi(doc.title)}
                    disabled={lockAdd}
                    title={lockAdd ? t.folderChatMaxDocsHint : t.workspaceSelectDocForAi(doc.title)}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleDocForAi(doc.id);
                    }}
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                      isChecked
                        ? "border-accent bg-accent text-primary-ink"
                        : "border-line-strong bg-canvas text-transparent hover:border-accent"
                    } disabled:cursor-not-allowed disabled:opacity-40`}
                  >
                    <Check aria-hidden="true" className="h-3 w-3 stroke-[3]" />
                  </button>

                  {/* Clickable File Title -> Opens in Center Stage */}
                  <button
                    type="button"
                    onClick={() => {
                      onSelectActiveDoc(doc.id);
                      onCloseMobile();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p
                      title={doc.title}
                      className={`line-clamp-2 text-xs leading-snug ${
                        isActive ? "font-semibold text-hl-sky-ink" : "font-medium text-ink"
                      }`}
                    >
                      {doc.title}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] tabular-nums text-subtle">
                      {t.pages(doc.page_count)}
                    </p>
                  </button>

                  {/* More Actions Trigger (owner only) */}
                  {!readOnly && (
                    <button
                      type="button"
                      aria-label={`${doc.title}`}
                      aria-haspopup="menu"
                      onClick={(e) => openMenu(e, doc)}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-subtle opacity-75 transition hover:bg-paper-alt hover:text-ink group-hover:opacity-100"
                    >
                      <MoreVertical className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop (>= 1280px) Docked Left Sources Column */}
      {open && <div className="hidden h-full shrink-0 xl:flex">{sidebarBody}</div>}

      {/* Tablet / Mobile (< 1280px) Slide-Over Drawer */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.workspaceSourcesTitle}
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
          className="no-print fixed inset-0 z-50 flex bg-scrim/55 backdrop-blur-[1px] xl:hidden"
        >
          {sidebarBody}
        </div>
      )}

      {/* Floating File Context Menu */}
      {!readOnly && menu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 w-52 rounded-xl border border-line-strong bg-surface p-1.5 shadow-[var(--sk-paper-shadow-lift)]"
        >
          <button
            type="button"
            role="menuitem"
            disabled={menu.doc.is_seed_protected}
            onClick={() => {
              const target = menu.doc;
              setMenu(null);
              setRenameDraft(target.title);
              setDialogError(null);
              setDialog({ kind: "rename", doc: target });
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
            <span>{t.workspaceRenameFileTitle}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => openShareDialog(menu.doc)}
            className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-hl-pink/55 hover:text-hl-pink-ink"
          >
            <Share2 aria-hidden="true" className="h-3.5 w-3.5 text-hl-pink-ink" />
            <span>{t.workspaceShareToGroup}</span>
          </button>

          <div className="my-1 border-t border-line" />

          {menu.doc.is_seed_protected ? (
            <div className="px-2.5 py-1.5 text-[11px] text-subtle">
              {copy.protectedDocument}
            </div>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = menu.doc;
                setMenu(null);
                setDialogError(null);
                setDialog({ kind: "delete", doc: target });
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-danger transition hover:bg-danger-soft"
            >
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>{t.workspaceDeleteFile}</span>
            </button>
          )}
        </div>
      )}

      {/* Action Modals (Rename / Share to Group / Delete) */}
      {!readOnly && dialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/45 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!dialogBusy) setDialog(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="paper-card w-full max-w-md p-5"
          >
            {dialog.kind === "rename" && (
              <form onSubmit={handleRenameSubmit}>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {t.workspaceRenameFileTitle}
                </h2>
                <div className="mt-4">
                  <label htmlFor="ws-rename-doc" className="block text-xs font-semibold text-muted">
                    {t.workspaceFileTitleLabel}
                  </label>
                  <input
                    id="ws-rename-doc"
                    type="text"
                    autoFocus
                    maxLength={140}
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    disabled={dialogBusy}
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2 text-sm text-ink focus:border-accent"
                  />
                </div>
                {dialogError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-danger">
                    {dialogError}
                  </p>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={dialogBusy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={dialogBusy || !renameDraft.trim()}
                    className="min-h-9 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                  >
                    {dialogBusy ? copy.saving : locale === "vi" ? "Lưu" : "Save"}
                  </button>
                </div>
              </form>
            )}

            {dialog.kind === "delete" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {t.workspaceDeleteFile}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {t.workspaceDeleteFileConfirm(dialog.doc.title)}
                </p>
                {dialogError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-danger">
                    {dialogError}
                  </p>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={dialogBusy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={dialogBusy}
                    onClick={() => void handleDeleteConfirm()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-danger-soft px-4 py-2 text-xs font-semibold text-danger ring-1 ring-danger-line hover:opacity-90 disabled:opacity-60"
                  >
                    {dialogBusy && (
                      <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>{dialogBusy ? copy.deleting : copy.confirmDelete}</span>
                  </button>
                </div>
              </div>
            )}

            {dialog.kind === "share" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {gn.shareDialogTitle}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {gn.shareDialogHint(dialog.doc.title)}
                </p>

                {shareGroupsLoading && (
                  <p role="status" className="mt-4 text-xs text-subtle">
                    {gn.loadingGroups}
                  </p>
                )}

                {shareGroupsNotMigrated && (
                  <p className="mt-4 rounded-xl border border-warning-line bg-warning-soft px-3 py-2 text-xs text-warning">
                    {gn.migrationBody}
                  </p>
                )}

                {dialogError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-danger">
                    {dialogError}
                  </p>
                )}

                {!shareGroupsLoading && !shareGroupsNotMigrated && shareGroups && (
                  <>
                    {shareGroups.length === 0 ? (
                      <p className="mt-4 rounded-xl border border-dashed border-line bg-paper-alt px-3.5 py-3 text-xs text-muted">
                        {gn.noGroupsTitle} — {gn.noGroupsBody}
                      </p>
                    ) : (
                      <div className="mt-4 space-y-2">
                        <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                          {shareGroups.map((g) => {
                            const selected = selectedShareGroupId === g.id;
                            return (
                              <button
                                key={g.id}
                                type="button"
                                onClick={() => setSelectedShareGroupId(g.id)}
                                className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                                  selected
                                    ? "border-hl-pink-line bg-hl-pink/70 font-semibold text-hl-pink-ink"
                                    : "border-line bg-paper-alt text-ink hover:border-line-strong"
                                }`}
                              >
                                <span className="inline-flex min-w-0 items-center gap-2">
                                  <Users aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{g.name}</span>
                                </span>
                                <span className="shrink-0 font-mono text-[11px] opacity-80">
                                  {g.member_count}/{g.max_members}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <label className="mt-2 flex cursor-pointer items-start gap-2.5 rounded-xl border border-dashed border-hl-yellow-line/80 bg-hl-yellow/25 p-3 text-xs">
                          <input
                            type="checkbox"
                            checked={shareOwnerNotes}
                            onChange={(e) => setShareOwnerNotes(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-line-strong accent-accent"
                          />
                          <span className="min-w-0">
                            <span className="block font-semibold text-ink">
                              {gn.shareOwnerNotesLabel}
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                              {gn.shareOwnerNotesHint}
                            </span>
                          </span>
                        </label>
                      </div>
                    )}
                  </>
                )}

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={dialogBusy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  {shareGroups && shareGroups.length > 0 && (
                    <button
                      type="button"
                      disabled={dialogBusy || !selectedShareGroupId}
                      onClick={() => void handleShareConfirm()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                    >
                      {dialogBusy && (
                        <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>{dialogBusy ? gn.sharingAction : gn.shareAction}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
