"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
} from "react";
import { ArrowLeft, FolderOpen, LoaderCircle, Upload } from "lucide-react";
import { useAccountId } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { useStudyTools } from "@/components/StudyToolsProvider";
import { WorkspaceCore } from "@/components/WorkspaceCore";
import {
  MAX_AI_SELECTED_DOCS,
  WorkspaceSourcesSidebar,
} from "@/components/WorkspaceSourcesSidebar";
import { accountCopy } from "@/lib/account-copy";
import {
  fetchFolderInsights,
  fetchFolderWorkspace,
  uploadPdf,
} from "@/lib/api";
import {
  getRecentWorkspaceById,
  removeRecentWorkspace,
  upsertRecentWorkspace,
} from "@/lib/recent-workspaces";
import type {
  Folder,
  FolderInsights,
  LibraryDocument,
  StudyGroupSummary,
} from "@/lib/types";

function FolderWorkspaceFallback() {
  const { t } = usePreferences();
  return (
    <AppShell>
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-subtle">
        <p role="status">{t.workspaceLoading}</p>
      </div>
    </AppShell>
  );
}

function FolderWorkspaceContent() {
  const params = useParams<{ folderId: string }>();
  const folderId = typeof params?.folderId === "string" ? params.folderId : "";
  const searchParams = useSearchParams();
  const accountId = useAccountId();
  const { locale, t } = usePreferences();
  const { addNotification } = useStudyTools();
  const copy = accountCopy[locale];

  const queryGroupId = searchParams.get("groupId")?.trim() || null;
  const queryDocId = searchParams.get("doc")?.trim() || null;
  const queryPackId = searchParams.get("pack")?.trim() || null;
  const rawCard = Number(searchParams.get("card"));
  const queryCardIndex = Number.isInteger(rawCard) && rawCard >= 0 ? rawCard : 0;
  const rawPageParam = searchParams.get("page")?.trim() || "";
  const parsedPage = /^\d+$/.test(rawPageParam) ? Number.parseInt(rawPageParam, 10) : null;
  const queryPage = parsedPage !== null && parsedPage >= 1 ? parsedPage : null;

  const [folder, setFolder] = useState<Folder | null>(null);
  const [documents, setDocuments] = useState<LibraryDocument[]>([]);
  const [isOwner, setIsOwner] = useState<boolean>(true);
  const [sharedGroups, setSharedGroups] = useState<StudyGroupSummary[]>([]);
  const [folderInsights, setFolderInsights] = useState<FolderInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [initialPageForActiveDoc, setInitialPageForActiveDoc] = useState<number | null>(queryPage);
  const [activePage, setActivePage] = useState<number>(queryPage ?? 1);

  const [leftSidebarOpen, setLeftSidebarOpen] = useState(false);
  const didInitLeftSidebarRef = useRef(false);
  const didNotifyNotFoundRef = useRef(false);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const emptyFileInputRef = useRef<HTMLInputElement | null>(null);
  const emptyDragCounterRef = useRef(0);
  const [emptyDragging, setEmptyDragging] = useState(false);

  // Default left Sources column open on wide desktop (>= 1280px), closed on smaller screens
  useEffect(() => {
    if (didInitLeftSidebarRef.current) return;
    didInitLeftSidebarRef.current = true;
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches) {
      const timer = window.setTimeout(() => setLeftSidebarOpen(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  // Load folder metadata, PDFs, group sharing context, and cached folder insights (owner OR group member)
  useEffect(() => {
    if (!folderId) return;
    let active = true;

    Promise.all([
      fetchFolderWorkspace(folderId),
      fetchFolderInsights(folderId).catch(() => null),
    ])
      .then(([detail, insights]) => {
        if (!active) return;
        const found = detail.folder;
        const folderDocs = detail.documents ?? [];
        const recent = detail.is_owner ? getRecentWorkspaceById(folderId) : null;
        const docIds = new Set(folderDocs.map((d) => d.id));

        let nextActiveDocId: string | null = null;
        if (queryDocId && docIds.has(queryDocId)) {
          nextActiveDocId = queryDocId;
        } else if (recent?.activeDocId && docIds.has(recent.activeDocId)) {
          nextActiveDocId = recent.activeDocId;
        } else {
          nextActiveDocId = folderDocs[0]?.id ?? null;
        }

        let nextPage = 1;
        if (queryPage !== null) {
          nextPage = queryPage;
        } else if (recent && recent.activeDocId === nextActiveDocId && recent.page >= 1) {
          nextPage = recent.page;
        }

        const restoredSelected = (recent?.selectedDocIds ?? [])
          .filter((id) => docIds.has(id))
          .slice(0, MAX_AI_SELECTED_DOCS);
        const initialSelected =
          restoredSelected.length > 0
            ? restoredSelected
            : folderDocs.slice(0, MAX_AI_SELECTED_DOCS).map((d) => d.id);

        setFolder(found);
        setDocuments(folderDocs);
        setIsOwner(detail.is_owner);
        setSharedGroups(detail.shared_groups ?? []);
        setFolderInsights(insights);
        setActiveDocId(nextActiveDocId);
        setSelectedDocIds(initialSelected);
        setInitialPageForActiveDoc(nextPage > 1 ? nextPage : null);
        setActivePage(nextPage);
        setNotFound(false);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setNotFound(true);
        setLoading(false);
        removeRecentWorkspace(folderId);
        if (!didNotifyNotFoundRef.current) {
          didNotifyNotFoundRef.current = true;
          addNotification({
            type: "warning",
            title: copy.resumeWorkspaceRemovedTitle,
            message: copy.resumeWorkspaceRemovedBody,
          });
        }
      });

    return () => {
      active = false;
    };
  }, [
    addNotification,
    copy.resumeWorkspaceRemovedBody,
    copy.resumeWorkspaceRemovedTitle,
    folderId,
    queryDocId,
    queryPage,
  ]);

  // Keep localStorage "Đang học" (Resume) entry synced for owned Workspaces (1 entry per folderId)
  const activeDocMeta = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [activeDocId, documents],
  );

  useEffect(() => {
    if (!folder || !isOwner) return;
    upsertRecentWorkspace({
      folderId: folder.id,
      title: folder.name,
      activeDocId: activeDocMeta?.id ?? null,
      activeDocTitle: activeDocMeta?.title ?? null,
      page: activePage,
      selectedDocIds,
    });
  }, [activeDocMeta?.id, activeDocMeta?.title, activePage, folder, isOwner, selectedDocIds]);

  const handleFolderInsightsUpdated = useCallback((patch: Partial<FolderInsights>) => {
    setFolderInsights((prev) => ({
      summary: patch.summary !== undefined ? patch.summary : prev?.summary ?? null,
      mindmap: patch.mindmap !== undefined ? patch.mindmap : prev?.mindmap ?? null,
      study_pack: patch.study_pack !== undefined ? patch.study_pack : prev?.study_pack ?? null,
      updated_at: new Date().toISOString(),
      migrated: prev?.migrated ?? true,
    }));
  }, []);

  const handleSelectActiveDoc = useCallback((docId: string) => {
    setActiveDocId(docId);
    setInitialPageForActiveDoc(null);
    setActivePage(1);
  }, []);

  const handleActivePageChange = useCallback((docId: string, page: number) => {
    setActiveDocId((curr) => (curr === docId ? curr : docId));
    setActivePage(page);
  }, []);

  const handleToggleDocForAi = useCallback((docId: string) => {
    setSelectedDocIds((prev) => {
      if (prev.includes(docId)) {
        return prev.filter((id) => id !== docId);
      }
      if (prev.length >= MAX_AI_SELECTED_DOCS) return prev;
      return [...prev, docId];
    });
  }, []);

  const handleSelectAllForAi = useCallback(() => {
    setSelectedDocIds(documents.slice(0, MAX_AI_SELECTED_DOCS).map((d) => d.id));
  }, [documents]);

  const handleDeselectAllForAi = useCallback(() => {
    setSelectedDocIds([]);
  }, []);

  const handleFocusSingleDocForAi = useCallback((docId: string) => {
    setSelectedDocIds([docId]);
  }, []);

  // Upload 1 or multiple PDFs sequentially into this Workspace (safe for 512MB Free Tier RAM)
  const handleUploadFiles = useCallback(
    async (rawFiles: File[]) => {
      if (!folder || uploading) return;
      const pdfFiles = rawFiles.filter(
        (f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"),
      );
      if (pdfFiles.length === 0) {
        setUploadError(t.pdfOnly);
        addNotification({
          type: "warning",
          title: copy.notifInvalidPdfTitle,
          message: copy.notifInvalidPdfBody,
        });
        return;
      }

      setUploading(true);
      setUploadError(null);
      const addedIds: string[] = [];

      try {
        for (const file of pdfFiles) {
          if (file.size > 25 * 1024 * 1024) {
            setUploadError(t.fileTooLarge);
            continue;
          }
          const result = await uploadPdf(file, folder.id);
          addedIds.push(result.document_id);
          addNotification({
            type: "document",
            title: copy.notifDocUploadedTitle,
            message: copy.notifDocUploadedBody(result.title || file.name),
          });
        }

        if (addedIds.length > 0) {
          const refreshedDetail = await fetchFolderWorkspace(folder.id);
          setDocuments(refreshedDetail.documents ?? []);
          const firstAdded = addedIds[0];
          setActiveDocId(firstAdded);
          setInitialPageForActiveDoc(null);
          setActivePage(1);
          setSelectedDocIds((prev) => {
            const next = [...prev];
            for (const id of addedIds) {
              if (!next.includes(id) && next.length < MAX_AI_SELECTED_DOCS) {
                next.push(id);
              }
            }
            return next;
          });
        }
      } catch {
        setUploadError(t.uploadFailed);
      } finally {
        setUploading(false);
      }
    },
    [
      addNotification,
      copy,
      folder,
      t.fileTooLarge,
      t.pdfOnly,
      t.uploadFailed,
      uploading,
    ],
  );

  const handleDocumentRenamed = useCallback((docId: string, nextTitle: string) => {
    setDocuments((prev) => prev.map((d) => (d.id === docId ? { ...d, title: nextTitle } : d)));
  }, []);

  const handleDocumentDeleted = useCallback((docId: string) => {
    setDocuments((prev) => {
      const remaining = prev.filter((d) => d.id !== docId);
      setActiveDocId((curr) => (curr === docId ? remaining[0]?.id ?? null : curr));
      return remaining;
    });
    setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
  }, []);

  const handleEmptyDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (uploading) return;
    event.preventDefault();
    event.stopPropagation();
    emptyDragCounterRef.current += 1;
    setEmptyDragging(true);
  };

  const handleEmptyDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (uploading) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!emptyDragging) setEmptyDragging(true);
  };

  const handleEmptyDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    emptyDragCounterRef.current = Math.max(0, emptyDragCounterRef.current - 1);
    const related = event.relatedTarget as Node | null;
    if (
      emptyDragCounterRef.current === 0 ||
      (related && !event.currentTarget.contains(related))
    ) {
      emptyDragCounterRef.current = 0;
      setEmptyDragging(false);
    }
  };

  const handleEmptyDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    emptyDragCounterRef.current = 0;
    setEmptyDragging(false);
    if (uploading) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) void handleUploadFiles(files);
  };

  if (loading) {
    return <FolderWorkspaceFallback />;
  }

  if (notFound || !folder) {
    return (
      <AppShell mobileTitle={t.workspaceNotFoundTitle}>
        <main className="mx-auto max-w-lg px-5 py-16 text-center">
          <section className="paper-card relative p-7">
            <WashiTape variant="pink" className="-top-2.5 left-1/2 -translate-x-1/2 -rotate-1" />
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-hl-pink-line bg-hl-pink text-hl-pink-ink">
              <FolderOpen aria-hidden="true" className="h-6 w-6" />
            </div>
            <h1 className="mt-4 font-display text-3xl tracking-wide text-ink">
              {t.workspaceNotFoundTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {t.workspaceNotFoundBody}
            </p>
            <div className="mt-6">
              <Link
                href="/dashboard"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover"
              >
                <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                <span>{t.workspaceBackToShelf}</span>
              </Link>
            </div>
          </section>
        </main>
      </AppShell>
    );
  }

  const leftSidebarNode = (
    <WorkspaceSourcesSidebar
      open={leftSidebarOpen}
      onCloseMobile={() => setLeftSidebarOpen(false)}
      documents={documents}
      activeDocId={activeDocId}
      selectedDocIds={selectedDocIds}
      uploading={uploading}
      uploadError={uploadError}
      readOnly={!isOwner}
      onUploadFiles={(files) => void handleUploadFiles(files)}
      onSelectActiveDoc={handleSelectActiveDoc}
      onToggleDocForAi={handleToggleDocForAi}
      onSelectAllForAi={handleSelectAllForAi}
      onDeselectAllForAi={handleDeselectAllForAi}
      onDocumentRenamed={handleDocumentRenamed}
      onDocumentDeleted={handleDocumentDeleted}
    />
  );

  const emptyCenterNode = !isOwner ? (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-canvas/70 p-6 sm:p-10">
      <div className="sticky-note relative w-full max-w-md px-8 py-10 text-center">
        <WashiTape variant={folder.color} className="-top-2.5 left-1/2 -translate-x-1/2 -rotate-1" />
        <FolderOpen aria-hidden="true" className="mx-auto h-10 w-10 text-accent" />
        <h2 className="mt-4 font-display text-2xl tracking-wide text-ink">
          {t.workspaceEmptyTitle}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-muted sm:text-sm">
          {t.workspaceSharedEmptyBody}
        </p>
      </div>
    </div>
  ) : (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-canvas/70 p-6 sm:p-10">
      <input
        ref={emptyFileInputRef}
        type="file"
        multiple
        accept="application/pdf,.pdf"
        className="hidden"
        disabled={uploading}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) void handleUploadFiles(files);
        }}
      />

      <div
        role="button"
        tabIndex={uploading ? -1 : 0}
        aria-disabled={uploading}
        onClick={() => {
          if (!uploading) emptyFileInputRef.current?.click();
        }}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !uploading) {
            e.preventDefault();
            emptyFileInputRef.current?.click();
          }
        }}
        onDragEnter={handleEmptyDragEnter}
        onDragOver={handleEmptyDragOver}
        onDragLeave={handleEmptyDragLeave}
        onDrop={handleEmptyDrop}
        className={`group relative flex w-full max-w-xl select-none flex-col items-center justify-center rounded-2xl border-2 border-dashed px-8 py-12 text-center transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          uploading
            ? "cursor-default border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] opacity-80 shadow-[var(--sk-paper-shadow)]"
            : emptyDragging
              ? "-translate-y-0.5 cursor-copy border-accent bg-accent-soft shadow-[var(--sk-paper-shadow-lift)] ring-4 ring-accent/15"
              : "cursor-pointer border-[var(--sk-sticky-line)] bg-[var(--sk-sticky-bg)] shadow-[var(--sk-paper-shadow)] hover:-translate-y-0.5 hover:border-accent-line hover:bg-surface hover:shadow-[var(--sk-paper-shadow-lift)]"
        }`}
      >
        <WashiTape variant={folder.color} className="-top-2.5 left-1/2 -translate-x-1/2 -rotate-1" />

        <div className="pointer-events-none flex flex-col items-center">
          <span
            aria-hidden="true"
            className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border transition-transform ${
              emptyDragging
                ? "scale-110 border-accent-line bg-surface text-accent"
                : "border-[var(--sk-sticky-line)] bg-surface/85 text-accent group-hover:scale-105"
            }`}
          >
            {uploading ? (
              <LoaderCircle className="h-7 w-7 motion-safe:animate-spin" />
            ) : (
              <Upload className="h-7 w-7" />
            )}
          </span>

          <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
            {emptyDragging
              ? t.workspaceEmptyDropTitle
              : uploading
                ? t.uploading
                : t.workspaceEmptyTitle}
          </h2>

          <p className="mt-2 max-w-md text-xs leading-relaxed text-muted sm:text-sm">
            {emptyDragging ? t.workspaceEmptyDropHint : t.workspaceEmptyBody}
          </p>

          <p className="mt-2 text-[11px] text-subtle">{t.uploadLimits}</p>

          {!uploading && !emptyDragging && (
            <span className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition group-hover:bg-primary-hover">
              <Upload aria-hidden="true" className="h-4 w-4" />
              <span>{t.workspaceEmptyUploadCta}</span>
            </span>
          )}

          {uploadError && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2 text-xs font-medium text-danger"
            >
              {uploadError}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  const effectiveGroupId = queryGroupId ?? sharedGroups[0]?.id ?? null;

  return (
    <WorkspaceCore
      activeDocumentId={activeDocId}
      accountId={accountId}
      groupId={effectiveGroupId}
      initialPage={initialPageForActiveDoc}
      initialPackId={queryPackId}
      initialCardIndex={queryCardIndex}
      folderContext={{
        folder,
        documents,
        selectedDocIds,
        isOwner,
        sharedGroups,
        folderInsights,
        onFolderInsightsUpdated: handleFolderInsightsUpdated,
        leftSidebarOpen,
        onToggleLeftSidebar: () => setLeftSidebarOpen((open) => !open),
        leftSidebarNode,
        emptyCenterNode,
        onSelectActiveDoc: handleSelectActiveDoc,
        onFocusSingleDocForAi: handleFocusSingleDocForAi,
        onActivePageChange: handleActivePageChange,
      }}
    />
  );
}

export default function FolderWorkspacePage() {
  return (
    <Suspense fallback={<FolderWorkspaceFallback />}>
      <FolderWorkspaceContent />
    </Suspense>
  );
}
