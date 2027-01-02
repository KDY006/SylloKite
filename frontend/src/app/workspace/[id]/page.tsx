"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAccountId } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { usePreferences } from "@/components/Preferences";
import { WorkspaceCore } from "@/components/WorkspaceCore";
import { fetchDocument, getApiError, getErrorText, type ErrorMessage } from "@/lib/api";
import type { DocumentMeta } from "@/lib/types";

function WorkspaceLoadingFallback() {
  const { t } = usePreferences();
  return (
    <AppShell>
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-subtle">
        <p role="status">{t.workspaceLoading}</p>
      </div>
    </AppShell>
  );
}

function WorkspaceLegacyContent() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const accountId = useAccountId();
  const { t } = usePreferences();

  const groupId = searchParams.get("groupId")?.trim() || null;
  const packId = searchParams.get("pack")?.trim() || null;
  const modeParam = searchParams.get("mode")?.trim() || null;
  const tabParam = searchParams.get("tab")?.trim() || null;
  const rawCard = Number(searchParams.get("card"));
  const initialCardIndex = Number.isInteger(rawCard) && rawCard >= 0 ? rawCard : 0;
  const rawPageParam = searchParams.get("page")?.trim() || "";
  const parsedPage = /^\d+$/.test(rawPageParam) ? Number.parseInt(rawPageParam, 10) : null;
  const initialPage = parsedPage !== null && parsedPage >= 1 ? parsedPage : null;

  const [doc, setDoc] = useState<DocumentMeta | null>(null);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    let active = true;
    fetchDocument(id)
      .then((data) => {
        if (!active) return;

        // Backward compatibility: seamlessly redirect owned documents belonging to a Workspace
        // into `/workspace/folder/[folderId]?doc=[id]...` when NOT opened from a Study Group.
        if (!groupId && data.folder_id && data.is_owner !== false) {
          setRedirecting(true);
          const nextParams = new URLSearchParams();
          nextParams.set("doc", data.id);
          if (initialPage && initialPage >= 1) nextParams.set("page", String(initialPage));
          if (packId) nextParams.set("pack", packId);
          if (packId && initialCardIndex > 0) nextParams.set("card", String(initialCardIndex));
          if (modeParam) nextParams.set("mode", modeParam);
          if (tabParam) nextParams.set("tab", tabParam);
          router.replace(`/workspace/folder/${encodeURIComponent(data.folder_id)}?${nextParams.toString()}`);
          return;
        }

        setDoc(data);
      })
      .catch((err) => {
        if (active) setError(getApiError(err, "workspaceError"));
      });

    return () => {
      active = false;
    };
  }, [groupId, id, initialCardIndex, initialPage, modeParam, packId, router, tabParam]);

  if (error) {
    return (
      <AppShell>
        <main className="mx-auto max-w-md px-6 pt-16 text-center">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
            <p role="alert" className="text-sm font-medium text-danger">
              {getErrorText(error, t)}
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex min-h-9 items-center rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover"
            >
              {t.backHome}
            </Link>
          </div>
        </main>
      </AppShell>
    );
  }

  if (redirecting || !doc) {
    return <WorkspaceLoadingFallback />;
  }

  return (
    <WorkspaceCore
      key={`${doc.id}:${accountId ?? ""}:${groupId ?? ""}`}
      activeDocumentId={doc.id}
      accountId={accountId}
      groupId={groupId}
      initialPage={initialPage}
      initialPackId={packId}
      initialCardIndex={initialCardIndex}
      preloadedDocument={doc}
    />
  );
}

export default function WorkspacePage() {
  return (
    <Suspense fallback={<WorkspaceLoadingFallback />}>
      <WorkspaceLegacyContent />
    </Suspense>
  );
}
