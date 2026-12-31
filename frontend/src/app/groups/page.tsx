"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Crown,
  FileText,
  KeyRound,
  LoaderCircle,
  Plus,
  Users,
  X,
} from "lucide-react";
import { NavigationHint } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { WashiTape } from "@/components/JournalDecor";
import { Modal } from "@/components/Modal";
import { usePreferences } from "@/components/Preferences";
import { useStudyTools } from "@/components/StudyToolsProvider";
import {
  createGroup,
  fetchGroups,
  getApiErrorCode,
  isGroupsNotMigratedError,
  joinGroup,
} from "@/lib/api";
import { getGroupErrorMessage, groupsCopy } from "@/lib/groups-copy";
import type { StudyGroupSummary } from "@/lib/types";

const TAPE_VARIANTS = ["pink", "sky", "mint", "yellow"] as const;

type ActiveModal = "create" | "join" | null;

export default function StudyGroupsPage() {
  const router = useRouter();
  const { locale } = usePreferences();
  const { addNotification } = useStudyTools();
  const copy = groupsCopy[locale];

  const [groups, setGroups] = useState<StudyGroupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [notMigrated, setNotMigrated] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  // Create group form state
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [submittingCreate, setSubmittingCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Join group form state
  const [inviteCode, setInviteCode] = useState("");
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchGroups()
      .then((data) => {
        if (!active) return;
        setGroups(data);
        setNotMigrated(false);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        if (isGroupsNotMigratedError(err)) {
          setNotMigrated(true);
          setLoadError(null);
        } else {
          setLoadError(getGroupErrorMessage(getApiErrorCode(err), locale, "loadGroupsFailed"));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [locale]);

  const openCreateModal = () => {
    setName("");
    setSubject("");
    setCreateError(null);
    setActiveModal("create");
  };

  const openJoinModal = () => {
    setInviteCode("");
    setJoinError(null);
    setActiveModal("join");
  };

  const closeModal = () => {
    if (submittingCreate || submittingJoin) return;
    setActiveModal(null);
  };

  const handleCreateSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setCreateError(copy.groupNameRequired);
      return;
    }
    setSubmittingCreate(true);
    setCreateError(null);
    try {
      const trimmedSubject = subject.trim();
      const created = await createGroup({
        name: trimmedName,
        subject: trimmedSubject || null,
      });
      setGroups((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
      setActiveModal(null);
      addNotification({
        type: "document",
        title: copy.toastGroupCreatedTitle,
        message: copy.toastGroupCreatedBody(created.name, created.invite_code),
        href: `/groups/${created.id}`,
      });
      router.push(`/groups/${created.id}`);
    } catch (err) {
      if (isGroupsNotMigratedError(err)) {
        setNotMigrated(true);
        setActiveModal(null);
      } else {
        setCreateError(getGroupErrorMessage(getApiErrorCode(err), locale, "createFailed"));
      }
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleJoinSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedCode = inviteCode.replace(/\D/g, "").slice(0, 4);
    if (!normalizedCode) {
      setJoinError(copy.inviteCodeRequired);
      return;
    }
    if (!/^\d{4}$/.test(normalizedCode)) {
      setJoinError(copy.inviteCodeInvalid);
      return;
    }
    setSubmittingJoin(true);
    setJoinError(null);
    try {
      const joined = await joinGroup(normalizedCode);
      setGroups((prev) => [joined, ...prev.filter((g) => g.id !== joined.id)]);
      setActiveModal(null);
      addNotification({
        type: "document",
        title: copy.toastGroupJoinedTitle,
        message: copy.toastGroupJoinedBody(joined.name),
        href: `/groups/${joined.id}`,
      });
      router.push(`/groups/${joined.id}`);
    } catch (err) {
      if (isGroupsNotMigratedError(err)) {
        setNotMigrated(true);
        setActiveModal(null);
      } else {
        setJoinError(getGroupErrorMessage(getApiErrorCode(err), locale, "joinFailed"));
      }
    } finally {
      setSubmittingJoin(false);
    }
  };

  return (
    <AppShell mobileTitle={copy.pageTitle}>
      <main className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 sm:py-8 lg:px-8">
        {/* Page Header */}
        <div className="mb-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-3xl tracking-wide text-ink sm:text-4xl">
              {copy.pageTitle}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
              {copy.pageSubtitle}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={notMigrated}
              onClick={openJoinModal}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-hl-yellow-line bg-hl-yellow px-4 py-2 text-sm font-semibold text-hl-yellow-ink shadow-[1px_2px_6px_rgba(43,43,43,0.08)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{copy.joinGroupButton}</span>
            </button>

            <button
              type="button"
              disabled={notMigrated}
              onClick={openCreateModal}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-[1px_2px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{copy.createGroupButton}</span>
            </button>
          </div>
        </div>

        {/* Graceful Migration Banner */}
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
                <h2 className="font-display text-xl tracking-wide text-warning">
                  {copy.migrationTitle}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-ink/90">
                  {copy.migrationDescription}
                </p>
                <p className="mt-2.5">
                  <code className="inline-block rounded-lg border border-warning-line/70 bg-surface px-2.5 py-1 font-mono text-xs font-semibold text-ink">
                    {copy.migrationFile}
                  </code>
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Generic Load Error */}
        {loadError && !notMigrated && (
          <p
            role="alert"
            className="mb-6 rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger"
          >
            {loadError}
          </p>
        )}

        {/* Loading Skeleton */}
        {loading && (
          <div
            role="status"
            aria-label={copy.loadingGroups}
            className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
          >
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-48 rounded-2xl border border-line bg-surface motion-safe:animate-pulse"
              />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && !notMigrated && !loadError && groups.length === 0 && (
          <section className="paper-card relative mx-auto max-w-2xl px-6 py-10 text-center">
            <WashiTape variant="pink" className="-top-2 left-1/2 -translate-x-1/2 -rotate-1" />
            <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-hl-pink-line bg-hl-pink text-hl-pink-ink">
              <Users aria-hidden="true" className="h-7 w-7" />
            </div>
            <h2 className="mt-4 font-display text-2xl tracking-wide text-ink">
              {copy.emptyTitle}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">
              {copy.emptyDescription}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                <span>{copy.createGroupButton}</span>
              </button>
              <button
                type="button"
                onClick={openJoinModal}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-hl-yellow-line bg-hl-yellow px-4 py-2 text-sm font-semibold text-hl-yellow-ink transition hover:opacity-90"
              >
                <KeyRound aria-hidden="true" className="h-4 w-4" />
                <span>{copy.joinGroupButton}</span>
              </button>
            </div>
          </section>
        )}

        {/* Study Groups Grid */}
        {!loading && groups.length > 0 && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {groups.map((group, idx) => {
              const tapeVariant = TAPE_VARIANTS[idx % TAPE_VARIANTS.length];
              const isOwner = group.role === "owner";

              return (
                <Link
                  key={group.id}
                  href={`/groups/${group.id}`}
                  className="paper-card group relative flex flex-col justify-between p-5 pt-6 transition duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[var(--sk-paper-shadow-lift)]"
                >
                  <WashiTape
                    variant={tapeVariant}
                    className="-top-2 left-6 -rotate-1"
                  />

                  <div>
                    {/* Top Role & Invite Code Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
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

                      <span className="rounded-md border border-dashed border-line-strong/80 bg-paper-alt px-2 py-0.5 font-mono text-xs font-medium tracking-wider text-muted">
                        {group.invite_code}
                      </span>
                    </div>

                    {/* Group Name */}
                    <h2 className="mt-3 line-clamp-2 font-display text-2xl leading-snug tracking-wide text-ink group-hover:text-accent">
                      {group.name}
                      <NavigationHint label={copy.openingGroup} />
                    </h2>

                    {/* Subject Chip */}
                    <div className="mt-2">
                      <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-paper-alt px-2.5 py-1 text-xs font-medium text-muted">
                        <BookOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-subtle" />
                        <span className="truncate">{group.subject || copy.noSubject}</span>
                      </span>
                    </div>
                  </div>

                  {/* Bottom Stats Strip */}
                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-dashed border-line pt-3 text-xs font-medium text-muted">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Users aria-hidden="true" className="h-3.5 w-3.5 text-subtle" />
                        <span>
                          {group.member_count}/{group.max_members}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <FileText aria-hidden="true" className="h-3.5 w-3.5 text-subtle" />
                        <span>{copy.documentsCountLabel(group.document_count)}</span>
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 text-accent transition group-hover:translate-x-0.5">
                      <span className="sr-only">{copy.openGroup}</span>
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Create Group Modal */}
        {activeModal === "create" && (
          <Modal
            titleId="create-group-modal-title"
            onClose={closeModal}
            className="items-center justify-center p-4"
          >
            <div className="paper-card relative w-full max-w-md p-6">
              <WashiTape variant="pink" className="-top-2 left-8 -rotate-1" />

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="create-group-modal-title"
                    className="font-display text-2xl tracking-wide text-ink"
                  >
                    {copy.createModalTitle}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {copy.createModalSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label={copy.close}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="group-name-input"
                    className="block text-xs font-semibold text-ink"
                  >
                    {copy.groupNameLabel}
                  </label>
                  <input
                    id="group-name-input"
                    type="text"
                    required
                    maxLength={80}
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={copy.groupNamePlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-line bg-paper-alt px-3.5 py-2.5 text-sm text-ink transition focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="group-subject-input"
                    className="flex items-center gap-1.5 text-xs font-semibold text-ink"
                  >
                    <span>{copy.subjectLabel}</span>
                    <span className="font-normal text-subtle">({copy.optionalTag})</span>
                  </label>
                  <input
                    id="group-subject-input"
                    type="text"
                    maxLength={80}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={copy.subjectPlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-line bg-paper-alt px-3.5 py-2.5 text-sm text-ink transition focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-dashed border-hl-yellow-line/80 bg-hl-yellow/25 px-3.5 py-2.5 text-xs text-ink">
                  <Users
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-hl-yellow-ink"
                  />
                  <div className="min-w-0">
                    <span className="font-semibold text-ink">{copy.maxMembersLabel}: </span>
                    <span className="font-mono font-bold tabular-nums text-hl-yellow-ink">
                      {copy.maxMembersValue}
                    </span>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                      {copy.maxMembersHint}
                    </p>
                  </div>
                </div>

                {createError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                  >
                    {createError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={submittingCreate}
                    onClick={closeModal}
                    className="inline-flex min-h-10 items-center rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-muted transition hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={submittingCreate}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-60"
                  >
                    {submittingCreate && (
                      <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                    )}
                    <span>{submittingCreate ? copy.creating : copy.createSubmit}</span>
                  </button>
                </div>
              </form>
            </div>
          </Modal>
        )}

        {/* Join Group Modal */}
        {activeModal === "join" && (
          <Modal
            titleId="join-group-modal-title"
            onClose={closeModal}
            className="items-center justify-center p-4"
          >
            <div className="paper-card relative w-full max-w-md p-6">
              <WashiTape variant="yellow" className="-top-2 left-8 -rotate-1" />

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="join-group-modal-title"
                    className="font-display text-2xl tracking-wide text-ink"
                  >
                    {copy.joinModalTitle}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    {copy.joinModalSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label={copy.close}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-subtle transition hover:bg-inset hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleJoinSubmit} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="invite-code-input"
                    className="block text-xs font-semibold text-ink"
                  >
                    {copy.inviteCodeInputLabel}
                  </label>
                  <input
                    id="invite-code-input"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    required
                    maxLength={4}
                    autoFocus
                    autoComplete="one-time-code"
                    spellCheck={false}
                    value={inviteCode}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
                      setInviteCode(digits);
                      setJoinError(null);
                    }}
                    placeholder={copy.inviteCodePlaceholder}
                    className="mt-1.5 w-full rounded-xl border border-line bg-paper-alt px-3.5 py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] tabular-nums text-ink transition focus:border-accent focus:bg-surface focus:outline-none"
                  />
                </div>

                {joinError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                  >
                    {joinError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={submittingJoin}
                    onClick={closeModal}
                    className="inline-flex min-h-10 items-center rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-muted transition hover:bg-inset hover:text-ink"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={submittingJoin}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-hl-yellow-line bg-hl-yellow px-4 py-2 text-sm font-semibold text-hl-yellow-ink transition hover:opacity-90 disabled:opacity-60"
                  >
                    {submittingJoin && (
                      <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                    )}
                    <span>{submittingJoin ? copy.joining : copy.joinSubmit}</span>
                  </button>
                </div>
              </form>
            </div>
          </Modal>
        )}
      </main>
    </AppShell>
  );
}
