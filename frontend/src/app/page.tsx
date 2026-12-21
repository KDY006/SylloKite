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
import { ByokModal } from "@/components/ByokModal";
import { checkHealth, getSampleIds, uploadPdf } from "@/lib/api";

const UPLOAD_STEPS = [
  "Uploading PDF",
  "Parsing pages",
  "Detecting visual slides",
  "Indexing & Ready",
];

export default function HomePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stepIdx, setStepIdx] = useState<number>(-1);
  const [error, setError] = useState("");

  useEffect(() => {
    checkHealth().then(setApiOnline);
  }, []);

  const handleFile = async (file: File) => {
    setError("");
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setError("Only PDF files (.pdf) are supported.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("File exceeds the 25 MB limit.");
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
      setError(err instanceof Error ? err.message : "Upload failed.");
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
      setError("Backend server is unreachable. Start FastAPI on port 8000 first.");
    }
  };

  const handleTrySamplePack = async () => {
    setError("");
    try {
      const { pack_id } = await getSampleIds();
      router.push(`/pack/${pack_id}`);
    } catch {
      setError("Backend server is unreachable. Start FastAPI on port 8000 first.");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-indigo-50/60 via-white to-slate-50">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <BookOpenCheck className="h-5 w-5" />
          </div>
          <div>
            <span className="text-lg font-bold tracking-tight text-slate-900">SylloKite</span>
            <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
              v1.0
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              apiOnline === true
                ? "bg-emerald-50 text-emerald-700"
                : apiOnline === false
                  ? "bg-rose-50 text-rose-700"
                  : "bg-slate-100 text-slate-500"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                apiOnline === true
                  ? "bg-emerald-500"
                  : apiOnline === false
                    ? "bg-rose-500"
                    : "bg-slate-400"
              }`}
            />
            {apiOnline === true ? "API Ready" : apiOnline === false ? "API Offline" : "Checking API"}
          </span>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50"
          >
            <Settings className="h-3.5 w-3.5" />
            BYOK Settings
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 pb-20 pt-8 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-white px-3.5 py-1 text-xs font-medium text-indigo-700 shadow-2xs">
          <Sparkles className="h-3.5 w-3.5" />
          Cosmo Hacks 2026 · College/University Division · Zero Login Required
        </div>

        <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Turn PDFs &amp; Slides into{" "}
          <span className="text-indigo-600">Cited Q&amp;A, Quizzes &amp; Shareable Packs</span>
        </h1>

        <p className="mx-auto mt-4 max-w-2xl text-base text-slate-600">
          Upload a lecture deck or textbook (up to 25 MB / 150 pages). Click any{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">
            [p. X]
          </code>{" "}
          badge to jump straight to the highlighted source passage, toggle Socratic hints, and share
          study packs with classmates in one click.
        </p>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className="mx-auto mt-10 max-w-2xl rounded-3xl border-2 border-dashed border-indigo-200 bg-white p-8 shadow-sm transition hover:border-indigo-400"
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

          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <FileUp className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            Drop your lecture PDF or click to browse
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            PDF only · Max 25 MB · Up to 150 pages · Instant SHA-256 deduplication (0 AI calls on upload)
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {uploading ? "Processing PDF..." : "Upload Lecture PDF"}
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={handleTrySample}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Try Sample Deck
            </button>

            <button
              type="button"
              onClick={handleTrySamplePack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-900 hover:bg-amber-100"
            >
              Preview Shared Pack
            </button>
          </div>

          {stepIdx >= 0 && (
            <div className="mt-6 grid grid-cols-2 gap-2 text-left sm:grid-cols-4">
              {UPLOAD_STEPS.map((label, idx) => (
                <div
                  key={label}
                  className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium ${
                    idx <= stepIdx
                      ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                      : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </div>
              ))}
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}
        </div>
      </main>

      <ByokModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
