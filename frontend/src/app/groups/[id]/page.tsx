"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Crown,
  ExternalLink,
  FileText,
  Layers,
  LoaderCircle,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  StickyNote,
  Trash2,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { getInitial, NavigationHint, useAccountId } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { WashiTape } from "@/components/JournalDecor";
import { Modal } from "@/components/Modal";
import { usePreferences } from "@/components/Preferences";
import { useStudyTools } from "@/components/StudyToolsProvider";
import {
  deleteGroup,
  fetchGroupDetail,
  fetchLibrary,
  getApiErrorCode,
  isGroupsNotMigratedError,
  leaveOrKickGroupMember,
  regenerateGroupCode,
  shareDocumentToGroup,
  unshareDocumentFromGroup,
  updateGroupDocumentSettings,
} from "@/lib/api";
import { getGroupErrorMessage, groupsCopy } from "@/lib/groups-copy";
import type { LibraryDocument, StudyGroupDetail, StudyGroupDocument } from "@/lib/types";

type ConfirmModal = "delete" | "leave" | null;

export default function StudyGroupDetailPage() {
  const params = useParams<{ id: string }>();
  const groupId = typeof params?.id === "string" ? params.id : "";
  const router = useRouter();
  const accountId = useAccountId();
  const { locale } = usePreferences();
  const { addNotification } = useStudyTools();
  const copy = groupsCopy[locale];

  const [group, setGroup] = useState<StudyGroupDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notMigrated, setNotMigrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Invite code copy & regenerate state
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  // Delete / Leave modal state
  const [confirmModal, setConfirmModal] = useState<ConfirmModal>(null);
  const [processingGroupAction, setProcessingGroupAction] = useState(false);

  // Share from library modal state
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [libraryDocs, setLibraryDocs] = useState<LibraryDocument[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [librarySearch, setLibrarySearch] = useState("");
  const [shareOwnerNotes, setShareOwnerNotes] = useState(false);
  const [sharingDocId, setSharingDocId] = useState<string | null>(null);
  const [togglingNotesDocId, setTogglingNotesDocId] = useState<string | null>(null);

  // Inline 2-step confirm states for unshare & kick
  const [confirmUnshareId, setConfirmUnshareId] = useState<string | null>(null);
  const [unsharingDocId, setUnsharingDocId] = useState<string | null>(null);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [kickingUserId, setKickingUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!groupId) return;
    let active = true;
    fetchGroupDetail(groupId)
      .then((data) => {
        if (!active) return;
        setGroup(data);
        setNotMigrated(false);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        if (isGroupsNotMigratedError(err)) {
          setNotMigrated(true);
          setLoadError(null);
        } else {
          setLoadError(getGroupErrorMessage(getApiErrorCode(err), locale, "loadDetailFailed"));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [groupId, locale]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const isOwner = group?.role === "owner";

  const sharedDocIds = useMemo(
    () => new Set(group?.documents.map((d) => d.document_id) ?? []),
    [group?.documents],
  );

  const filteredLibraryDocs = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    if (!q) return libraryDocs;
    return libraryDocs.filter((doc) => doc.title.toLowerCase().includes(q));
  }, [libraryDocs, librarySearch]);

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(locale === "vi" ? "vi-VN" : "en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    } catch {
      return iso;
    }
  };

  const handleCopyInviteCode = async () => {
    if (!group) return;
    setActionError(null);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(group.invite_code);
      } else {
        const helper = document.createElement("textarea");
        helper.value = group.invite_code;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
      addNotification({
        type: "document",
        title: copy.toastCodeCopiedTitle,
        message: copy.toastCodeCopiedBody(group.invite_code),
      });
    } catch {
      setActionError(copy.errors.copyFailed);
    }
  };

  const handleRegenerateCode = async () => {
    if (!group || !isOwner || regenerating) return;
    setRegenerating(true);
    setActionError(null);
    try {
      const res = await regenerateGroupCode(group.id);
      setGroup((prev) => (prev ? { ...prev, invite_code: res.invite_code } : prev));
      addNotification({
        type: "document",
        title: copy.toastCodeRegeneratedTitle,
        message: copy.toastCodeRegeneratedBody(res.invite_code),
      });
    } catch (err) {
      setActionError(getGroupErrorMessage(getApiErrorCode(err), locale, "regenerateFailed"));
    } finally {
      setRegenerating(false);
    }
  };

  const handleOpenShareModal = () => {
    setShareModalOpen(true);
    setLibrarySearch("");
    setShareOwnerNotes(false);
    setLibraryError(null);
    setLoadingLibrary(true);
    fetchLibrary()
      .then((docs) => {
        setLibraryDocs(docs);
      })
      .catch((err) => {
        setLibraryError(getGroupErrorMessage(getApiErrorCode(err), locale, "loadLibraryFailed"));
      })
      .finally(() => {
        setLoadingLibrary(false);
      });
  };

  const handleShareDoc = async (doc: LibraryDocument) => {
    if (!group || sharingDocId) return;
    setSharingDocId(doc.id);
    setLibraryError(null);
    try {
      await shareDocumentToGroup(group.id, doc.id, shareOwnerNotes);
      const updated = await fetchGroupDetail(group.id);
      setGroup(updated);
      addNotification({
        type: "document",
        title: copy.toastDocSharedTitle,
        message: copy.toastDocSharedBody(doc.title, group.name),
      });
    } catch (err) {
      setLibraryError(getGroupErrorMessage(getApiErrorCode(err), locale, "shareFailed"));
    } finally {
      setSharingDocId(null);
    }
  };

  const handleToggleShareOwnerNotes = async (doc: StudyGroupDocument) => {
    if (!group || togglingNotesDocId) return;
    const nextValue = !doc.share_owner_notes;
    setTogglingNotesDocId(doc.document_id);
    setActionError(null);
    try {
      const updated = await updateGroupDocumentSettings(group.id, doc.document_id, {
        share_owner_notes: nextValue,
      });
      setGroup((prev) =>
        prev
          ? {
              ...prev,
              documents: prev.documents.map((item) =>
                item.document_id === doc.document_id
                  ? { ...item, share_owner_notes: updated.share_owner_notes }
                  : item,
              ),
            }
          : prev,
      );
      addNotification({
        type: "document",
        title: updated.share_owner_notes
          ? copy.toastOwnerNotesOnTitle
          : copy.toastOwnerNotesOffTitle,
        message: updated.share_owner_notes
          ? copy.toastOwnerNotesOnBody(doc.title)
          : copy.toastOwnerNotesOffBody(doc.title),
      });
    } catch (err) {
      setActionError(
        getGroupErrorMessage(getApiErrorCode(err), locale, "updateShareSettingsFailed"),
      );
    } finally {
      setTogglingNotesDocId(null);
    }
  };

  const handleUnshareDoc = async (documentId: string, title: string) => {
    if (!group || unsharingDocId) return;
    setUnsharingDocId(documentId);
    setActionError(null);
    try {
      await unshareDocumentFromGroup(group.id, documentId);
      setGroup((prev) =>
        prev
          ? {
              ...prev,
              documents: prev.documents.filter((d) => d.document_id !== documentId),
            }
          : prev,
      );
      setConfirmUnshareId(null);
      addNotification({
        type: "document",
        title: copy.toastDocUnsharedTitle,
        message: copy.toastDocUnsharedBody(title),
      });
    } catch (err) {
      setActionError(getGroupErrorMessage(getApiErrorCode(err), locale, "unshareFailed"));
    } finally {
      setUnsharingDocId(null);
    }
  };

  const handleKickMember = async (memberUserId: string, displayName: string) => {
    if (!group || !isOwner || kickingUserId) return;
    setKickingUserId(memberUserId);
    setActionError(null);
    try {
      await leaveOrKickGroupMember(group.id, memberUserId);
      setGroup((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.filter((m) => m.user_id !== memberUserId),
            }
          : prev,
      );
      setConfirmKickId(null);
      addNotification({
        type: "document",
        title: copy.toastMemberKickedTitle,
        message: copy.toastMemberKickedBody(displayName),
      });
    } catch (err) {
      setActionError(getGroupErrorMessage(getApiErrorCode(err), locale, "kickFailed"));
    } finally {
      setKickingUserId(null);
    }
  };

  const handleDeleteGroup = async () => {
    if (!group || !isOwner || processingGroupAction) return;
    setProcessingGroupAction(true);
    setActionError(null);
    try {
      await deleteGroup(group.id);
      setConfirmModal(null);
      addNotification({
        type: "document",
        title: copy.toastGroupDeletedTitle,
        message: copy.toastGroupDeletedBody(group.name),
      });
      router.push("/groups");
    } catch (err) {
      setConfirmModal(null);
      setActionError(getGroupErrorMessage(getApiErrorCode(err), locale, "deleteFailed"));
    } finally {
      setProcessingGroupAction(false);
    }
  };

  const handleLeaveGroup = async () => {
    if (!group || isOwner || processingGroupAction) return;
    setProcessingGroupAction(true);
    setActionError(null);
    try {
      await leaveOrKickGroupMember(group.id);
      setConfirmModal(null);
      addNotification({
        type: "document",
        title: copy.toastLeftGroupTitle,
        message: copy.toastLeftGroupBody(group.name),
      });
      router.push("/groups");
    } catch (err) {
      setConfirmModal(null);
      setActionError(getGroupErrorMessage(getApiErrorCode(err), locale, "leaveFailed"));
    } finally {
      setProcessingGroupAction(false);
    }
  };

  return (
    <AppShell mobileTitle={group?.name || copy.pageTitle}>
      <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
        {/* Back Link */}
        <div className="mb-5">
          <Link
            href="/groups"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted transition hover:border-line-strong hover:bg-paper-alt hover:text-ink"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{copy.backToGroups}</span>
          </Link>
        </div>

        {/* Migration Banner */}
        {notMigrated && (
          <section
            role="status"
            className="paper-card relative mb-6 border-warning-line bg-warning-soft/80 p-5"
          >
            <WashiTape variant="yellow" className="-top-2 left-6 -rotate-1" />
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-warning-line bg-surface text-warning"
              >
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-xl tracking-wide text-warning">
                  {copy.migrationTitle}
                </h1>
                <p className="mt-1 text-sm text-ink/90">{copy.migrationDescription}</p>
                <code className="mt-2.5 inline-block rounded-lg border border-warning-line/70 bg-surface px-2.5 py-1 font-mono text-xs font-semibold text-ink">
                  {copy.migrationFile}
                </code>
              </div>
            </div>
          </section>
        )}

        {/* Loading Skeleton */}
        {loading && (
          <div role="status" aria-label={copy.loadingDetail} className="space-y-5">
            <div className="h-40 rounded-2xl border border-line bg-surface motion-safe:animate-pulse" />
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="h-64 rounded-2xl border border-line bg-surface motion-safe:animate-pulse lg:col-span-8" />
              <div className="h-64 rounded-2xl border border-line bg-surface motion-safe:animate-pulse lg:col-span-4" />
            </div>
          </div>
        )}

        {/* Not Found / Load Error */}
        {!loading && !notMigrated && !group && (
          <section className="paper-card relative mx-auto max-w-lg px-6 py-10 text-center">
            <WashiTape variant="pink" className="-top-2 left-1/2 -translate-x-1/2 -rotate-1" />
            <h1 className="font-display text-2xl tracking-wide text-ink">
              {copy.notFoundTitle}
            </h1>
            <p className="mt-2 text-sm text-muted">
              {loadError || copy.notFoundDescription}
            </p>
            <div className="mt-5">
              <Link
                href="/groups"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover"
              >
                <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                <span>{copy.backToGroups}</span>
              </Link>
            </div>
          </section>
        )}

        {/* Main Group Detail Content */}
        {!loading && group && (
          <>
            {/* Group Header Paper Card */}
            <section className="paper-card relative mb-6 p-5 pt-6 sm:p-6">
              <WashiTape variant="pink" className="-top-2 left-7 -rotate-1" />

              <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                {/* Left: Title & Badges */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                        isOwner
                          ? "border-hl-pink-line bg-hl-pink text-hl-pink-ink"
                          : "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                      }`}
                    >
                      {isOwner && <Crown aria-hidden="true" className="h-3 w-3" />}
                      <span>{isOwner ? copy.roleOwner : copy.roleMember}</span>
                    </span>

                    {group.subject && (
                      <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-paper-alt px-2.5 py-0.5 text-xs font-medium text-muted">
                        <BookOpen aria-hidden="true" className="h-3 w-3 shrink-0 text-subtle" />
                        <span className="truncate">{group.subject}</span>
                      </span>
                    )}

                    <span className="inline-flex items-center gap-1 rounded-full border border-hl-mint-line bg-hl-mint px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-hl-mint-ink">
                      <Users aria-hidden="true" className="h-3 w-3" />
                      <span>
                        {group.members.length}/{group.max_members}
                      </span>
                    </span>
                  </div>

                  <h1 className="mt-3 break-words font-display text-3xl leading-tight tracking-wide text-ink sm:text-4xl">
                    {group.name}
                  </h1>

                  <p className="mt-1.5 text-xs text-subtle">
                    {copy.createdOn(formatDate(group.created_at))}
                  </p>
                </div>

                {/* Right: Invite Code Box + Group Danger/Leave Action */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch lg:flex-col lg:items-end">
                  <div className="rounded-xl border border-dashed border-hl-yellow-line bg-hl-yellow/40 px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold tracking-wide text-hl-yellow-ink/85 uppercase">
                      {copy.inviteCodeBoxLabel}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="select-all font-mono text-lg font-bold tracking-[0.14em] text-hl-yellow-ink">
                        {group.invite_code}
                      </span>

                      <button
                        type="button"
                        onClick={handleCopyInviteCode}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-hl-yellow-line bg-surface px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-hl-mint hover:text-hl-mint-ink"
                      >
                        {copied ? (
                          <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                        ) : (
                          <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                        <span>{copied ? copy.copiedCode : copy.copyCode}</span>
                      </button>

                      {isOwner && (
                        <button
                          type="button"
                          disabled={regenerating}
                          onClick={handleRegenerateCode}
                          title={copy.regenerateCode}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line bg-surface/90 px-2.5 py-1 text-xs font-medium text-muted transition hover:border-line-strong hover:text-ink disabled:opacity-60"
                        >
                          <RefreshCw
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 ${regenerating ? "animate-spin" : ""}`}
                          />
                          <span>{regenerating ? copy.regeneratingCode : copy.regenerateCode}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center sm:self-end">
                    {isOwner ? (
                      <button
                        type="button"
                        onClick={() => setConfirmModal("delete")}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-danger-line bg-danger-soft px-3 py-1.5 text-xs font-semibold text-danger transition hover:opacity-90"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{copy.deleteGroupButton}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmModal("leave")}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-muted transition hover:border-danger-line hover:bg-danger-soft hover:text-danger"
                      >
                        <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>{copy.leaveGroupButton}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Action Error Banner */}
            {actionError && (
              <p
                role="alert"
                className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger"
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  aria-label={copy.close}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-surface/40"
                >
                  <X className="h-4 w-4" />
                </button>
              </p>
            )}

            {/* Two-Column Content Grid */}
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Section 1: Shared Documents & Study Packs */}
              <section className="paper-card p-5 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                    >
                      <FileText className="h-4 w-4" />
                    </span>
                    <h2 className="font-display text-2xl tracking-wide text-ink">
                      {copy.sharedDocsTitle}
                    </h2>
                    <span className="rounded-full bg-paper-alt px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-subtle">
                      {group.documents.length}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenShareModal}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink shadow-[1px_2px_6px_rgba(43,43,43,0.12)] transition hover:bg-primary-hover"
                  >
                    <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>{copy.shareFromLibraryButton}</span>
                  </button>
                </div>

                {group.documents.length === 0 ? (
                  <div className="mt-5 rounded-2xl border border-dashed border-line-strong/80 bg-paper-alt/70 px-5 py-8 text-center">
                    <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl border border-hl-sky-line bg-hl-sky text-hl-sky-ink">
                      <FileText aria-hidden="true" className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 font-display text-xl tracking-wide text-ink">
                      {copy.emptyDocsTitle}
                    </h3>
                    <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted">
                      {copy.emptyDocsDescription}
                    </p>
                    <button
                      type="button"
                      onClick={handleOpenShareModal}
                      className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-hl-mint-line bg-hl-mint px-3.5 py-1.5 text-xs font-semibold text-hl-mint-ink transition hover:opacity-90"
                    >
                      <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>{copy.shareFromLibraryButton}</span>
                    </button>
                  </div>
                ) : (
                  <ul className="mt-4 divide-y divide-dashed divide-line">
                    {group.documents.map((doc) => {
                      const isDocOwner = Boolean(
                        accountId && (doc.owner_id ?? doc.shared_by) === accountId,
                      );
                      const canUnshare = isOwner || doc.shared_by === accountId;
                      const isConfirming = confirmUnshareId === doc.document_id;
                      const isUnsharing = unsharingDocId === doc.document_id;
                      const isTogglingNotes = togglingNotesDocId === doc.document_id;
                      const workspaceHref = `/workspace/${doc.document_id}?groupId=${group.id}`;

                      return (
                        <li
                          key={doc.document_id}
                          className="flex flex-col gap-3 py-3.5 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <Link
                              href={workspaceHref}
                              className="group inline-flex max-w-full items-center gap-2 text-sm font-semibold text-ink transition hover:text-accent"
                            >
                              <span
                                aria-hidden="true"
                                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-paper-alt text-accent group-hover:border-hl-sky-line group-hover:bg-hl-sky group-hover:text-hl-sky-ink"
                              >
                                <FileText className="h-4 w-4" />
                              </span>
                              <span className="truncate">{doc.title}</span>
                              <NavigationHint label={copy.openWorkspaceButton} />
                            </Link>

                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-10 text-xs text-subtle">
                              <span className="font-mono tabular-nums">
                                {copy.pagesCount(doc.page_count)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">
                                {copy.sharedByLabel(doc.shared_by_name)}
                              </span>
                              {doc.study_pack_count > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-hl-mint-line bg-hl-mint px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-hl-mint-ink">
                                  <Layers aria-hidden="true" className="h-3 w-3" />
                                  <span>{copy.studyPacksCount(doc.study_pack_count)}</span>
                                </span>
                              )}
                              {doc.share_owner_notes && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-hl-yellow-line bg-hl-yellow/80 px-2 py-0.5 text-[11px] font-semibold text-hl-yellow-ink">
                                  <StickyNote aria-hidden="true" className="h-3 w-3" />
                                  <span>{copy.ownerNotesSharedBadge}</span>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-10 sm:pl-0">
                            {isDocOwner && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(doc.share_owner_notes)}
                                disabled={Boolean(togglingNotesDocId)}
                                onClick={() => void handleToggleShareOwnerNotes(doc)}
                                title={copy.shareOwnerNotesLabel}
                                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-60 ${
                                  doc.share_owner_notes
                                    ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink hover:opacity-90"
                                    : "border-line bg-surface text-muted hover:border-hl-yellow-line hover:bg-hl-yellow/45 hover:text-hl-yellow-ink"
                                }`}
                              >
                                {isTogglingNotes ? (
                                  <LoaderCircle
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5 animate-spin"
                                  />
                                ) : (
                                  <StickyNote aria-hidden="true" className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {isTogglingNotes
                                    ? copy.updatingOwnerNotes
                                    : doc.share_owner_notes
                                      ? copy.toggleOwnerNotesHide
                                      : copy.toggleOwnerNotesShare}
                                </span>
                              </button>
                            )}

                            <Link
                              href={workspaceHref}
                              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-hl-sky-line bg-hl-sky px-2.5 py-1 text-xs font-semibold text-hl-sky-ink transition hover:opacity-90"
                            >
                              <span>{copy.openWorkspaceButton}</span>
                              <ExternalLink aria-hidden="true" className="h-3 w-3" />
                            </Link>

                            {canUnshare &&
                              (isConfirming ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={isUnsharing}
                                    onClick={() => handleUnshareDoc(doc.document_id, doc.title)}
                                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-danger-line bg-danger-soft px-2.5 py-1 text-xs font-semibold text-danger transition hover:opacity-90 disabled:opacity-60"
                                  >
                                    {isUnsharing && (
                                      <LoaderCircle
                                        aria-hidden="true"
                                        className="h-3 w-3 animate-spin"
                                      />
                                    )}
                                    <span>
                                      {isUnsharing ? copy.unsharing : copy.confirmUnshare}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isUnsharing}
                                    onClick={() => setConfirmUnshareId(null)}
                                    aria-label={copy.cancel}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted hover:text-ink"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmUnshareId(doc.document_id)}
                                  title={copy.unshareButton}
                                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-muted transition hover:border-danger-line hover:bg-danger-soft hover:text-danger"
                                >
                                  <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                                  <span>{copy.unshareButton}</span>
                                </button>
                              ))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Section 2: Members */}
              <section className="paper-card p-5 lg:col-span-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-hl-pink-line bg-hl-pink text-hl-pink-ink"
                    >
                      <Users className="h-4 w-4" />
                    </span>
                    <h2 className="font-display text-2xl tracking-wide text-ink">
                      {copy.membersTitle}
                    </h2>
                  </div>

                  <span className="rounded-full bg-paper-alt px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-subtle">
                    {group.members.length}/{group.max_members}
                  </span>
                </div>

                <ul className="mt-4 divide-y divide-dashed divide-line">
                  {group.members.map((member) => {
                    const isSelf = member.user_id === accountId;
                    const memberIsOwner = member.role === "owner";
                    const canKick = isOwner && !isSelf && !memberIsOwner;
                    const isConfirmingKick = confirmKickId === member.user_id;
                    const isKicking = kickingUserId === member.user_id;
                    const initial = getInitial(member.display_name, locale);

                    return (
                      <li
                        key={member.user_id}
                        className="flex items-center justify-between gap-2.5 py-3 first:pt-1 last:pb-0"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-display text-base font-bold ${
                              memberIsOwner
                                ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                                : "border-hl-sky-line bg-hl-sky text-hl-sky-ink"
                            }`}
                          >
                            {initial}
                          </span>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-ink">
                                {member.display_name}
                              </span>
                              {isSelf && (
                                <span className="rounded-md bg-inset px-1.5 py-0.5 text-[11px] font-medium text-muted">
                                  {copy.youBadge}
                                </span>
                              )}
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-subtle">
                              <span
                                className={`inline-flex items-center gap-1 font-medium ${
                                  memberIsOwner ? "text-hl-pink-ink" : "text-muted"
                                }`}
                              >
                                {memberIsOwner && (
                                  <Crown aria-hidden="true" className="h-3 w-3" />
                                )}
                                <span>
                                  {memberIsOwner ? copy.roleOwner : copy.roleMember}
                                </span>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {copy.joinedOn(formatDate(member.joined_at))}
                              </span>
                            </div>
                          </div>
                        </div>

                        {canKick &&
                          (isConfirmingKick ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={isKicking}
                                onClick={() =>
                                  handleKickMember(member.user_id, member.display_name)
                                }
                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-danger-line bg-danger-soft px-2 py-1 text-xs font-semibold text-danger disabled:opacity-60"
                              >
                                {isKicking && (
                                  <LoaderCircle
                                    aria-hidden="true"
                                    className="h-3 w-3 animate-spin"
                                  />
                                )}
                                <span>{isKicking ? copy.kicking : copy.kickButton}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isKicking}
                                onClick={() => setConfirmKickId(null)}
                                aria-label={copy.cancel}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted hover:text-ink"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmKickId(member.user_id)}
                              title={copy.confirmKick}
                              aria-label={`${copy.kickButton} ${member.display_name}`}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-subtle transition hover:border-danger-line hover:bg-danger-soft hover:text-danger"
                            >
                              <UserMinus className="h-4 w-4" />
                            </button>
                          ))}

                        {!isOwner && isSelf && (
                          <button
                            type="button"
                            onClick={() => setConfirmModal("leave")}
                            className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-muted transition hover:border-danger-line hover:bg-danger-soft hover:text-danger"
                          >
                            <LogOut aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>{copy.leaveGroupButton}</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          </>
        )}

        {/* Share PDF from Library Modal */}
        {shareModalOpen && group && (
          <Modal
            titleId="share-library-modal-title"
            onClose={() => {
              if (!sharingDocId) setShareModalOpen(false);
            }}
            className="items-center justify-center p-4"
          >
            <div className="paper-card relative flex max-h-[85dvh] w-full max-w-lg flex-col p-6">
              <WashiTape variant="mint" className="-top-2 left-8 -rotate-1" />

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="share-library-modal-title"
                    className="font-display text-2xl tracking-wide text-ink"
                  >
                    {copy.shareModalTitle}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {copy.shareModalSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(sharingDocId)}
                  onClick={() => setShareModalOpen(false)}
                  aria-label={copy.close}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Share personal notes toggle */}
              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-hl-yellow-line/80 bg-hl-yellow/35 px-3.5 py-2.5 transition hover:bg-hl-yellow/50">
                <input
                  type="checkbox"
                  checked={shareOwnerNotes}
                  onChange={(e) => setShareOwnerNotes(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-accent"
                />
                <span className="min-w-0 text-xs">
                  <span className="block font-semibold text-ink">
                    {copy.shareOwnerNotesLabel}
                  </span>
                  <span className="mt-0.5 block leading-relaxed text-muted">
                    {copy.shareOwnerNotesHint}
                  </span>
                </span>
              </label>

              {libraryDocs.length > 3 && (
                <div className="relative mt-4">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle"
                  />
                  <input
                    type="search"
                    value={librarySearch}
                    onChange={(e) => setLibrarySearch(e.target.value)}
                    placeholder={copy.searchLibraryPlaceholder}
                    className="w-full rounded-xl border border-line bg-paper-alt py-2 pl-9 pr-3 text-sm text-ink transition focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </div>
              )}

              {libraryError && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                >
                  {libraryError}
                </p>
              )}

              <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
                {loadingLibrary ? (
                  <div
                    role="status"
                    aria-label={copy.loadingLibrary}
                    className="space-y-2.5 py-2"
                  >
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-14 rounded-xl bg-paper-alt motion-safe:animate-pulse"
                      />
                    ))}
                  </div>
                ) : libraryDocs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-line-strong/80 bg-paper-alt px-5 py-8 text-center">
                    <p className="font-display text-lg text-ink">{copy.emptyLibraryTitle}</p>
                    <p className="mt-1 text-xs text-muted">{copy.emptyLibraryDescription}</p>
                    <Link
                      href="/dashboard"
                      className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover"
                    >
                      <span>{copy.goToLibrary}</span>
                    </Link>
                  </div>
                ) : filteredLibraryDocs.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted">{copy.noMatchingDocs}</p>
                ) : (
                  <ul className="space-y-2">
                    {filteredLibraryDocs.map((doc) => {
                      const alreadyShared = sharedDocIds.has(doc.id);
                      const isSharingThis = sharingDocId === doc.id;
                      const packCount = doc.study_packs?.[0]?.count ?? 0;

                      return (
                        <li
                          key={doc.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper-alt/70 px-3.5 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent"
                            >
                              <FileText className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-ink">
                                {doc.title}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-subtle">
                                <span className="font-mono tabular-nums">
                                  {copy.pagesCount(doc.page_count)}
                                </span>
                                {packCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {copy.studyPacksCount(packCount)}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          {alreadyShared ? (
                            <span className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-hl-mint-line bg-hl-mint px-2.5 py-1 text-xs font-semibold text-hl-mint-ink">
                              <Check aria-hidden="true" className="h-3.5 w-3.5" />
                              <span>{copy.alreadyShared}</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={Boolean(sharingDocId)}
                              onClick={() => handleShareDoc(doc)}
                              className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-60"
                            >
                              {isSharingThis ? (
                                <LoaderCircle
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 animate-spin"
                                />
                              ) : (
                                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {isSharingThis ? copy.sharingAction : copy.shareAction}
                              </span>
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="mt-4 flex justify-end border-t border-dashed border-line pt-3">
                <button
                  type="button"
                  disabled={Boolean(sharingDocId)}
                  onClick={() => setShareModalOpen(false)}
                  className="inline-flex min-h-9 items-center rounded-xl border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-muted transition hover:bg-inset hover:text-ink"
                >
                  {copy.close}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {/* Delete Group Confirmation Modal */}
        {confirmModal === "delete" && group && (
          <Modal
            titleId="delete-group-modal-title"
            onClose={() => {
              if (!processingGroupAction) setConfirmModal(null);
            }}
            className="items-center justify-center p-4"
          >
            <div className="paper-card relative w-full max-w-md p-6">
              <WashiTape variant="pink" className="-top-2 left-8 -rotate-1" />
              <h2
                id="delete-group-modal-title"
                className="font-display text-2xl tracking-wide text-danger"
              >
                {copy.deleteModalTitle}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {copy.deleteModalDescription(group.name)}
              </p>
              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={processingGroupAction}
                  onClick={() => setConfirmModal(null)}
                  className="inline-flex min-h-10 items-center rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  {copy.cancel}
                </button>
                <button
                  type="button"
                  disabled={processingGroupAction}
                  onClick={handleDeleteGroup}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-2 text-sm font-semibold text-danger transition hover:opacity-90 disabled:opacity-60"
                >
                  {processingGroupAction && (
                    <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                  )}
                  <span>
                    {processingGroupAction ? copy.deletingGroup : copy.confirmDeleteGroup}
                  </span>
                </button>
              </div>
            </div>
          </Modal>
        )}

        {/* Leave Group Confirmation Modal */}
        {confirmModal === "leave" && group && (
          <Modal
            titleId="leave-group-modal-title"
            onClose={() => {
              if (!processingGroupAction) setConfirmModal(null);
            }}
            className="items-center justify-center p-4"
          >
            <div className="paper-card relative w-full max-w-md p-6">
              <WashiTape variant="yellow" className="-top-2 left-8 -rotate-1" />
              <h2
                id="leave-group-modal-title"
                className="font-display text-2xl tracking-wide text-ink"
              >
                {copy.leaveModalTitle}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {copy.leaveModalDescription(group.name)}
              </p>
              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={processingGroupAction}
                  onClick={() => setConfirmModal(null)}
                  className="inline-flex min-h-10 items-center rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-muted transition hover:bg-inset hover:text-ink"
                >
                  {copy.cancel}
                </button>
                <button
                  type="button"
                  disabled={processingGroupAction}
                  onClick={handleLeaveGroup}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-danger-line bg-danger-soft px-4 py-2 text-sm font-semibold text-danger transition hover:opacity-90 disabled:opacity-60"
                >
                  {processingGroupAction && (
                    <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                  )}
                  <span>
                    {processingGroupAction ? copy.leavingGroup : copy.confirmLeaveGroup}
                  </span>
                </button>
              </div>
            </div>
          </Modal>
        )}
      </main>
    </AppShell>
  );
}
