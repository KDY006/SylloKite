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
  ArrowUp,
  BookOpen,
  ChevronRight,
  FileText,
  Folder as FolderIcon,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Home,
  LoaderCircle,
  MoreVertical,
  Pencil,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { NavigationHint, useAccountProfile } from "./AccountNav";
import { FolderChatDrawer } from "./FolderChatDrawer";
import { HandCheckIcon, PaperclipIcon, WashiTape } from "./JournalDecor";
import { usePreferences } from "./Preferences";
import { useStudyTools } from "./StudyToolsProvider";
import { accountCopy } from "@/lib/account-copy";
import { groupNotesCopy } from "@/lib/group-notes-copy";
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
  shareDocumentToGroup,
  updateDocument,
  updateFolder,
  uploadPdf,
} from "@/lib/api";
import type {
  Folder,
  FolderColor,
  LibraryDocument,
  StudyGroupSummary,
  StudyHistory,
} from "@/lib/types";

const FOLDER_COLORS: FolderColor[] = ["yellow", "mint", "pink", "sky"];

const FOLDER_TONE: Record<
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

const libraryCopy = {
  en: {
    breadcrumbLabel: "Folder path",
    rootCrumb: "Library",
    upOneLevel: "Up one level",
    searchPlaceholder: "Search folders & documents…",
    searchingAll: "Showing matches across all folders",
    newFolder: "New folder",
    createFolderTitle: "Create subject folder",
    creatingIn: (name: string) => `Inside “${name}”`,
    folderNameLabel: "Folder name",
    folderNamePlaceholder: "e.g. Calculus II, Macroeconomics…",
    folderColorLabel: "Highlighter color",
    create: "Create",
    creating: "Creating…",
    save: "Save",
    saving: "Saving…",
    foldersSection: "Folders",
    documentsSection: "Documents",
    docsBadge: (n: number) => `${n} PDF${n === 1 ? "" : "s"}`,
    subfoldersBadge: (n: number) => `${n} ${n === 1 ? "folder" : "folders"}`,
    openFolderHint: "Double-click to open",
    moreActions: "More actions",
    open: "Open",
    openWorkspace: "Open workspace",
    rename: "Rename",
    renameAndColor: "Rename & color",
    moveToFolder: "Move to folder",
    delete: "Delete",
    emptyFolderTitle: "This folder is empty",
    emptyFolderHint: "Create a subfolder or upload a PDF right into this folder.",
    dropToUpload: (name: string) => `Drop PDF here to upload to ${name}`,
    dropHint: "Release your .pdf file to add it straight into this folder.",
    clickOrDropHint: "Click here or drag & drop a PDF file to upload.",
    onlyPdfError: "Only PDF files (.pdf) can be uploaded. Please drop a valid PDF.",
    emptySearchTitle: "No matching folders or documents",
    emptySearchHint: "Try a different keyword or clear the search filter.",
    uploadToFolder: (name: string) => `Upload PDF to ${name}`,
    migrationTitle: "Subject folders need a quick database migration",
    migrationBody:
      "Run supabase/migrations/003_folders.sql on your Supabase Cloud SQL editor to enable subject folders. Your PDF documents still work normally below.",
    renameFolderTitle: "Edit folder",
    renameDocTitle: "Rename document",
    docTitleLabel: "Document title",
    moveDocTitle: "Move document",
    moveDocHint: (title: string) => `Choose a destination for “${title}”.`,
    rootDestination: "Library (Root)",
    currentBadge: "Current",
    deleteFolderTitle: "Delete folder?",
    deleteFolderNote: (name: string) =>
      `“${name}” will be removed. Any PDFs inside will stay safe and move back to Library root.`,
    deleteDocTitle: "Delete document?",
    deleteDocNote: (title: string) =>
      `Permanently remove “${title}” and its associated study packs?`,
    protectedRenameHint: "System sample documents cannot be renamed or deleted.",
    folderActionFailed: "Could not complete that folder action. Please try again.",
    docActionFailed: "Could not update that document. Please try again.",
    inFolderTag: (name: string) => `In ${name}`,
  },
  vi: {
    breadcrumbLabel: "Đường dẫn thư mục",
    rootCrumb: "Thư viện",
    upOneLevel: "Lên một cấp",
    searchPlaceholder: "Tìm thư mục & tài liệu…",
    searchingAll: "Đang hiển thị kết quả trên toàn bộ thư viện",
    newFolder: "Thư mục mới",
    createFolderTitle: "Tạo thư mục môn học",
    creatingIn: (name: string) => `Trong “${name}”`,
    folderNameLabel: "Tên thư mục",
    folderNamePlaceholder: "VD: Giải tích II, Kinh tế vĩ mô…",
    folderColorLabel: "Màu bút nhớ",
    create: "Tạo",
    creating: "Đang tạo…",
    save: "Lưu",
    saving: "Đang lưu…",
    foldersSection: "Thư mục",
    documentsSection: "Tài liệu PDF",
    docsBadge: (n: number) => `${n} PDF`,
    subfoldersBadge: (n: number) => `${n} thư mục`,
    openFolderHint: "Nhấn đúp để mở",
    moreActions: "Tùy chọn khác",
    open: "Mở",
    openWorkspace: "Mở không gian học",
    rename: "Đổi tên",
    renameAndColor: "Đổi tên & màu",
    moveToFolder: "Chuyển vào thư mục",
    delete: "Xóa",
    emptyFolderTitle: "Thư mục này đang trống",
    emptyFolderHint: "Hãy tạo thư mục con hoặc tải tệp PDF trực tiếp vào đây.",
    dropToUpload: (name: string) => `Thả tệp PDF vào đây để tải lên ${name}`,
    dropHint: "Thả tệp .pdf để tải trực tiếp vào thư mục này.",
    clickOrDropHint: "Nhấp vào đây hoặc kéo thả tệp PDF để tải lên ngay.",
    onlyPdfError: "Chỉ hỗ trợ tải lên tệp PDF (.pdf). Vui lòng thả tệp PDF hợp lệ.",
    emptySearchTitle: "Không tìm thấy thư mục hay tài liệu phù hợp",
    emptySearchHint: "Thử từ khóa khác hoặc xóa bộ lọc tìm kiếm.",
    uploadToFolder: (name: string) => `Tải PDF vào ${name}`,
    migrationTitle: "Cần chạy migration cơ sở dữ liệu cho Thư mục môn học",
    migrationBody:
      "Hãy chạy tệp supabase/migrations/003_folders.sql trên Supabase Cloud SQL Editor để bật tính năng thư mục. Tài liệu PDF của bạn vẫn hoạt động bình thường bên dưới.",
    renameFolderTitle: "Chỉnh sửa thư mục",
    renameDocTitle: "Đổi tên tài liệu",
    docTitleLabel: "Tiêu đề tài liệu",
    moveDocTitle: "Di chuyển tài liệu",
    moveDocHint: (title: string) => `Chọn thư mục đích cho “${title}”.`,
    rootDestination: "Thư viện (Gốc)",
    currentBadge: "Hiện tại",
    deleteFolderTitle: "Xóa thư mục?",
    deleteFolderNote: (name: string) =>
      `Thư mục “${name}” sẽ bị xóa. Các tệp PDF bên trong vẫn được giữ nguyên và chuyển về thư mục gốc.`,
    deleteDocTitle: "Xóa tài liệu?",
    deleteDocNote: (title: string) =>
      `Xóa vĩnh viễn “${title}” cùng các bộ ôn tập liên quan?`,
    protectedRenameHint: "Tài liệu mẫu hệ thống không thể đổi tên hoặc xóa.",
    folderActionFailed: "Không thể hoàn tất thao tác thư mục. Vui lòng thử lại.",
    docActionFailed: "Không thể cập nhật tài liệu. Vui lòng thử lại.",
    inFolderTag: (name: string) => `Trong ${name}`,
  },
} as const;

type ContextMenuState =
  | { kind: "folder"; item: Folder; x: number; y: number }
  | { kind: "doc"; item: LibraryDocument; x: number; y: number }
  | null;

type DialogState =
  | { kind: "editFolder"; folder: Folder }
  | { kind: "deleteFolder"; folder: Folder }
  | { kind: "renameDoc"; doc: LibraryDocument }
  | { kind: "moveDoc"; doc: LibraryDocument }
  | { kind: "shareToGroup"; doc: LibraryDocument }
  | { kind: "deleteDoc"; doc: LibraryDocument }
  | null;

function clampMenuPosition(rawX: number, rawY: number, menuHeight = 200): { x: number; y: number } {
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
  const ui = libraryCopy[locale];
  const gn = groupNotesCopy[locale];
  const router = useRouter();

  const [documents, setDocuments] = useState<LibraryDocument[] | null>(null);
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [foldersNotMigrated, setFoldersNotMigrated] = useState(false);
  const [history, setHistory] = useState<StudyHistory | null>(null);

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [folderChatOpen, setFolderChatOpen] = useState(false);
  const [search, setSearch] = useState("");

  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderColor, setNewFolderColor] = useState<FolderColor>("yellow");

  const [menu, setMenu] = useState<ContextMenuState>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogName, setDialogName] = useState("");
  const [dialogColor, setDialogColor] = useState<FolderColor>("yellow");
  const [moveTargetId, setMoveTargetId] = useState<string | null>(null);

  const [shareGroups, setShareGroups] = useState<StudyGroupSummary[] | null>(null);
  const [shareGroupsLoading, setShareGroupsLoading] = useState(false);
  const [shareGroupsNotMigrated, setShareGroupsNotMigrated] = useState(false);
  const [shareGroupsError, setShareGroupsError] = useState<string | null>(null);
  const [selectedShareGroupId, setSelectedShareGroupId] = useState<string | null>(null);
  const [shareOwnerNotes, setShareOwnerNotes] = useState(false);

  const [busyAction, setBusyAction] = useState<
    | "upload"
    | "createFolder"
    | "editFolder"
    | "deleteFolder"
    | "renameDoc"
    | "moveDoc"
    | "shareToGroup"
    | "deleteDoc"
    | null
  >(null);
  const [openingDocument, startOpeningDocument] = useTransition();
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const newFolderInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);

  const uploading = busyAction === "upload" || openingDocument;
  const busy = busyAction !== null || openingDocument;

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
          // Graceful fallback: keep documents usable even if folders endpoint fails.
          setFolders([]);
        }
      });

    fetchHistory()
      .then((data) => {
        if (active) setHistory(data);
      })
      .catch(() => {
        // Keep library usable if study stats cannot be fetched.
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (showNewFolder) {
      newFolderInputRef.current?.focus();
    }
  }, [showNewFolder]);

  // Close floating context menu on outside click, Escape, scroll, or resize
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

  // Close modal dialog on Escape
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

  // Ensure activeFolderId stays valid if a folder was removed
  const currentFolder = activeFolderId ? folderMap.get(activeFolderId) ?? null : null;
  const effectiveFolderId = currentFolder ? currentFolder.id : null;

  // Breadcrumb chain from root to active folder (cycle-safe)
  const breadcrumbs = useMemo(() => {
    const trail: Folder[] = [];
    const seen = new Set<string>();
    let cursor = currentFolder;
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id);
      trail.unshift(cursor);
      cursor = cursor.parent_id ? folderMap.get(cursor.parent_id) ?? null : null;
    }
    return trail;
  }, [currentFolder, folderMap]);

  // Recursive document count + direct subfolder count for each folder
  const folderCounts = useMemo(() => {
    const childrenByParent = new Map<string, string[]>();
    for (const f of folderList) {
      if (f.parent_id && folderMap.has(f.parent_id)) {
        const list = childrenByParent.get(f.parent_id) ?? [];
        list.push(f.id);
        childrenByParent.set(f.parent_id, list);
      }
    }

    const directDocs = new Map<string, number>();
    for (const doc of documents ?? []) {
      const fid = doc.folder_id && folderMap.has(doc.folder_id) ? doc.folder_id : null;
      if (fid) {
        directDocs.set(fid, (directDocs.get(fid) ?? 0) + 1);
      }
    }

    const counts = new Map<string, { docs: number; subfolders: number }>();
    const countDocsRecursive = (id: string, visited: Set<string>): number => {
      if (visited.has(id)) return 0;
      visited.add(id);
      let total = directDocs.get(id) ?? 0;
      for (const childId of childrenByParent.get(id) ?? []) {
        total += countDocsRecursive(childId, visited);
      }
      return total;
    };

    for (const f of folderList) {
      counts.set(f.id, {
        docs: countDocsRecursive(f.id, new Set()),
        subfolders: (childrenByParent.get(f.id) ?? []).length,
      });
    }
    return counts;
  }, [folderList, folderMap, documents]);

  // Flattened folder options with nesting depth for the "Move to folder" picker
  const flatFolderOptions = useMemo(() => {
    const byParent = new Map<string | null, Folder[]>();
    for (const f of folderList) {
      const parent = f.parent_id && folderMap.has(f.parent_id) ? f.parent_id : null;
      const list = byParent.get(parent) ?? [];
      list.push(f);
      byParent.set(parent, list);
    }
    for (const list of byParent.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, locale));
    }

    const result: { folder: Folder; depth: number }[] = [];
    const visited = new Set<string>();
    const visit = (parentId: string | null, depth: number) => {
      for (const item of byParent.get(parentId) ?? []) {
        if (visited.has(item.id)) continue;
        visited.add(item.id);
        result.push({ folder: item, depth });
        visit(item.id, depth + 1);
      }
    };
    visit(null, 0);
    return result;
  }, [folderList, folderMap, locale]);

  const normalizedSearch = search.toLocaleLowerCase(locale).trim();
  const isSearching = normalizedSearch.length > 0;

  const visibleFolders = useMemo(() => {
    if (foldersNotMigrated) return [];
    const list = isSearching
      ? folderList.filter((f) => f.name.toLocaleLowerCase(locale).includes(normalizedSearch))
      : folderList.filter((f) => {
          const parent = f.parent_id && folderMap.has(f.parent_id) ? f.parent_id : null;
          return parent === effectiveFolderId;
        });
    return [...list].sort((a, b) => a.name.localeCompare(b.name, locale));
  }, [foldersNotMigrated, isSearching, folderList, folderMap, effectiveFolderId, locale, normalizedSearch]);

  const visibleDocuments = useMemo(() => {
    if (!documents) return null;
    if (isSearching) {
      return documents.filter((doc) =>
        doc.title.toLocaleLowerCase(locale).includes(normalizedSearch),
      );
    }
    return documents.filter((doc) => {
      const docFolder = doc.folder_id && folderMap.has(doc.folder_id) ? doc.folder_id : null;
      return docFolder === effectiveFolderId;
    });
  }, [documents, isSearching, locale, normalizedSearch, folderMap, effectiveFolderId]);

  const currentFolderDocuments = useMemo(() => {
    if (!currentFolder || !documents) return [];
    return documents.filter((doc) => doc.folder_id === currentFolder.id);
  }, [currentFolder, documents]);

  const openFolder = useCallback((folderId: string | null) => {
    setActiveFolderId(folderId);
    setSelectedFolderId(null);
    setFolderChatOpen(false);
    setMenu(null);
  }, []);

  const openContextMenuAt = useCallback(
    (kind: "folder", item: Folder, x: number, y: number): void => {
      const pos = clampMenuPosition(x, y, 168);
      setMenu({ kind, item, ...pos });
    },
    [],
  );

  const openDocContextMenuAt = useCallback(
    (item: LibraryDocument, x: number, y: number): void => {
      const pos = clampMenuPosition(x, y, 248);
      setMenu({ kind: "doc", item, ...pos });
    },
    [],
  );

  const openMenuFromButton = (
    event: ReactMouseEvent<HTMLButtonElement>,
    target: { kind: "folder"; item: Folder } | { kind: "doc"; item: LibraryDocument },
  ) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    if (target.kind === "folder") {
      openContextMenuAt("folder", target.item, rect.right - 208, rect.bottom + 6);
    } else {
      openDocContextMenuAt(target.item, rect.right - 208, rect.bottom + 6);
    }
  };

  async function handleUpload(file: File) {
    setBusyAction("upload");
    setErrorBanner(null);
    try {
      const result = await uploadPdf(file, foldersNotMigrated ? null : effectiveFolderId);
      addNotification({
        type: "document",
        title: copy.notifDocUploadedTitle,
        message: copy.notifDocUploadedBody(file.name),
        href: `/workspace/${result.document_id}`,
      });
      startOpeningDocument(() => router.push(`/workspace/${result.document_id}`));
    } catch {
      setErrorBanner(t.uploadFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateFolder() {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setBusyAction("createFolder");
    setErrorBanner(null);
    try {
      const created = await createFolder({
        name: trimmed,
        color: newFolderColor,
        parent_id: effectiveFolderId,
      });
      setFolders((prev) => [...(prev ?? []), created]);
      setNewFolderName("");
      setShowNewFolder(false);
    } catch (err) {
      if (isFoldersNotMigratedError(err)) {
        setFoldersNotMigrated(true);
        setShowNewFolder(false);
      } else {
        setErrorBanner(ui.folderActionFailed);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveFolderEdit() {
    if (dialog?.kind !== "editFolder") return;
    const trimmed = dialogName.trim();
    if (!trimmed) return;
    setBusyAction("editFolder");
    setErrorBanner(null);
    try {
      const updated = await updateFolder(dialog.folder.id, {
        name: trimmed,
        color: dialogColor,
      });
      setFolders((prev) => (prev ?? []).map((f) => (f.id === updated.id ? updated : f)));
      setDialog(null);
    } catch {
      setErrorBanner(ui.folderActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDeleteFolder() {
    if (dialog?.kind !== "deleteFolder") return;
    const target = dialog.folder;
    setBusyAction("deleteFolder");
    setErrorBanner(null);
    try {
      await deleteFolder(target.id);
      if (effectiveFolderId === target.id) {
        setActiveFolderId(target.parent_id ?? null);
      }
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
        setDocuments((prev) =>
          prev?.map((d) => (d.folder_id === target.id ? { ...d, folder_id: null } : d)) ?? null,
        );
      }
    } catch {
      setErrorBanner(ui.folderActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveDocRename() {
    if (dialog?.kind !== "renameDoc") return;
    const trimmed = dialogName.trim();
    if (!trimmed) return;
    setBusyAction("renameDoc");
    setErrorBanner(null);
    try {
      const updated = await updateDocument(dialog.doc.id, { title: trimmed });
      setDocuments(
        (prev) => prev?.map((d) => (d.id === updated.id ? { ...d, title: updated.title } : d)) ?? null,
      );
      setDialog(null);
    } catch {
      setErrorBanner(ui.docActionFailed);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveDocMove() {
    if (dialog?.kind !== "moveDoc") return;
    setBusyAction("moveDoc");
    setErrorBanner(null);
    try {
      const updated = await updateDocument(dialog.doc.id, { folder_id: moveTargetId });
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

  function openShareToGroupDialog(doc: LibraryDocument) {
    setMenu(null);
    setErrorBanner(null);
    setShareGroups(null);
    setShareGroupsNotMigrated(false);
    setShareGroupsError(null);
    setSelectedShareGroupId(null);
    setShareOwnerNotes(false);
    setShareGroupsLoading(true);
    setDialog({ kind: "shareToGroup", doc });

    fetchGroups()
      .then((rows) => {
        setShareGroups(rows);
        if (rows.length > 0) {
          setSelectedShareGroupId(rows[0].id);
        }
      })
      .catch((err) => {
        if (isGroupsNotMigratedError(err)) {
          setShareGroupsNotMigrated(true);
        } else {
          setShareGroupsError(gn.shareLoadFailed);
        }
      })
      .finally(() => {
        setShareGroupsLoading(false);
      });
  }

  async function handleConfirmShareToGroup() {
    if (dialog?.kind !== "shareToGroup" || !selectedShareGroupId) return;
    const targetDoc = dialog.doc;
    const targetGroup = shareGroups?.find((g) => g.id === selectedShareGroupId) ?? null;
    setBusyAction("shareToGroup");
    setShareGroupsError(null);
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
        setShareGroupsError(gn.shareFailed);
      }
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

  const isLoading = documents === null && !libraryFailed;
  const isEmptyView =
    !isLoading && visibleFolders.length === 0 && (visibleDocuments?.length ?? 0) === 0;
  const dragTargetKey = `${effectiveFolderId ?? "root"}:${isSearching ? "s" : "b"}:${isEmptyView ? "e" : "f"}`;
  const isDragging = draggingKey === dragTargetKey;

  const resetDragState = () => {
    dragCounterRef.current = 0;
    setDraggingKey(null);
  };

  const handleEmptyDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (busy || isSearching) return;
    event.preventDefault();
    event.stopPropagation();
    if (draggingKey !== dragTargetKey) {
      dragCounterRef.current = 0;
    }
    dragCounterRef.current += 1;
    setDraggingKey(dragTargetKey);
  };

  const handleEmptyDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (busy || isSearching) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
    if (!isDragging) {
      dragCounterRef.current = Math.max(1, dragCounterRef.current);
      setDraggingKey(dragTargetKey);
    }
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
    void handleUpload(file);
  };

  const triggerFilePicker = () => {
    if (busy) return;
    fileInputRef.current?.click();
  };

  const dropTargetName = currentFolder ? currentFolder.name : ui.rootCrumb;

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">{pageTitle}</h1>
        {documents && (
          <span className="rounded-full border border-hl-yellow-line bg-hl-yellow px-3 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-yellow-ink">
            {copy.documentsCount(documents.length)}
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

      {/* Main Explorer Sheet — single paper-card surface, no nested bordered cards */}
      <section className="paper-card relative">
        <WashiTape
          variant={currentFolder ? currentFolder.color : "sky"}
          className="-top-2.5 left-10 -rotate-1"
        />
        <PaperclipIcon className="pointer-events-none absolute right-4 top-3.5 h-5 w-5 rotate-12 text-subtle/70" />

        {/* Explorer Header: Breadcrumbs + Toolbar */}
        <div className="border-b border-line px-4 pb-4 pt-5 sm:px-5">
          {/* Breadcrumb Trail */}
          {!foldersNotMigrated && (
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 pr-6">
              <nav aria-label={ui.breadcrumbLabel} className="flex flex-wrap items-center gap-1 text-sm">
                <button
                  type="button"
                  onClick={() => openFolder(null)}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold transition sm:text-sm ${
                    effectiveFolderId === null
                      ? "bg-inset text-ink"
                      : "text-muted hover:bg-inset/70 hover:text-ink"
                  }`}
                >
                  <Home aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{ui.rootCrumb}</span>
                </button>

                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  const tone = FOLDER_TONE[crumb.color] ?? FOLDER_TONE.yellow;
                  return (
                    <span key={crumb.id} className="inline-flex items-center gap-1">
                      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-subtle" />
                      <button
                        type="button"
                        onClick={() => openFolder(crumb.id)}
                        aria-current={isLast ? "page" : undefined}
                        className={`inline-flex min-h-8 max-w-[180px] items-center gap-1.5 truncate rounded-lg px-2 py-1 text-xs font-semibold transition sm:text-sm ${
                          isLast
                            ? `${tone.bg} ${tone.ink}`
                            : "text-muted hover:bg-inset/70 hover:text-ink"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 shrink-0 rounded-full border ${tone.swatch}`}
                        />
                        <span className="truncate">{crumb.name}</span>
                      </button>
                    </span>
                  );
                })}
              </nav>

              {currentFolder && (
                <button
                  type="button"
                  onClick={() => openFolder(currentFolder.parent_id ?? null)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{ui.upOneLevel}</span>
                </button>
              )}
            </div>
          )}

          {/* Toolbar: Search + New Folder + Upload PDF */}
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
              {!foldersNotMigrated && currentFolder && currentFolderDocuments.length >= 2 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setFolderChatOpen(true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-hl-sky-line bg-hl-sky px-3.5 py-1.5 text-xs font-semibold text-hl-sky-ink shadow-2xs transition hover:brightness-95 disabled:opacity-60"
                >
                  <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span>{t.askThisSubject}</span>
                </button>
              )}

              {!foldersNotMigrated && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowNewFolder((open) => !open);
                    setErrorBanner(null);
                  }}
                  aria-expanded={showNewFolder}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line-strong bg-paper-alt px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-inset disabled:opacity-60"
                >
                  <FolderPlus aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{ui.newFolder}</span>
                </button>
              )}

              <label
                title={currentFolder ? ui.uploadToFolder(currentFolder.name) : t.upload}
                className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover focus-within:ring-2 focus-within:ring-accent has-disabled:cursor-default has-disabled:opacity-75"
              >
                {uploading ? (
                  <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                ) : (
                  <Upload aria-hidden="true" className="size-3.5" />
                )}
                <span aria-live="polite">
                  {openingDocument ? copy.openingWorkspace : uploading ? t.uploading : t.upload}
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
                    if (file) void handleUpload(file);
                  }}
                />
              </label>
            </div>
          </div>

          {isSearching && !foldersNotMigrated && (
            <p className="mt-2.5 text-xs text-subtle">{ui.searchingAll}</p>
          )}
        </div>

        {/* Inline + New Folder Panel */}
        {showNewFolder && !foldersNotMigrated && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateFolder();
            }}
            className="border-b border-line bg-paper-alt/80 px-4 py-4 sm:px-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg tracking-wide text-ink">
                {ui.createFolderTitle}
              </h2>
              {currentFolder && (
                <span className="text-xs font-medium text-muted">
                  {ui.creatingIn(currentFolder.name)}
                </span>
              )}
            </div>

            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="new-folder-name" className="block text-xs font-semibold text-muted">
                  {ui.folderNameLabel}
                </label>
                <input
                  ref={newFolderInputRef}
                  id="new-folder-name"
                  type="text"
                  maxLength={80}
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={ui.folderNamePlaceholder}
                  disabled={busy}
                  className="mt-1 w-full rounded-xl border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-accent"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-muted">{ui.folderColorLabel}</span>
                <div className="mt-1 flex items-center gap-2" role="radiogroup" aria-label={ui.folderColorLabel}>
                  {FOLDER_COLORS.map((color) => {
                    const tone = FOLDER_TONE[color];
                    const selected = newFolderColor === color;
                    return (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={locale === "vi" ? tone.labelVi : tone.labelEn}
                        onClick={() => setNewFolderColor(color)}
                        className={`flex h-9 w-9 items-center justify-center rounded-xl border transition ${tone.swatch} ${
                          selected ? "ring-2 ring-accent ring-offset-2 ring-offset-paper-alt" : "opacity-85 hover:opacity-100"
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
                  disabled={busy || !newFolderName.trim()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-60"
                >
                  {busyAction === "createFolder" && (
                    <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                  )}
                  {busyAction === "createFolder" ? ui.creating : ui.create}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setShowNewFolder(false);
                    setNewFolderName("");
                  }}
                  className="min-h-9 rounded-xl border border-line-strong px-3 py-2 text-xs font-medium text-muted hover:bg-inset hover:text-ink"
                >
                  {copy.cancel}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Body Area */}
        <div className="px-4 py-4 sm:px-5 sm:py-5">
          {(errorBanner || libraryFailed) && (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
            >
              {errorBanner ?? copy.loadFailed}
            </p>
          )}

          {isLoading && (
            <div className="space-y-3" role="status" aria-label={copy.loading}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                <div className="h-16 rounded-xl bg-inset motion-safe:animate-pulse" />
                <div className="h-16 rounded-xl bg-inset motion-safe:animate-pulse" />
                <div className="hidden h-16 rounded-xl bg-inset motion-safe:animate-pulse lg:block" />
                <div className="hidden h-16 rounded-xl bg-inset motion-safe:animate-pulse xl:block" />
              </div>
              <div className="h-14 rounded-xl bg-inset motion-safe:animate-pulse" />
              <div className="h-14 rounded-xl bg-inset motion-safe:animate-pulse" />
            </div>
          )}

          {/* Subfolders Grid */}
          {!isLoading && visibleFolders.length > 0 && (
            <div className={visibleDocuments && visibleDocuments.length > 0 ? "mb-6" : ""}>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle">
                  {ui.foldersSection}
                </h2>
                <span className="font-mono text-xs tabular-nums text-subtle">
                  {visibleFolders.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {visibleFolders.map((folder) => {
                  const tone = FOLDER_TONE[folder.color] ?? FOLDER_TONE.yellow;
                  const counts = folderCounts.get(folder.id) ?? { docs: 0, subfolders: 0 };
                  const isSelected = selectedFolderId === folder.id;
                  const parentName =
                    isSearching && folder.parent_id ? folderMap.get(folder.parent_id)?.name : null;

                  return (
                    <div
                      key={folder.id}
                      role="button"
                      tabIndex={0}
                      title={ui.openFolderHint}
                      onClick={() => setSelectedFolderId(folder.id)}
                      onDoubleClick={() => openFolder(folder.id)}
                      onPointerUp={(e) => {
                        if (
                          e.pointerType === "touch" &&
                          !(e.target as HTMLElement).closest("[data-menu-trigger]")
                        ) {
                          openFolder(folder.id);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openFolder(folder.id);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setSelectedFolderId(folder.id);
                        openContextMenuAt("folder", folder, e.clientX, e.clientY);
                      }}
                      className={`group relative flex cursor-pointer select-none items-center gap-3 rounded-xl bg-paper-alt/85 px-3.5 py-3 text-left transition hover:bg-inset/80 ${
                        isSelected ? "ring-2 ring-accent" : ""
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${tone.swatch}`}
                      >
                        <FolderIcon className="h-5 w-5" />
                      </span>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">{folder.name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-subtle">
                          <span
                            className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${tone.bg} ${tone.ink}`}
                          >
                            {ui.docsBadge(counts.docs)}
                          </span>
                          {counts.subfolders > 0 && (
                            <span className="font-mono text-[11px] tabular-nums">
                              · {ui.subfoldersBadge(counts.subfolders)}
                            </span>
                          )}
                          {parentName && (
                            <span className="truncate text-[11px] text-muted">
                              · {ui.inFolderTag(parentName)}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-menu-trigger="true"
                        aria-label={`${ui.moreActions}: ${folder.name}`}
                        aria-haspopup="menu"
                        onClick={(e) => openMenuFromButton(e, { kind: "folder", item: folder })}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-surface hover:text-ink"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Documents List */}
          {!isLoading && visibleDocuments && visibleDocuments.length > 0 && (
            <div>
              {!foldersNotMigrated && (
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle">
                    {ui.documentsSection}
                  </h2>
                  <span className="font-mono text-xs tabular-nums text-subtle">
                    {visibleDocuments.length}
                  </span>
                </div>
              )}

              <ul className="divide-y divide-dashed divide-line">
                {visibleDocuments.map((doc) => {
                  const docFolder =
                    doc.folder_id && folderMap.has(doc.folder_id)
                      ? folderMap.get(doc.folder_id) ?? null
                      : null;
                  const folderTone = docFolder ? FOLDER_TONE[docFolder.color] : null;

                  return (
                    <li
                      key={doc.id}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openDocContextMenuAt(doc, e.clientX, e.clientY);
                      }}
                      className="flex items-center justify-between gap-3 rounded-lg px-1.5 py-3 transition hover:bg-paper-alt/60 first:pt-2 last:pb-1"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span
                          aria-hidden="true"
                          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
                        >
                          <FileText className="h-4 w-4" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              className="break-words text-sm font-semibold text-accent hover:underline"
                              href={`/workspace/${doc.id}`}
                            >
                              {doc.title}
                              <NavigationHint label={copy.loading} />
                            </Link>
                            {doc.is_seed_protected && (
                              <span className="rounded-full border border-hl-mint-line bg-hl-mint px-2 py-0.5 text-[11px] font-medium text-hl-mint-ink">
                                {copy.protectedDocument}
                              </span>
                            )}
                            {isSearching && docFolder && folderTone && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSearch("");
                                  openFolder(docFolder.id);
                                }}
                                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${folderTone.bg} ${folderTone.ink}`}
                              >
                                <FolderIcon aria-hidden="true" className="h-3 w-3" />
                                <span className="max-w-[120px] truncate">{docFolder.name}</span>
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 tabular-nums text-xs text-subtle">
                            {t.pages(doc.page_count)} ·{" "}
                            {new Date(doc.created_at).toLocaleDateString(locale)} · {t.studyPack} (
                            {doc.study_packs[0]?.count ?? 0})
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          title={gn.shareToGroup}
                          aria-label={`${gn.shareToGroup}: ${doc.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openShareToGroupDialog(doc);
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-subtle transition hover:bg-hl-pink/70 hover:text-hl-pink-ink"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          data-menu-trigger="true"
                          aria-label={`${ui.moreActions}: ${doc.title}`}
                          aria-haspopup="menu"
                          onClick={(e) => openMenuFromButton(e, { kind: "doc", item: doc })}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Empty State / Drag-and-Drop PDF Upload Zone */}
          {isEmptyView &&
            (isSearching ? (
              <div className="sticky-note my-4 p-6 text-center">
                <p className="font-display text-lg text-ink">{ui.emptySearchTitle}</p>
                <p className="mt-1 text-xs text-muted">{ui.emptySearchHint}</p>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={busy ? -1 : 0}
                aria-disabled={busy}
                aria-label={
                  isDragging
                    ? ui.dropToUpload(dropTargetName)
                    : currentFolder
                      ? ui.uploadToFolder(currentFolder.name)
                      : t.upload
                }
                onClick={triggerFilePicker}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    triggerFilePicker();
                  }
                }}
                onDragEnter={handleEmptyDragEnter}
                onDragOver={handleEmptyDragOver}
                onDragLeave={handleEmptyDragLeave}
                onDrop={handleEmptyDrop}
                className={`group my-4 flex w-full select-none flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:py-10 ${
                  busy
                    ? "cursor-default border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] opacity-80 shadow-[var(--sk-paper-shadow)]"
                    : isDragging
                      ? "-translate-y-0.5 rotate-0 cursor-copy border-accent bg-accent-soft shadow-[var(--sk-paper-shadow-lift)] ring-4 ring-accent/15"
                      : "-rotate-[0.6deg] cursor-pointer border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] shadow-[var(--sk-paper-shadow)] hover:-translate-y-0.5 hover:rotate-0 hover:border-accent-line hover:bg-surface hover:shadow-[var(--sk-paper-shadow-lift)]"
                }`}
              >
                <div className="pointer-events-none flex flex-col items-center">
                  <span
                    aria-hidden="true"
                    className={`mb-3 flex h-11 w-11 items-center justify-center rounded-xl border transition-transform duration-200 ${
                      isDragging
                        ? "scale-110 border-accent-line bg-surface text-accent"
                        : "border-[var(--sk-sticky-line)] bg-surface/80 text-accent group-hover:scale-105 group-hover:border-accent-line"
                    }`}
                  >
                    {uploading ? (
                      <LoaderCircle className="h-5 w-5 motion-safe:animate-spin" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </span>

                  <p className="font-display text-xl text-ink">
                    {isDragging
                      ? ui.dropToUpload(dropTargetName)
                      : uploading
                        ? openingDocument
                          ? copy.openingWorkspace
                          : t.uploading
                        : currentFolder
                          ? ui.emptyFolderTitle
                          : copy.emptyLibrary}
                  </p>
                  <p className="mt-1 max-w-md text-xs text-muted">
                    {isDragging
                      ? ui.dropHint
                      : currentFolder
                        ? ui.emptyFolderHint
                        : t.uploadLimits}
                  </p>
                  {!isDragging && !uploading && (
                    <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line-strong/60 bg-surface/85 px-3 py-1 text-[11px] font-semibold text-accent transition group-hover:border-accent-line group-hover:bg-accent-soft">
                      <Upload aria-hidden="true" className="h-3 w-3" />
                      <span>{ui.clickOrDropHint}</span>
                    </span>
                  )}
                </div>
              </div>
            ))}
        </div>
      </section>

      {/* Floating Context Menu (shared by right-click & ⋮ button) */}
      {menu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 w-52 rounded-xl border border-line-strong bg-surface p-1.5 shadow-[var(--sk-paper-shadow-lift)]"
        >
          {menu.kind === "folder" ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => openFolder(menu.item.id)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset"
              >
                <FolderOpen aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                <span>{ui.open}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const target = menu.item;
                  setMenu(null);
                  setDialogName(target.name);
                  setDialogColor(target.color);
                  setDialog({ kind: "editFolder", folder: target });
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
                  const target = menu.item;
                  setMenu(null);
                  setDialog({ kind: "deleteFolder", folder: target });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-danger transition hover:bg-danger-soft"
              >
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{ui.delete}</span>
              </button>
            </>
          ) : (
            <>
              <Link
                role="menuitem"
                href={`/workspace/${menu.item.id}`}
                onClick={() => setMenu(null)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset"
              >
                <BookOpen aria-hidden="true" className="h-3.5 w-3.5 text-accent" />
                <span>{ui.openWorkspace}</span>
              </Link>

              <button
                type="button"
                role="menuitem"
                onClick={() => openShareToGroupDialog(menu.item)}
                className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-hl-pink/55 hover:text-hl-pink-ink"
              >
                <Users aria-hidden="true" className="h-3.5 w-3.5 text-hl-pink-ink" />
                <span>{gn.shareToGroup}</span>
              </button>

              {!foldersNotMigrated && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = menu.item;
                    setMenu(null);
                    setMoveTargetId(
                      target.folder_id && folderMap.has(target.folder_id)
                        ? target.folder_id
                        : null,
                    );
                    setDialog({ kind: "moveDoc", doc: target });
                  }}
                  className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset"
                >
                  <FolderInput aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                  <span>{ui.moveToFolder}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                disabled={menu.item.is_seed_protected}
                title={menu.item.is_seed_protected ? ui.protectedRenameHint : undefined}
                onClick={() => {
                  const target = menu.item;
                  setMenu(null);
                  setDialogName(target.title);
                  setDialog({ kind: "renameDoc", doc: target });
                }}
                className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-inset disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Pencil aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                <span>{ui.rename}</span>
              </button>

              <div className="my-1 border-t border-line" />

              {menu.item.is_seed_protected ? (
                <div className="px-2.5 py-1.5 text-[11px] text-subtle">
                  {copy.protectedDocument}
                </div>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const target = menu.item;
                    setMenu(null);
                    setDialog({ kind: "deleteDoc", doc: target });
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-danger transition hover:bg-danger-soft"
                >
                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{ui.delete}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Action Dialogs */}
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
            {dialog.kind === "editFolder" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveFolderEdit();
                }}
              >
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.renameFolderTitle}
                </h2>
                <div className="mt-4">
                  <label htmlFor="edit-folder-name" className="block text-xs font-semibold text-muted">
                    {ui.folderNameLabel}
                  </label>
                  <input
                    id="edit-folder-name"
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
                    {ui.folderColorLabel}
                  </span>
                  <div className="mt-1.5 flex items-center gap-2.5" role="radiogroup">
                    {FOLDER_COLORS.map((color) => {
                      const tone = FOLDER_TONE[color];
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
                            selected ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : "opacity-85 hover:opacity-100"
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
                    {busyAction === "editFolder" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "editFolder" ? ui.saving : ui.save}
                  </button>
                </div>
              </form>
            )}

            {dialog.kind === "deleteFolder" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.deleteFolderTitle}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  {ui.deleteFolderNote(dialog.folder.name)}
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
                    onClick={() => void handleConfirmDeleteFolder()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-danger-soft px-4 py-2 text-xs font-semibold text-danger ring-1 ring-danger-line hover:opacity-90 disabled:opacity-60"
                  >
                    {busyAction === "deleteFolder" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "deleteFolder" ? copy.deleting : copy.confirmDelete}
                  </button>
                </div>
              </div>
            )}

            {dialog.kind === "renameDoc" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveDocRename();
                }}
              >
                <h2 className="font-display text-2xl tracking-wide text-ink">
                  {ui.renameDocTitle}
                </h2>
                <div className="mt-4">
                  <label htmlFor="rename-doc-title" className="block text-xs font-semibold text-muted">
                    {ui.docTitleLabel}
                  </label>
                  <input
                    id="rename-doc-title"
                    type="text"
                    autoFocus
                    maxLength={160}
                    value={dialogName}
                    onChange={(e) => setDialogName(e.target.value)}
                    disabled={busy}
                    className="mt-1.5 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2 text-sm text-ink focus:border-accent"
                  />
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
                    {busyAction === "renameDoc" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "renameDoc" ? ui.saving : ui.save}
                  </button>
                </div>
              </form>
            )}

            {dialog.kind === "moveDoc" && (
              <div>
                <h2 className="font-display text-2xl tracking-wide text-ink">{ui.moveDocTitle}</h2>
                <p className="mt-1 text-xs text-muted">{ui.moveDocHint(dialog.doc.title)}</p>

                <div className="mt-4 max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-canvas">
                  <button
                    type="button"
                    onClick={() => setMoveTargetId(null)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold transition ${
                      moveTargetId === null ? "bg-accent-soft text-accent" : "text-ink hover:bg-inset/70"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Home aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{ui.rootDestination}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      {(dialog.doc.folder_id ?? null) === null && (
                        <span className="rounded-md bg-inset px-1.5 py-0.5 text-[10px] text-subtle">
                          {ui.currentBadge}
                        </span>
                      )}
                      {moveTargetId === null && <HandCheckIcon className="h-3.5 w-3.5" />}
                    </span>
                  </button>

                  {flatFolderOptions.map(({ folder, depth }) => {
                    const tone = FOLDER_TONE[folder.color] ?? FOLDER_TONE.yellow;
                    const selected = moveTargetId === folder.id;
                    const isCurrent = dialog.doc.folder_id === folder.id;
                    return (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => setMoveTargetId(folder.id)}
                        style={{ paddingLeft: `${12 + Math.min(depth, 4) * 16}px` }}
                        className={`flex w-full items-center justify-between gap-2 py-2.5 pr-3 text-left text-xs font-medium transition ${
                          selected ? "bg-accent-soft text-accent" : "text-ink hover:bg-inset/70"
                        }`}
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${tone.swatch}`}
                          >
                            <FolderIcon className="h-3 w-3" />
                          </span>
                          <span className="truncate">{folder.name}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {isCurrent && (
                            <span className="rounded-md bg-inset px-1.5 py-0.5 text-[10px] text-subtle">
                              {ui.currentBadge}
                            </span>
                          )}
                          {selected && <HandCheckIcon className="h-3.5 w-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 flex justify-end gap-2">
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
                    onClick={() => void handleSaveDocMove()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                  >
                    {busyAction === "moveDoc" && (
                      <LoaderCircle aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
                    )}
                    {busyAction === "moveDoc" ? ui.saving : ui.save}
                  </button>
                </div>
              </div>
            )}

            {dialog.kind === "shareToGroup" && (
              <div>
                <div className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-hl-pink-line bg-hl-pink text-hl-pink-ink"
                  >
                    <Users className="h-4 w-4" />
                  </span>
                  <h2 className="font-display text-2xl tracking-wide text-ink">
                    {gn.shareDialogTitle}
                  </h2>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  {gn.shareDialogHint(dialog.doc.title)}
                </p>

                {shareGroupsError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-danger-line bg-danger-soft px-3 py-2 text-xs font-medium text-danger"
                  >
                    {shareGroupsError}
                  </p>
                )}

                {shareGroupsLoading ? (
                  <div
                    role="status"
                    className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-4 py-7 text-xs text-muted"
                  >
                    <LoaderCircle aria-hidden="true" className="h-4 w-4 motion-safe:animate-spin" />
                    <span>{gn.loadingGroups}</span>
                  </div>
                ) : shareGroupsNotMigrated ? (
                  <div
                    role="status"
                    className="mt-4 flex items-start gap-2.5 rounded-xl border border-warning-line bg-warning-soft px-3.5 py-3 text-xs text-warning"
                  >
                    <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0 leading-relaxed">
                      <p className="font-semibold">{gn.migrationTitle}</p>
                      <p className="mt-0.5 opacity-95">{gn.migrationBody}</p>
                    </div>
                  </div>
                ) : shareGroups && shareGroups.length === 0 ? (
                  <div className="sticky-note mt-4 p-4 text-center">
                    <p className="font-display text-lg text-ink">{gn.noGroupsTitle}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{gn.noGroupsBody}</p>
                    <Link
                      href="/groups"
                      onClick={() => setDialog(null)}
                      className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                    >
                      <Users aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{gn.goToGroupsCta}</span>
                    </Link>
                  </div>
                ) : (
                  shareGroups &&
                  shareGroups.length > 0 && (
                    <>
                      <div className="mt-4 max-h-64 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-canvas">
                        {shareGroups.map((group) => {
                          const selected = selectedShareGroupId === group.id;
                          return (
                            <button
                              key={group.id}
                              type="button"
                              onClick={() => setSelectedShareGroupId(group.id)}
                              className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition ${
                                selected
                                  ? "bg-hl-pink/55 text-ink"
                                  : "text-ink hover:bg-inset/70"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-ink">
                                  {group.name}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-subtle">
                                  {group.subject && (
                                    <span className="max-w-[140px] truncate rounded-md bg-inset px-1.5 py-0.5 font-medium text-muted">
                                      {group.subject}
                                    </span>
                                  )}
                                  <span className="rounded-md border border-hl-mint-line bg-hl-mint/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-hl-mint-ink">
                                    {gn.membersRatio(group.member_count, group.max_members)}
                                  </span>
                                  <span className="text-[10px] text-subtle">
                                    {group.role === "owner" ? gn.roleOwner : gn.roleMember}
                                  </span>
                                </div>
                              </div>
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center text-hl-pink-ink">
                                {selected && <HandCheckIcon className="h-4 w-4" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-hl-yellow-line/80 bg-hl-yellow/35 px-3 py-2.5 transition hover:bg-hl-yellow/50">
                        <input
                          type="checkbox"
                          checked={shareOwnerNotes}
                          onChange={(e) => setShareOwnerNotes(e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-accent"
                        />
                        <span className="min-w-0 text-xs">
                          <span className="block font-semibold text-ink">
                            {gn.shareOwnerNotesLabel}
                          </span>
                          <span className="mt-0.5 block leading-relaxed text-muted">
                            {gn.shareOwnerNotesHint}
                          </span>
                        </span>
                      </label>
                    </>
                  )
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
                  {shareGroups && shareGroups.length > 0 && !shareGroupsNotMigrated && (
                    <button
                      type="button"
                      disabled={busy || !selectedShareGroupId}
                      onClick={() => void handleConfirmShareToGroup()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60"
                    >
                      {busyAction === "shareToGroup" && (
                        <LoaderCircle
                          aria-hidden="true"
                          className="size-3.5 motion-safe:animate-spin"
                        />
                      )}
                      {busyAction === "shareToGroup" ? gn.sharingAction : gn.shareAction}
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
      {folderChatOpen && currentFolder && currentFolderDocuments.length >= 1 && (
        <FolderChatDrawer
          key={currentFolder.id}
          folder={currentFolder}
          documents={currentFolderDocuments}
          onClose={() => setFolderChatOpen(false)}
        />
      )}
    </main>
  );
}
