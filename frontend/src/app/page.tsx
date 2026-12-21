"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  FileUp,
  Settings,
  Sparkles,
} from "lucide-react";
import { PreferenceControls, usePreferences } from "@/components/Preferences";
import { ByokModal } from "@/components/ByokModal";
import { checkHealth, getApiError, getErrorText, getSampleIds, uploadPdf, type ErrorMessage } from "@/lib/api";

export default function HomePage() {
  const { t } = usePreferences();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stepIdx, setStepIdx] = useState<number>(-1);
  const [error, setError] = useState<ErrorMessage | "">("");

  useEffect(() => {
    checkHealth().then(setApiOnline);
  }, []);

  const handleFile = async (file: File) => {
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
    <div className="min-h-screen bg-gradient-to-b from-accent-soft/60 via-surface to-canvas">
      <header className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <BookOpenCheck className="h-5 w-5" />
          </div>
          <div>
            <span className="text-lg font-bold tracking-tight text-ink">SylloKite</span>
            <span className="ml-2 rounded-full bg-accent-hover px-2 py-0.5 text-[11px] font-semibold text-accent">
              v1.0
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              apiOnline === true
                ? "bg-success-soft text-success"
                : apiOnline === false
                  ? "bg-danger-soft text-danger"
                  : "bg-inset text-subtle"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                apiOnline === true
                  ? "bg-emerald-500"
                  : apiOnline === false
                    ? "bg-rose-500"
                    : "bg-subtle"
              }`}
            />
            {apiOnline === true ? t.apiReady : apiOnline === false ? t.apiOffline : t.apiChecking}
          </span>

          <PreferenceControls />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-medium text-muted shadow-2xs hover:bg-canvas"
          >
            <Settings className="h-3.5 w-3.5" />
            {t.settings}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 pb-20 pt-8 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-accent-line bg-surface px-3.5 py-1 text-xs font-medium text-accent shadow-2xs">
          <Sparkles className="h-3.5 w-3.5" />
          {t.event}
        </div>

        <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">
          {t.heroLead}{" "}
          <span className="text-accent">{t.heroAccent}</span>
        </h1>

        <p className="mx-auto mt-4 max-w-2xl text-base text-muted">
          {t.heroDescription}
        </p>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className="mx-auto mt-10 max-w-2xl rounded-3xl border-2 border-dashed border-accent-line bg-surface p-8 shadow-sm transition hover:border-accent"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />

          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <FileUp className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-ink">
            {t.dropPdf}
          </h2>
          <p className="mt-1 text-xs text-subtle">
            {t.uploadLimits}
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {uploading ? t.uploading : t.upload}
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleTrySample}
              className="inline-flex items-center gap-2 rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-sm font-semibold text-muted hover:bg-canvas"
            >
              {t.trySample}
            </button>

            <button
              type="button"
              onClick={handleTrySamplePack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-warning-line bg-warning-soft px-4 py-2.5 text-sm font-semibold text-warning hover:bg-warning-hover"
            >
              {t.previewPack}
            </button>
          </div>

          {stepIdx >= 0 && (
            <div className="mt-6 grid grid-cols-2 gap-2 text-left sm:grid-cols-4">
              {t.uploadSteps.map((label, idx) => (
                <div
                  key={label}
                  className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium ${
                    idx <= stepIdx
                      ? "border-accent-line bg-accent-soft text-accent"
                      : "border-line bg-canvas text-subtle"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-danger-line bg-danger-soft px-4 py-2.5 text-xs font-medium text-danger">
              {getErrorText(error, t)}
            </div>
          )}
        </div>
      </main>

      <ByokModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
