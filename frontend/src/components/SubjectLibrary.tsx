"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder as FolderIcon,
  FolderInput,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { NavigationHint, useAccountProfile } from "./AccountNav";
import { HandCheckIcon, PaperclipIcon, WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { useStudyTools } from "./StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import {
  createFolder,
  deleteDocument,
  deleteFolder,
  fetchFolders,
  fetchGroups,
  fetchHistory,
  fetchLibrary,
  isFoldersNotMigratedError,
  isGroupsNotMigratedError,
  isSharedWorkspacesNotMigratedError,
  shareFolderToGroup,
  updateDocument,
  updateFolder,
} from "@/lib/api";
import { groupNotesCopy } from "@/lib/group-notes-copy";
import { groupsCopy } from "@/lib/groups-copy";
import { removeRecentWorkspace } from "@/lib/recent-workspaces";
import {
  pickWorkspaceColor,
  uploadPdfIntoNewWorkspace,
} from "@/lib/workspace-helpers";
import type {
  Folder,
  FolderColor,
  LibraryDocument,
  StudyGroupSummary,
  StudyHistory,
} from "@/lib/types";

const WORKSPACE_COLORS: FolderColor[] = ["yellow", "mint", "pink", "sky"];

const WORKSPACE_TONE: Record<
  FolderColor,
  { bg: string; ink: string; line: string; swatch: string; labelEn: string; labelVi: string }
> = {
  yellow: {
    bg: "bg-hl-yellow",
    ink: "text-hl-yellow-ink",
    line: "border-hl-yellow-line",
    swatch: "bg-hl-yellow border-hl-yellow-line text-hl-yellow-ink",
    labelEn: "Sunflower yellow",
    labelVi: "Vàng nắng",
  },
  mint: {
    bg: "bg-hl-mint",
    ink: "text-hl-mint-ink",
    line: "border-hl-mint-line",
    swatch: "bg-hl-mint border-hl-mint-line text-hl-mint-ink",
    labelEn: "Mint leaf",
    labelVi: "Xanh bạc hà",
  },
  pink: {
    bg: "bg-hl-pink",
    ink: "text-hl-pink-ink",
    line: "border-hl-pink-line",
    swatch: "bg-hl-pink border-hl-pink-line text-hl-pink-ink",
    labelEn: "Blossom pink",
    labelVi: "Hồng phấn",
  },
  sky: {
    bg: "bg-hl-sky",
    ink: "text-hl-sky-ink",
    line: "border-hl-sky-line",
    swatch: "bg-hl-sky border-hl-sky-line text-hl-sky-ink",
    labelEn: "Sky blue",
    labelVi: "Xanh da trời",
  },
};

const shelfCopy = {
  en: {
    shelfBadge: (n: number) => `${n} ${n === 1 ? "workspace" : "workspaces"}`,
    searchPlaceholder: "Search workspaces & legacy PDFs…",
    newWorkspace: "New workspace",
    uploadNewWorkspace: "Upload PDF (new workspace)",
    createWorkspaceTitle: "Create a new workspace",
    workspaceNameLabel: "Workspace name",
    workspaceNamePlaceholder: "e.g. Calculus II, Machine Learning, Midterm Prep…",
    workspaceColorLabel: "Washi tape color",
    createAndOpen: "Create & open",
    creating: "Creating…",
    save: "Save",
    saving: "Saving…",
    workspacesSection: "Your Workspaces",
    docsBadge: (n: number) => `${n} PDF${n === 1 ? "" : "s"}`,
    updatedLabel: (date: string) => `Updated ${date}`,
    openWorkspace: "Open workspace",
    moreActions: "More actions",
    shareToGroup: "Share to group",
    shareWorkspaceHint: (name: string) =>
      `Choose a study group to link “${name}” read-only (0 PDF duplication).`,
    renameAndColor: "Rename & color",
    delete: "Delete",
    emptyShelfTitle: "No workspaces yet",
    emptyShelfHint: "Drop a lecture PDF here to auto-create your first Workspace, or click New workspace above.",
    dropToCreate: "Drop PDF here to create a new Workspace",
    dropHint: "Release your .pdf file — SylloKite will wrap it in a new Workspace and open it right away.",
    clickOrDropHint: "Click here or drag & drop a PDF file to start studying.",
    onlyPdfError: "Only PDF files (.pdf) can be uploaded. Please drop a valid PDF.",
    emptySearchTitle: "No matching workspaces",
    emptySearchHint: "Try a different keyword or clear the search filter.",
    migrationTitle: "Workspaces need a quick database migration",
    migrationBody:
      "Run supabase/migrations/003_folders.sql on your Supabase Cloud SQL editor to enable Workspaces. Your PDF documents still work below.",
    renameWorkspaceTitle: "Edit workspace",
    deleteWorkspaceTitle: "Delete workspace?",
    deleteWorkspaceNote: (name: string) =>
      `“${name}” will be removed from your shelf. Any PDFs inside stay safe under Legacy documents.`,
    workspaceActionFailed: "Could not complete that workspace action. Please try again.",
    docActionFailed: "Could not update that document. Please try again.",
    legacySectionTitle: "Legacy documents not in a Workspace",
    legacySectionHint: "Older PDFs uploaded outside a Workspace. Open them directly or move them into a Workspace.",
    moveToWorkspace: "Move to Workspace",
    moveDocTitle: "Move into a Workspace",
    moveDocHint: (title: string) => `Choose an existing Workspace for “${title}”, or wrap it into a brand-new one.`,
    createWorkspaceForDoc: "Create new Workspace for this PDF",
    deleteDocTitle: "Delete document?",
    deleteDocNote: (title: string) =>
      `Permanently remove “${title}” and its associated study packs?`,
  },
  vi: {
    shelfBadge: (n: number) => `${n} Workspace`,
    searchPlaceholder: "Tìm Workspace & tài liệu cũ…",
    newWorkspace: "Workspace mới",
    uploadNewWorkspace: "Tải PDF (tạo Workspace mới)",
    createWorkspaceTitle: "Tạo Workspace học tập mới",
    workspaceNameLabel: "Tên Workspace",
    workspaceNamePlaceholder: "VD: Giải tích II, Nhập môn AI, Ôn thi cuối kỳ…",
    workspaceColorLabel: "Màu băng keo washi",
    createAndOpen: "Tạo & mở ngay",
    creating: "Đang tạo…",
    save: "Lưu",
    saving: "Đang lưu…",
    workspacesSection: "Kệ sổ Workspace của bạn",
    docsBadge: (n: number) => `${n} PDF`,
    updatedLabel: (date: string) => `Cập nhật ${date}`,
    openWorkspace: "Mở Workspace",
    moreActions: "Tùy chọn khác",
    shareToGroup: "Chia sẻ vào nhóm",
    shareWorkspaceHint: (name: string) =>
      `Chọn nhóm học để chia sẻ trọn bộ “${name}” ở chế độ chỉ đọc (không nhân bản PDF).`,
    renameAndColor: "Đổi tên & màu",
    delete: "Xóa",
    emptyShelfTitle: "Chưa có Workspace nào",
    emptyShelfHint: "Kéo thả tệp PDF bài giảng vào đây để tự động tạo Workspace đầu tiên, hoặc bấm Workspace mới.",
    dropToCreate: "Thả tệp PDF vào đây để tạo Workspace mới",
    dropHint: "Thả tệp .pdf — SylloKite sẽ tự gói vào Workspace mới và mở ngay không gian học.",
    clickOrDropHint: "Nhấp vào đây hoặc kéo thả tệp PDF để bắt đầu học ngay.",
    onlyPdfError: "Chỉ hỗ trợ tải lên tệp PDF (.pdf). Vui lòng thả tệp PDF hợp lệ.",
    emptySearchTitle: "Không tìm thấy Workspace phù hợp",
    emptySearchHint: "Thử từ khóa khác hoặc xóa bộ lọc tìm kiếm.",
    migrationTitle: "Cần chạy migration cơ sở dữ liệu cho Workspace",
    migrationBody:
      "Hãy chạy tệp supabase/migrations/003_folders.sql trên Supabase Cloud SQL Editor để bật kệ Workspace. Tài liệu PDF của bạn vẫn hoạt động bên dưới.",
    renameWorkspaceTitle: "Chỉnh sửa Workspace",
    deleteWorkspaceTitle: "Xóa Workspace?",
    deleteWorkspaceNote: (name: string) =>
      `Workspace “${name}” sẽ bị xóa khỏi kệ. Các tệp PDF bên trong vẫn được giữ an toàn ở mục Tài liệu cũ.`,
    workspaceActionFailed: "Không thể hoàn tất thao tác Workspace. Vui lòng thử lại.",
    docActionFailed: "Không thể cập nhật tài liệu. Vui lòng thử lại.",
    legacySectionTitle: "Tài liệu cũ chưa thuộc Workspace",
    legacySectionHint: "Các tệp PDF cũ chưa nằm trong Workspace nào. Bạn có thể mở trực tiếp hoặc chuyển vào Workspace.",
    moveToWorkspace: "Chuyển vào Workspace",
    moveDocTitle: "Chuyển vào Workspace",
    moveDocHint: (title: string) => `Chọn một Workspace có sẵn cho “${title}”, hoặc tạo Workspace mới cho tệp này.`,
    createWorkspaceForDoc: "Tạo Workspace mới cho tài liệu này",
    deleteDocTitle: "Xóa tài liệu?",
    deleteDocNote: (title: string) =>
      `Xóa vĩnh viễn “${title}” cùng các bộ ôn tập liên quan?`,
  },
} as const;

type ContextMenuState = { folder: Folder; x: number; y: number } | null;

type DialogState =
  | { kind: "editWorkspace"; folder: Folder }
  | { kind: "shareWorkspace"; folder: Folder }
  | { kind: "deleteWorkspace"; folder: Folder }
  | { kind: "moveDoc"; doc: LibraryDocument }
  | { kind: "deleteDoc"; doc: LibraryDocument }
  | null;

function clampMenuPosition(rawX: number, rawY: number, menuHeight = 168): { x: number; y: number } {
  if (typeof window === "undefined") return { x: rawX, y: rawY };
  const menuWidth = 216;
  const pad = 12;
  const x = Math.max(pad, Math.min(rawX, window.innerWidth - menuWidth - pad));
  const y = Math.max(pad, Math.min(rawY, window.innerHeight - menuHeight - pad));
  return { x, y };
}

export function SubjectLibrary() {
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const profile = useAccountProfile();
  const copy = accountCopy[locale];
  const ui = shelfCopy[locale];
  const gn = groupNotesCopy[locale];
  const gCopy = groupsCopy[locale];
  const router = useRouter();

  const [documents, setDocuments] = useState<LibraryDocument[] | null>(null);
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [foldersNotMigrated, setFoldersNotMigrated] = useState(false);
  const [history, setHistory] = useState<StudyHistory | null>(null);

  const [search, setSearch] = useState("");
  const [legacyExpanded, setLegacyExpanded] = useState(false);

  const [showNewWorkspace, setShowNewWorkspace] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [newWorkspaceColor, setNewWorkspaceColor] = useState<FolderColor>("yellow");

  const [menu, setMenu] = useState<ContextMenuState>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogName, setDialogName] = useState("");
  const [dialogColor, setDialogColor] = useState<FolderColor>("yellow");
  const [moveTargetId, setMoveTargetId] = useState<string | null>(null);
  const [shareGroups, setShareGroups] = useState<StudyGroupSummary[] | null>(null);
  const [shareGroupsLoading, setShareGroupsLoading] = useState(false);
  const [shareGroupsNotMigrated, setShareGroupsNotMigrated] = useState(false);
  const [shareMigration007Missing, setShareMigration007Missing] = useState(false);
  const [selectedShareGroupId, setSelectedShareGroupId] = useState<string | null>(null);
  const [shareOwnerNotes, setShareOwnerNotes] = useState(false);
  const [shareDialogError, setShareDialogError] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<
    | "upload"
    | "createWorkspace"
    | "editWorkspace"
    | "shareWorkspace"
    | "deleteWorkspace"
    | "moveDoc"
    | "wrapDoc"
    | "deleteDoc"
    | null
  >(null);
  const [openingWorkspace, startOpeningWorkspace] = useTransition();
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const newWorkspaceInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);

  const uploading = busyAction === "upload" || openingWorkspace;
  const busy = busyAction !== null || openingWorkspace;

  useEffect(() => {
    let active = true;
    fetchLibrary()
      .then((rows) => {
        if (active) setDocuments(rows);
      })
      .catch(() => {
        if (active) setLibraryFailed(true);
      });

    fetchFolders()
      .then((rows) => {
        if (active) {
          setFolders(rows);
          setFoldersNotMigrated(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (isFoldersNotMigratedError(err)) {
          setFoldersNotMigrated(true);
          setFolders([]);
        } else {
          setFolders([]);
        }
      });

    fetchHistory()
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch(() => {
        // Keep shelf usable if study stats cannot be fetched
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (showNewWorkspace) {
      newWorkspaceInputRef.current?.focus();
    }
  }, [showNewWorkspace]);

  // Close context menu on outside click, Escape, scroll, or resize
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
      if (event.key === "Escape" && !busy) setDialog(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dialog, busy]);

  const folderList = useMemo(() => folders ?? [], [folders]);
  const folderMap = useMemo(() => {
    const map = new Map<string, Folder>();
    for (const f of folderList) map.set(f.id, f);
    return map;
  }, [folderList]);

  // Direct PDF count per Workspace
  const docCountByFolder = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of documents ?? []) {
      if (doc.folder_id && folderMap.has(doc.folder_id)) {
        counts.set(doc.folder_id, (counts.get(doc.folder_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [documents, folderMap]);

  const normalizedSearch = search.toLocaleLowerCase(locale).trim();
  const isSearching = normalizedSearch.length > 0;

  const visibleWorkspaces = useMemo(() => {
    if (foldersNotMigrated) return [];
    const list = isSearching
      ? folderList.filter((f) => f.name.toLocaleLowerCase(locale).includes(normalizedSearch))
      : folderList;
    return [...list].sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
    );
  }, [foldersNotMigrated, isSearching, folderList, locale, normalizedSearch]);

  // Legacy PDFs with folder_id = null (or dangling folder_id)
  const legacyDocuments = useMemo(() => {
    if (!documents) return [];
    const unassigned = documents.filter(
      (doc) => !doc.folder_id || !folderMap.has(doc.folder_id),
    );
    if (!isSearching) return unassigned;
    return unassigned.filter((doc) =>
      doc.title.toLocaleLowerCase(locale).includes(normalizedSearch),
    );
  }, [documents, folderMap, isSearching, locale, normalizedSearch]);

  const openMenuAt = useCallback((folder: Folder, x: number, y: number) => {
    const pos = clampMenuPosition(x, y, 168);
    setMenu({ folder, ...pos });
  }, []);

  const openMenuFromButton = (
    event: ReactMouseEvent<HTMLButtonElement>,
    folder: Folder,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    openMenuAt(folder, rect.right - 208, rect.bottom + 6);
  };

  async function handleQuickUpload(file: File) {
    setBusyAction("upload");
    setErrorBanner(null);
    try {
      const result = await uploadPdfIntoNewWorkspace(file);
      addNotification({
        type: "document",
        title: copy.notifDocUploadedTitle,
        message: copy.notifDocUploadedBody(result.workspaceTitle),
        href: result.href,
      });
      startOpeningWorkspace(() => router.push(result.href));
    } catch {
      setErrorBanner(t.uploadFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateWorkspace() {
    const trimmed = newWorkspaceName.trim();
    if (!trimmed) return;
    setBusyAction("createWorkspace");
    setErrorBanner(null);
    try {
      const created = await createFolder({
        name: trimmed,
        color: newWorkspaceColor,
        parent_id: null,
      });
      setFolders((prev) => [created, ...(prev ?? [])]);
      setNewWorkspaceName("");
      setShowNewWorkspace(false);
      startOpeningWorkspace(() => router.push(`/workspace/folder/${created.id}`));
    } catch (err) {
      if (isFoldersNotMigratedError(err)) {
        setFoldersNotMigrated(true);
        setShowNewWorkspace(false);
      } else {
        setErrorBanner(ui.workspaceActionFailed);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveWorkspaceEdit() {
    if (dialog?.kind !== "editWorkspace") return;
    const trimmed = dialogName.trim();
    if (!trimmed) return;
    setBusyAction("editWorkspace");
    setErrorBanner(null);
    try {
      const updated = await updateFolder(dialog.folder.id, {
        name: trimmed,
        color: dialogColor,
      });
      setFolders((prev) => (prev ?? []).map((f) => (f.id === updated.id ? updated : f)));
      setDialog(null);
    } catch {
      setErrorBanner(ui.workspaceActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  function openShareWorkspaceDialog(target: Folder) {
    setMenu(null);
    setShareDialogError(null);
    setShareGroups(null);
    setShareGroupsNotMigrated(false);
    setShareMigration007Missing(false);
    setSelectedShareGroupId(null);
    setShareOwnerNotes(false);
    setShareGroupsLoading(true);
    setDialog({ kind: "shareWorkspace", folder: target });

    fetchGroups()
      .then((rows) => {
        setShareGroups(rows);
        if (rows.length > 0) setSelectedShareGroupId(rows[0].id);
      })
      .catch((err) => {
        if (isGroupsNotMigratedError(err)) {
          setShareGroupsNotMigrated(true);
        } else {
          setShareDialogError(gn.shareLoadFailed);
        }
      })
      .finally(() => setShareGroupsLoading(false));
  }

  async function handleConfirmShareWorkspace() {
    if (dialog?.kind !== "shareWorkspace" || !selectedShareGroupId) return;
    const targetFolder = dialog.folder;
    const targetGroup = shareGroups?.find((g) => g.id === selectedShareGroupId) ?? null;
    setBusyAction("shareWorkspace");
    setShareDialogError(null);
    try {
      await shareFolderToGroup(selectedShareGroupId, targetFolder.id, shareOwnerNotes);
      setDialog(null);
      addNotification({
        type: "document",
        title: gCopy.toastWorkspaceSharedTitle,
        message: gCopy.toastWorkspaceSharedBody(targetFolder.name, targetGroup?.name ?? ""),
        href: `/groups/${selectedShareGroupId}`,
      });
    } catch (err) {
      if (isSharedWorkspacesNotMigratedError(err)) {
        setShareMigration007Missing(true);
      } else if (isGroupsNotMigratedError(err)) {
        setShareGroupsNotMigrated(true);
      } else {
        setShareDialogError(gCopy.errors.shareFailed);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDeleteWorkspace() {
    if (dialog?.kind !== "deleteWorkspace") return;
    const target = dialog.folder;
    setBusyAction("deleteWorkspace");
    setErrorBanner(null);
    try {
      await deleteFolder(target.id);
      removeRecentWorkspace(target.id);
      setDialog(null);
      const [freshFolders, freshDocs] = await Promise.all([
        fetchFolders().catch(() => null),
        fetchLibrary().catch(() => null),
      ]);
      if (freshFolders) {
        setFolders(freshFolders);
      } else {
        setFolders((prev) => (prev ?? []).filter((f) => f.id !== target.id));
      }
      if (freshDocs) {
        setDocuments(freshDocs);
      } else {
        setDocuments(
          (prev) =>
            prev?.map((d) => (d.folder_id === target.id ? { ...d, folder_id: null } : d)) ?? null,
        );
      }
    } catch {
      setErrorBanner(ui.workspaceActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMoveLegacyDoc() {
    if (dialog?.kind !== "moveDoc" || !moveTargetId) return;
    const docId = dialog.doc.id;
    setBusyAction("moveDoc");
    setErrorBanner(null);
    try {
      const updated = await updateDocument(docId, { folder_id: moveTargetId });
      setDocuments(
        (prev) =>
          prev?.map((d) => (d.id === updated.id ? { ...d, folder_id: updated.folder_id } : d)) ??
          null,
      );
      setDialog(null);
    } catch {
      setErrorBanner(ui.docActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWrapLegacyDocIntoNewWorkspace(doc: LibraryDocument) {
    setBusyAction("wrapDoc");
    setErrorBanner(null);
    try {
      const cleanName = doc.title.replace(/\.pdf$/i, "").trim().slice(0, 80) || "Workspace";
      const created = await createFolder({
        name: cleanName,
        color: pickWorkspaceColor(cleanName),
        parent_id: null,
      });
      await updateDocument(doc.id, { folder_id: created.id });
      setDialog(null);
      startOpeningWorkspace(() =>
        router.push(`/workspace/folder/${created.id}?doc=${encodeURIComponent(doc.id)}`),
      );
    } catch {
      setErrorBanner(ui.docActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDeleteDoc() {
    if (dialog?.kind !== "deleteDoc") return;
    const targetId = dialog.doc.id;
    setBusyAction("deleteDoc");
    setErrorBanner(null);
    try {
      await deleteDocument(targetId);
      setDocuments((prev) => prev?.filter((d) => d.id !== targetId) ?? []);
      setDialog(null);
    } catch {
      setErrorBanner(copy.deleteFailed);
    } finally {
      setBusyAction(null);
    }
  }

  const displayName = (profile?.display_name || "").trim();
  const pageTitle = displayName ? `${copy.library} · ${displayName}` : copy.myLibrary;

  const packCount = history
    ? String(history.study_packs.length)
    : documents
      ? String(documents.reduce((sum, doc) => sum + (doc.study_packs[0]?.count ?? 0), 0))
      : "—";

  const cardStats = history
    ? `${history.flashcard_summary.mastered} / ${history.flashcard_summary.review}`
    : "—";

  const validAttempts = (history?.quiz_attempts ?? []).filter((a) => a.total_questions > 0);
  const quizAvg =
    validAttempts.length > 0
      ? `${Math.round(
          (validAttempts.reduce((sum, a) => sum + a.score / a.total_questions, 0) /
            validAttempts.length) *
            100,
        )}%`
      : "—";

  const stats = [
    {
      label: copy.statDocuments,
      value: documents ? String(documents.length) : "—",
      tag: "bg-hl-sky text-hl-sky-ink",
    },
    {
      label: copy.statPacks,
      value: packCount,
      tag: "bg-hl-mint text-hl-mint-ink",
    },
    {
      label: copy.statCards,
      value: cardStats,
      tag: "bg-hl-yellow text-hl-yellow-ink",
    },
    {
      label: copy.statQuizAvg,
      value: quizAvg,
      tag: "bg-hl-pink text-hl-pink-ink",
    },
  ];

  const isLoading = (documents === null || folders === null) && !libraryFailed;
  const showLegacyOpen =
    legacyExpanded || isSearching || (folderList.length === 0 && legacyDocuments.length > 0);

  const resetDragState = () => {
    dragCounterRef.current = 0;
    setIsDragging(false);
  };

  const handleEmptyDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (busy || isSearching) return;
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current += 1;
    setIsDragging(true);
  };

  const handleEmptyDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (busy || isSearching) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!isDragging) setIsDragging(true);
  };

  const handleEmptyDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (busy || isSearching) return;
    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    const related = event.relatedTarget as Node | null;
    if (dragCounterRef.current === 0 || (related && !event.currentTarget.contains(related))) {
      resetDragState();
    }
  };

  const handleEmptyDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (isSearching) return;
    event.preventDefault();
    event.stopPropagation();
    resetDragState();
    if (busy) return;
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setErrorBanner(ui.onlyPdfError);
      addNotification({
        type: "warning",
        title: copy.notifInvalidPdfTitle,
        message: copy.notifInvalidPdfBody,
      });
      return;
    }
    void handleQuickUpload(file);
  };

  const formatShortDate = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { month: "short", day: "numeric" });

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">{pageTitle}</h1>
        {!foldersNotMigrated && folders && (
          <span className="rounded-full border border-hl-yellow-line bg-hl-yellow px-3 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink">
            {ui.shelfBadge(folders.length)}
          </span>
        )}
      </div>

      {/* Real 4-metric Study Stats Strip */}
      <section
        aria-label={copy.studyNav}
        className="paper-card mb-6 grid grid-cols-2 overflow-hidden lg:grid-cols-4"
      >
        {stats.map((item, idx) => (
          <div
            key={item.label}
            className={`px-4 py-3.5 sm:px-5 sm:py-4 ${
              idx === 0
                ? "border-b border-r border-line lg:border-b-0"
                : idx === 1
                  ? "border-b border-line lg:border-b-0 lg:border-r"
                  : idx === 2
                    ? "border-r border-line"
                    : ""
            }`}
          >
            <span
              className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${item.tag}`}
            >
              {item.label}
            </span>
            <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-ink">
              {item.value}
            </p>
          </div>
        ))}
      </section>

      {/* Graceful fallback banner when 003_folders.sql has not been applied */}
      {foldersNotMigrated && (
        <div
          role="status"
          className="mb-5 flex items-start gap-3 rounded-2xl border border-warning-line bg-warning-soft px-4 py-3.5 text-warning"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 text-xs leading-relaxed">
            <p className="font-semibold">{ui.migrationTitle}</p>
            <p className="mt-0.5 opacity-95">{ui.migrationBody}</p>
          </div>
        </div>
      )}

      {/* Main Workspace Shelf ("Kệ sổ Workspace") */}
      <section className="paper-card relative">
        <WashiTape variant="sky" className="-top-2.5 left-10 -rotate-1" />
        <PaperclipIcon className="pointer-events-none absolute right-4 top-3.5 h-5 w-5 rotate-12 text-subtle/70" />

        {/* Shelf Toolbar: Search + New Workspace + Quick Upload PDF */}
        <div className="border-b border-line px-4 pb-4 pt-5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2.5 pr-5">
            <div className="relative min-w-[200px] flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle"
              />
              <input
                placeholder={foldersNotMigrated ? copy.search : ui.searchPlaceholder}
                aria-label={foldersNotMigrated ? copy.search : ui.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-xl border border-line-strong bg-canvas py-2 pl-9 pr-8 text-sm text-ink transition focus:border-accent"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label={copy.clearSearch}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-subtle hover:bg-inset hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!foldersNotMigrated && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowNewWorkspace((open) => !open);
                    setErrorBanner(null);
                  }}
                  aria-expanded={showNewWorkspace}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-hl-yellow-line bg-hl-yellow px-3.5 py-2 text-xs font-semibold text-hl-yellow-ink shadow-2xs transition hover:brightness-95 disabled:opacity-60"
                >
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{ui.newWorkspace}</span>
                </button>
              )}

              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover focus-within:ring-2 focus-within:ring-accent has-disabled:cursor-default has-disabled:opacity-75">
                {uploading ? (
                  <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                ) : (
                  <Upload aria-hidden="true" className="size-3.5" />
                )}
                <span aria-live="polite">
                  {openingWorkspace
                    ? copy.openingWorkspace
                    : uploading
                      ? t.uploading
                      : ui.uploadNewWorkspace}
                </span>
                <input
                  ref={fileInputRef}
                  className="sr-only"
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void handleQuickUpload(file);
                  }}
                />
              </label>
            </div>
          </div>
        </div>

        {/* Inline + New Workspace Creator */}
        {showNewWorkspace && !foldersNotMigrated && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateWorkspace();
            }}
            className="border-b border-line bg-paper-alt/80 px-4 py-4 sm:px-5"
          >
            <h2 className="font-display text-lg tracking-wide text-ink">
              {ui.createWorkspaceTitle}
            </h2>

            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="new-workspace-name" className="block text-xs font-semibold text-muted">
                  {ui.workspaceNameLabel}
                </label>
                <input
                  ref={newWorkspaceInputRef}
                  id="new-workspace-name"
                  type="text"
                  maxLength={80}
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  placeholder={ui.workspaceNamePlaceholder}
                  disabled={busy}
                  className="mt-1 w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-accent"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-muted">
                  {ui.workspaceColorLabel}
                </span>
                <div
                  className="mt-1 flex items-center gap-2"
                  role="radiogroup"
                  aria-label={ui.workspaceColorLabel}
                >
                  {WORKSPACE_COLORS.map((color) => {
                    const tone = WORKSPACE_TONE[color];
                    const selected = newWorkspaceColor === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={locale === "vi" ? tone.labelVi : tone.labelEn}
                        onClick={() => setNewWorkspaceColor(color)}
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${tone.swatch} ${
                          selected
                            ? "ring-2 ring-accent ring-offset-2 ring-offset-paper-alt"
                            : "opacity-85 hover:opacity-100"
                        }`}
                      >
                        {selected && <HandCheckIcon className="h-4 w-4" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={busy || !newWorkspaceName.trim()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-60"
                >
                  {busyAction === "createWorkspace" && (
                    <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                  )}
                  {busyAction === "createWorkspace" ? ui.creating : ui.createAndOpen}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowNewWorkspace(false);
                    setNewWorkspaceName("");
                  }}
                  className="min-h-9 rounded-xl border border-line-strong px-3 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                >
                  {copy.cancel}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Shelf Body */}
        <div className="px-4 py-5 sm:px-5 sm:py-6">
          {(errorBanner || libraryFailed) && (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
            >
              {errorBanner ?? copy.loadFailed}
            </p>
          )}

          {isLoading && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" role="status" aria-label={copy.loading}>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-36 rounded-2xl bg-inset motion-safe:animate-pulse" />
              ))}
            </div>
          )}

          {/* Workspaces Shelf Grid */}
          {!isLoading && visibleWorkspaces.length > 0 && (
            <div>
              <div className="mb-3.5 flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle">
                  {ui.workspacesSection}
                </h2>
                <span className="font-mono text-xs tabular-nums text-subtle">
                  {visibleWorkspaces.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {visibleWorkspaces.map((workspace) => {
                  const tone = WORKSPACE_TONE[workspace.color] ?? WORKSPACE_TONE.yellow;
                  const docCount = docCountByFolder.get(workspace.id) ?? 0;

                  return (
                    <div
                      key={workspace.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openMenuAt(workspace, e.clientX, e.clientY);
                      }}
                      className="group relative flex flex-col justify-between rounded-2xl border border-line bg-paper-alt/75 p-4 pt-5 shadow-[1px_3px_10px_rgba(43,43,43,0.05)] transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface hover:shadow-[var(--sk-paper-shadow-lift)]"
                    >
                      <WashiTape variant={workspace.color} className="-top-2 left-5 -rotate-1" />

                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/workspace/folder/${workspace.id}`}
                          className="flex min-w-0 flex-1 items-start gap-3"
                        >
                          <span
                            aria-hidden="true"
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${tone.swatch}`}
                          >
                            <FolderIcon className="h-5 w-5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <h3 className="line-clamp-2 font-display text-xl leading-snug tracking-wide text-ink group-hover:text-accent">
                              {workspace.name}
                              <NavigationHint label={copy.openingWorkspace} />
                            </h3>
                          </div>
                        </Link>

                        <button
                          type="button"
                          aria-label={`${ui.moreActions}: ${workspace.name}`}
                          aria-haspopup="menu"
                          onClick={(e) => openMenuFromButton(e, workspace)}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>

                      <Link
                        href={`/workspace/folder/${workspace.id}`}
                        className="mt-4 flex items-center justify-between gap-2 border-t border-dashed border-line pt-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${tone.bg} ${tone.ink}`}
                          >
                            {ui.docsBadge(docCount)}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-subtle">
                            {ui.updatedLabel(formatShortDate(workspace.updated_at))}
                          </span>
                        </div>
                        <ArrowRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 text-accent transition-transform group-hover:translate-x-0.5"
                        />
                      </Link>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Empty Shelf / Drag-and-Drop Auto-Create Workspace Zone */}
          {!isLoading && visibleWorkspaces.length === 0 && (
            isSearching ? (
              <div className="sticky-note my-2 p-6 text-center">
                <p className="font-display text-lg text-ink">{ui.emptySearchTitle}</p>
                <p className="mt-1 text-xs text-muted">{ui.emptySearchHint}</p>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={busy ? -1 : 0}
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) fileInputRef.current?.click();
                }}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !busy) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragEnter={handleEmptyDragEnter}
                onDragOver={handleEmptyDragOver}
                onDragLeave={handleEmptyDragLeave}
                onDrop={handleEmptyDrop}
                className={`group my-2 flex w-full select-none flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-9 text-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:py-11 ${
                  busy
                    ? "cursor-default border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] opacity-80 shadow-[var(--sk-paper-shadow)]"
                    : isDragging
                      ? "-translate-y-0.5 rotate-0 cursor-copy border-accent bg-accent-soft shadow-[var(--sk-paper-shadow-lift)] ring-4 ring-accent/15"
                      : "-rotate-[0.4deg] cursor-pointer border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] shadow-[var(--sk-paper-shadow)] hover:-translate-y-0.5 hover:rotate-0 hover:border-accent-line hover:bg-surface hover:shadow-[var(--sk-paper-shadow-lift)]"
                }`}
              >
                <div className="pointer-events-none flex flex-col items-center">
                  <span
                    aria-hidden="true"
                    className={`mb-3 flex h-12 w-12 items-center justify-center rounded-xl border transition-transform ${
                      isDragging
                        ? "scale-110 border-accent-line bg-surface text-accent"
                        : "border-[var(--sk-sticky-line)] bg-surface/85 text-accent group-hover:scale-105"
                    }`}
                  >
                    {uploading ? (
                      <LoaderCircle className="h-6 w-6 motion-safe:animate-spin" />
                    ) : (
                      <Upload className="h-6 w-6" />
                    )}
                  </span>

                  <p className="font-display text-2xl text-ink">
                    {isDragging
                      ? ui.dropToCreate
                      : uploading
                        ? openingWorkspace
                          ? copy.openingWorkspace
                          : t.uploading
                        : ui.emptyShelfTitle}
                  </p>
                  <p className="mt-1 max-w-md text-xs text-muted">
                    {isDragging ? ui.dropHint : ui.emptyShelfHint}
                  </p>
                  {!isDragging && !uploading && (
                    <span className="mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-line-strong/60 bg-surface/85 px-3 py-1 text-[11px] font-semibold text-accent">
                      <Upload aria-hidden="true" className="h-3 w-3" />
                      <span>{ui.clickOrDropHint}</span>
                    </span>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      </section>

      {/* Collapsible Backward-Compatibility Section: Legacy Unassigned PDFs (hidden when 0) */}
      {!isLoading && legacyDocuments.length > 0 && (
        <section className="paper-card mt-6 overflow-hidden">
          <button
            type="button"
            onClick={() => setLegacyExpanded((open) => !open)}
            aria-expanded={showLegacyOpen}
            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-paper-alt/60 sm:px-5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {showLegacyOpen ? (
                <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
              ) : (
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl tracking-wide text-ink">
                    {ui.legacySectionTitle}
                  </h2>
                  <span className="rounded-full bg-paper-alt px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-subtle">
                    {legacyDocuments.length}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">{ui.legacySectionHint}</p>
              </div>
            </div>
          </button>

          {showLegacyOpen && (
            <div className="border-t border-line px-4 py-3 sm:px-5">
              <ul className="divide-y divide-dashed divide-line">
                {legacyDocuments.map((doc) => (
                  <li
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"
                      >
                        <FileText className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/workspace/${doc.id}`}
                            className="break-words text-sm font-semibold text-accent hover:underline"
                          >
                            {doc.title}
                            <NavigationHint label={copy.loading} />
                          </Link>
                          {doc.is_seed_protected && (
                            <span className="rounded-full border border-hl-mint-line bg-hl-mint px-2 py-0.5 text-[11px] font-medium text-hl-mint-ink">
                              {copy.protectedDocument}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-xs tabular-nums text-subtle">
                          {t.pages(doc.page_count)} ·{" "}
                          {new Date(doc.created_at).toLocaleDateString(locale)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {!foldersNotMigrated && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setMoveTargetId(folderList[0]?.id ?? null);
                            setDialog({ kind: "moveDoc", doc });
                          }}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-hl-sky-line bg-hl-sky px-3 py-1 text-xs font-semibold text-hl-sky-ink transition hover:brightness-95 disabled:opacity-50"
                        >
                          <FolderInput aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>{ui.moveToWorkspace}</span>
                        </button>
                      )}
                      {!doc.is_seed_protected && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDialog({ kind: "deleteDoc", doc })}
                          aria-label={`${ui.delete}: ${doc.title}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-subtle transition hover:bg-danger-soft hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Floating Context Menu for Workspace Cards */}
      {menu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 w-52 rounded-xl border border-line-strong bg-surface p-1.5 shadow-[var(--sk-paper-shadow-lift)]"
        >
          <Link
            role="menuitem"
            href={`/workspace/folder/${menu.folder.id}`}
            onClick={() => setMenu(null)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset"
          >
            <FolderOpen aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
            <span>{ui.openWorkspace}</span>
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => openShareWorkspaceDialog(menu.folder)}
            className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-hl-pink/55 hover:text-hl-pink-ink"
          >
            <Share2 aria-hidden="true" className="h-3.5 w-3.5 text-hl-pink-ink" />
            <span>{ui.shareToGroup}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = menu.folder;
              setMenu(null);
              setDialogName(target.name);
              setDialogColor(target.color);
              setDialog({ kind: "editWorkspace", folder: target });
            }}
            className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset"
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
            <span>{ui.renameAndColor}</span>
          </button>
          <div className="my-1 border-t border-line" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = menu.folder;
              setMenu(null);
              setDialog({ kind: "deleteWorkspace", folder: target });
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-danger transition hover:bg-danger-soft"
          >
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{ui.delete}</span>
          </button>
        </div>
      )}

      {/* Action Modals */}
      {dialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/45 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!busy) setDialog(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="paper-card w-full max-w-md p-5"
          >
            {dialog.kind === "editWorkspace" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveWorkspaceEdit();
                }}
              >
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.renameWorkspaceTitle}
                </h2>
                <div className="mt-4">
                  <label htmlFor="edit-ws-name" className="block text-xs font-semibold text-muted">
                    {ui.workspaceNameLabel}
                  </label>
                  <input
                    id="edit-ws-name"
                    type="text"
                    autoFocus
                    maxLength={80}
                    value={dialogName}
                    onChange={(e) => setDialogName(e.target.value)}
                    disabled={busy}
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2 text-sm text-ink focus:border-accent"
                  />
                </div>
                <div className="mt-4">
                  <span className="block text-xs font-semibold text-muted">
                    {ui.workspaceColorLabel}
                  </span>
                  <div className="mt-1.5 flex items-center gap-2.5" role="radiogroup">
                    {WORKSPACE_COLORS.map((color) => {
                      const tone = WORKSPACE_TONE[color];
                      const selected = dialogColor === color;
                      return (
                        <button
                          key={color}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={locale === "vi" ? tone.labelVi : tone.labelEn}
                          onClick={() => setDialogColor(color)}
                          className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${tone.swatch} ${
                            selected
                              ? "ring-2 ring-accent ring-offset-2 ring-offset-surface"
                              : "opacity-85 hover:opacity-100"
                          }`}
                        >
                          {selected && <HandCheckIcon className="h-4 w-4" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !dialogName.trim()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                  >
                    {busyAction === "editWorkspace" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "editWorkspace" ? ui.saving : ui.save}
                  </button>
                </div>
              </form>
            )}

            {dialog.kind === "shareWorkspace" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.shareToGroup}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {ui.shareWorkspaceHint(dialog.folder.name)}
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

                {shareMigration007Missing && (
                  <p className="mt-4 rounded-xl border border-warning-line bg-warning-soft px-3 py-2 text-xs text-warning">
                    {gCopy.sharedWorkspacesMigrationBody}
                  </p>
                )}

                {shareDialogError && (
                  <p role="alert" className="mt-3 text-xs font-medium text-danger">
                    {shareDialogError}
                  </p>
                )}

                {!shareGroupsLoading && !shareGroupsNotMigrated && shareGroups && (
                  <>
                    {shareGroups.length === 0 ? (
                      <div className="mt-4 rounded-xl border border-dashed border-line bg-paper-alt px-3.5 py-3 text-xs text-muted">
                        <p className="font-semibold text-ink">{gn.noGroupsTitle}</p>
                        <p className="mt-1">{gn.noGroupsBody}</p>
                        <Link
                          href="/groups"
                          className="mt-2.5 inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                        >
                          <span>{gCopy.createGroupButton}</span>
                          <ArrowRight aria-hidden="true" className="h-3 w-3" />
                        </Link>
                      </div>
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
                              {gCopy.shareWorkspaceNotesLabel}
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-snug text-muted">
                              {gCopy.shareWorkspaceNotesHint}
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
                    disabled={busy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  {shareGroups && shareGroups.length > 0 && (
                    <button
                      type="button"
                      disabled={busy || !selectedShareGroupId}
                      onClick={() => void handleConfirmShareWorkspace()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                    >
                      {busyAction === "shareWorkspace" && (
                        <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>
                        {busyAction === "shareWorkspace" ? gn.sharingAction : gn.shareAction}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {dialog.kind === "deleteWorkspace" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.deleteWorkspaceTitle}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {ui.deleteWorkspaceNote(dialog.folder.name)}
                </p>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmDeleteWorkspace()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-danger-soft px-4 py-2 text-xs font-semibold text-danger ring-1 ring-danger-line hover:opacity-90 disabled:opacity-60"
                  >
                    {busyAction === "deleteWorkspace" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "deleteWorkspace" ? copy.deleting : copy.confirmDelete}
                  </button>
                </div>
              </div>
            )}

            {dialog.kind === "moveDoc" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.moveDocTitle}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {ui.moveDocHint(dialog.doc.title)}
                </p>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleWrapLegacyDocIntoNewWorkspace(dialog.doc)}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-hl-yellow-line bg-hl-yellow px-3.5 py-2.5 text-xs font-semibold text-hl-yellow-ink transition hover:brightness-95 disabled:opacity-60"
                >
                  {busyAction === "wrapDoc" ? (
                    <LoaderCircle aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
                  ) : (
                    <FolderPlus aria-hidden="true" className="h-4 w-4" />
                  )}
                  <span>{ui.createWorkspaceForDoc}</span>
                </button>

                {folderList.length > 0 && (
                  <div className="mt-3 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                    {folderList.map((ws) => {
                      const tone = WORKSPACE_TONE[ws.color] ?? WORKSPACE_TONE.yellow;
                      const selected = moveTargetId === ws.id;
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          onClick={() => setMoveTargetId(ws.id)}
                          className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition ${
                            selected
                              ? "border-accent bg-accent-soft font-semibold text-ink"
                              : "border-line bg-paper-alt text-ink hover:border-line-strong"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-2.5 w-2.5 shrink-0 rounded-full border ${tone.swatch}`}
                          />
                          <span className="truncate">{ws.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  {folderList.length > 0 && (
                    <button
                      type="button"
                      disabled={busy || !moveTargetId}
                      onClick={() => void handleMoveLegacyDoc()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                    >
                      {busyAction === "moveDoc" && (
                        <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                      )}
                      <span>{busyAction === "moveDoc" ? ui.saving : ui.moveToWorkspace}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {dialog.kind === "deleteDoc" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.deleteDocTitle}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {ui.deleteDocNote(dialog.doc.title)}
                </p>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDialog(null)}
                    className="min-h-9 rounded-xl border border-line-strong px-3.5 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmDeleteDoc()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-danger-soft px-4 py-2 text-xs font-semibold text-danger ring-1 ring-danger-line hover:opacity-90 disabled:opacity-60"
                  >
                    {busyAction === "deleteDoc" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "deleteDoc" ? copy.deleting : copy.confirmDelete}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
