"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  FileUp,
  Settings,
} from "lucide-react";
import { PreferenceControls, usePreferences } from "@/components/Preferences";
import { AccountNav, useAccountId } from "@/components/AccountNav";
import { ByokModal } from "@/components/ByokModal";
import {
  checkHealth,
  getApiError,
  getErrorText,
  getSampleIds,
  uploadPdf,
  type ErrorMessage,
} from "@/lib/api";

export default function HomePage() {
  const { t } = usePreferences();
  const router = useRouter();
  const accountId = useAccountId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [stepIdx, setStepIdx] = useState<number>(-1);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [previewTab, setPreviewTab] = useState<"qa" | "socratic" | "pack">("qa");
  const [highlightedPage, setHighlightedPage] = useState<1 | 2>(1);
  const previewPage = t.previewPages[highlightedPage - 1];

  useEffect(() => {
    checkHealth().then(setApiOnline);
  }, []);

  const handleFile = async (file: File) => {
    if (!accountId) {
      router.push("/login");
      return;
    }
    setError("");
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("pdfOnly");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("fileTooLarge");
      return;
    }

    setUploading(true);
    setStepIdx(0);
    const t1 = window.setTimeout(() => setStepIdx(1), 350);
    const t2 = window.setTimeout(() => setStepIdx(2), 750);

    try {
      const result = await uploadPdf(file);
      setStepIdx(3);
      router.push(`/workspace/${result.document_id}`);
    } catch (err) {
      setError(getApiError(err, "uploadFailed"));
      setStepIdx(-1);
    } finally {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setUploading(false);
    }
  };

  const handleTrySample = async () => {
    setError("");
    try {
      const { document_id } = await getSampleIds();
      router.push(`/workspace/${document_id}`);
    } catch {
      setError("sampleFailed");
    }
  };

  const handleTrySamplePack = async () => {
    setError("");
    try {
      const { pack_id } = await getSampleIds();
      router.push(`/pack/${pack_id}`);
    } catch {
      setError("sampleFailed");
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-ink">
              <BookOpenCheck aria-hidden="true" className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-ink">SylloKite</span>
            <span
              className={`hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium sm:inline-flex ${
                apiOnline === true
                  ? "bg-success-soft text-success"
                  : apiOnline === false
                    ? "bg-danger-soft text-danger"
                    : "bg-inset text-subtle"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  apiOnline === true
                    ? "bg-current"
                    : apiOnline === false
                      ? "bg-current"
                      : "bg-subtle"
                }`}
              />
              {apiOnline === true ? t.apiReady : apiOnline === false ? t.apiOffline : t.apiChecking}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <AccountNav />
            <PreferenceControls />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-muted transition hover:border-line-strong hover:bg-inset hover:text-ink"
            >
              <Settings aria-hidden="true" className="h-3.5 w-3.5" />
              {t.settings}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-8 lg:pt-14">
        <section className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: Thesis & Primary Action */}
          <div className="lg:col-span-6">
            <h1 className="font-display text-3xl font-bold leading-[1.14] tracking-tight text-ink sm:text-4xl lg:text-[2.65rem]">
              {t.heroLead} <span className="text-accent">{t.heroAccent}</span>
            </h1>

            <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-muted">
              {t.heroDescription}
            </p>

            {/* Primary Upload Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              className={`mt-7 rounded-2xl border p-6 transition ${
                dragActive
                  ? "border-accent bg-accent-soft/60"
                  : "border-line bg-surface shadow-xs"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
              />

              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <FileUp aria-hidden="true" className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-ink">{t.dropPdf}</h2>
                  <p className="mt-0.5 text-xs text-subtle">{t.uploadLimits}</p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() =>
                    accountId ? fileInputRef.current?.click() : router.push("/login")
                  }
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink transition hover:bg-primary-hover disabled:opacity-50"
                >
                  {uploading ? t.uploading : t.upload}
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleTrySample}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2 text-sm font-semibold text-ink transition hover:bg-inset"
                >
                  {t.trySample}
                </button>

                <button
                  type="button"
                  onClick={handleTrySamplePack}
                  className="inline-flex min-h-10 items-center px-2.5 py-2 text-xs font-semibold text-accent hover:underline"
                >
                  {t.previewPack}
                </button>
              </div>

              {stepIdx >= 0 && (
                <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {t.uploadSteps.map((label, idx) => (
                    <div
                      key={label}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium ${
                        idx <= stepIdx
                          ? "border-accent-line bg-accent-soft text-accent"
                          : "border-line bg-canvas text-subtle"
                      }`}
                    >
                      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </div>
                  ))}
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                >
                  {getErrorText(error, t)}
                </div>
              )}
            </div>
          </div>

          {/* Right: Interactive Sample Mechanism Specimen */}
          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-inset/70 px-4 py-2.5">
                <span className="text-xs font-semibold text-ink">{t.previewDocTitle}</span>
                <span className="text-xs font-medium text-muted">
                  {t.previewLabel}
                </span>
              </div>

              <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                {/* Miniature Source Page */}
                <div className="bg-pdf p-4 text-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2 font-mono text-xs text-slate-500">
                    <span>{t.pageNumber(highlightedPage)}</span>
                    <span>CS229 · PDF</span>
                  </div>
                  <p className="mt-3 text-xs font-semibold text-slate-800">
                    {previewPage.title}
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-slate-700">
                    {previewPage.lead}{" "}
                    <mark className="rounded-xs bg-amber-200/80 px-1 py-0.5 font-medium text-slate-950 ring-1 ring-amber-500">
                      {previewPage.quote}
                    </mark>{" "}
                    {previewPage.tail}
                  </p>
                </div>

                {/* Interactive Mode Switcher & Citation Jump */}
                <div className="flex flex-col justify-between gap-3 bg-canvas/55 p-4">
                  <div className="inline-flex rounded-xl bg-inset p-0.5 text-xs">
                    {(
                      [
                        ["qa", t.previewTabQa],
                        ["socratic", t.previewTabSocratic],
                        ["pack", t.previewTabPack],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={previewTab === key}
                        onClick={() => setPreviewTab(key)}
                        className={`flex-1 rounded-lg px-2 py-1.5 font-semibold transition ${
                          previewTab === key
                            ? "bg-surface text-ink shadow-2xs"
                            : "text-muted hover:text-ink"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex-1 pt-1 text-xs">
                    {previewTab === "pack" ? (
                      <div className="space-y-1.5">
                        <p className="font-semibold text-ink">{t.flashcards}</p>
                        <p className="leading-relaxed text-muted">{previewPage.flashcard}</p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <p className="font-semibold text-ink">{previewPage.question}</p>
                        <p className="leading-relaxed text-muted">
                          {previewTab === "qa" ? previewPage.answer : previewPage.hint}
                        </p>
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setHighlightedPage(1)}
                        aria-pressed={highlightedPage === 1}
                        className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ring-1 transition ${
                          highlightedPage === 1
                            ? "bg-warning-hover text-warning ring-warning-line"
                            : "bg-surface text-muted ring-line hover:text-ink"
                        }`}
                      >
                        {t.pageCitation(1)}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHighlightedPage(2)}
                        aria-pressed={highlightedPage === 2}
                        className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold ring-1 transition ${
                          highlightedPage === 2
                            ? "bg-warning-hover text-warning ring-warning-line"
                            : "bg-surface text-muted ring-line hover:text-ink"
                        }`}
                      >
                        {t.pageCitation(2)}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Grounded 3-Step Workflow Strip */}
        <section className="mt-16 border-t border-line pt-10">
          <h2 className="font-display text-xl font-bold text-ink">{t.workflowTitle}</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-3">
            {t.workflowItems.map((item) => (
              <div key={item.title} className="border-t-2 border-line pt-4">
                <h3 className="text-sm font-semibold text-ink">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-subtle sm:px-8">
          <span>{t.footerNote}</span>
          <button
            type="button"
            onClick={handleTrySample}
            className="font-semibold text-accent hover:underline"
          >
            {t.trySample}
          </button>
        </div>
      </footer>

      <ByokModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
