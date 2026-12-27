"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, FileUp } from "lucide-react";
import { useAccountId } from "@/components/AccountNav";
import { AppShell } from "@/components/AppShell";
import { HandArrow, HandUnderline, PaperclipIcon, WashiTape } from "@/components/JournalDecor";
import { usePreferences } from "@/components/Preferences";
import { accountCopy } from "@/lib/account-copy";
import { getApiError, getErrorText, uploadPdf, type ErrorMessage } from "@/lib/api";

const workflowTabClasses = [
  "bg-hl-yellow text-hl-yellow-ink border-hl-yellow-line",
  "bg-hl-sky text-hl-sky-ink border-hl-sky-line",
  "bg-hl-mint text-hl-mint-ink border-hl-mint-line",
] as const;

export default function HomePage() {
  const { locale, t } = usePreferences();
  const copy = accountCopy[locale];
  const router = useRouter();
  const accountId = useAccountId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [stepIdx, setStepIdx] = useState<number>(-1);
  const [error, setError] = useState<ErrorMessage | "">("");
  const [previewTab, setPreviewTab] = useState<"qa" | "socratic" | "pack">("qa");
  const [highlightedPage, setHighlightedPage] = useState<1 | 2>(1);
  const activeSlide = t.previewPages[highlightedPage - 1];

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

  return (
    <AppShell>
      <main className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-8 lg:pt-14">
        <section className="grid items-start gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: Thesis & Paper-Cut Action Zone */}
          <div className="lg:col-span-6">
            <h1 className="font-display text-4xl leading-[1.08] tracking-normal text-ink sm:text-5xl lg:text-[3.2rem]">
              {t.heroLead}{" "}
              <span className="relative inline-block text-accent">
                <span className="relative z-10">{t.heroAccent}</span>
                <HandUnderline className="pointer-events-none absolute -bottom-1.5 left-0 h-2.5 w-full text-hl-yellow-line" />
              </span>
            </h1>

            <p className="mt-5 max-w-[54ch] text-base leading-relaxed text-muted">
              {t.heroDescription}
            </p>

            {/* Primary Upload / Sign-In Card */}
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
              className={`paper-card relative mt-8 p-6 transition ${
                dragActive ? "border-accent bg-hl-sky/35" : ""
              }`}
            >
              <WashiTape variant="mint" className="-top-2.5 left-8 -rotate-2" />
              <PaperclipIcon className="pointer-events-none absolute right-4 top-3.5 h-5 w-5 rotate-12 text-subtle/75" />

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

              <div className="flex items-start gap-3.5 pr-6">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-hl-sky-line bg-hl-sky text-hl-sky-ink">
                  <FileUp aria-hidden="true" className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold text-ink">
                    {accountId ? t.dropPdf : copy.loginRequired}
                  </h2>
                  <p className="mt-0.5 text-xs text-subtle">{t.uploadLimits}</p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                {accountId ? (
                  <>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover disabled:opacity-50"
                    >
                      {uploading ? t.uploading : t.upload}
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </button>

                    <Link
                      href="/dashboard"
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-hl-yellow-line bg-hl-yellow px-4 py-2 text-sm font-semibold text-hl-yellow-ink transition hover:brightness-95"
                    >
                      {copy.library}
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      href="/login"
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-[1px_3px_8px_rgba(43,43,43,0.14)] transition hover:bg-primary-hover"
                    >
                      {copy.login}
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </Link>

                    <Link
                      href="/signup"
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-hl-yellow-line bg-hl-yellow px-4 py-2 text-sm font-semibold text-hl-yellow-ink transition hover:brightness-95"
                    >
                      {copy.signup}
                    </Link>
                  </>
                )}
              </div>

              {stepIdx >= 0 && (
                <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {t.uploadSteps.map((label, idx) => (
                    <div
                      key={label}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-medium ${
                        idx <= stepIdx
                          ? "border-hl-mint-line bg-hl-mint text-hl-mint-ink"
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

          {/* Right: Visual Feature Preview Specimen (non-functional showcase for visitors) */}
          <div className="lg:col-span-6 lg:pt-2">
            <div className="paper-card relative overflow-visible">
              <WashiTape variant="sky" className="-top-2.5 right-10 rotate-2" />

              <div className="overflow-hidden rounded-[15px]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper-alt px-4 py-2.5">
                  <span className="font-display text-base tracking-wide text-ink">
                    {t.previewDocTitle}
                  </span>
                  <span className="rounded-full border border-hl-pink-line bg-hl-pink px-2.5 py-0.5 text-xs font-medium text-hl-pink-ink">
                    {t.previewLabel}
                  </span>
                </div>

                <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  {/* 80% Clean White Paper Mini-PDF */}
                  <div className="bg-pdf p-4 text-[#2b2b2b]">
                    <div className="flex items-center justify-between border-b border-[#e5dec9] pb-2 font-mono text-xs text-[#595248]">
                      <span>{t.pageNumber(highlightedPage)}</span>
                      <span>CS229 · PDF</span>
                    </div>
                    <p className="mt-3 text-xs font-semibold text-[#2b2b2b]">
                      {highlightedPage}. {activeSlide.title}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-[#4b463e]">
                      {activeSlide.lead}{" "}
                      <mark className="hl-mark font-medium">{activeSlide.quote}</mark>{" "}
                      {activeSlide.tail}
                    </p>
                  </div>

                  {/* Clean Study Notes Side */}
                  <div className="flex flex-col justify-between gap-3 bg-paper-alt/70 p-4">
                    <div className="inline-flex rounded-xl border border-line bg-surface p-0.5 text-xs">
                      {(
                        [
                          ["qa", t.chat, "bg-hl-sky text-hl-sky-ink"],
                          ["socratic", t.guided, "bg-hl-yellow text-hl-yellow-ink"],
                          ["pack", t.study, "bg-hl-mint text-hl-mint-ink"],
                        ] as const
                      ).map(([key, label, activeTone]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setPreviewTab(key)}
                          className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 font-semibold transition ${
                            previewTab === key
                              ? `${activeTone} shadow-2xs`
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
                          <p className="font-display text-base text-ink">{t.flashcards}</p>
                          <p className="leading-relaxed text-muted">{activeSlide.flashcard}</p>
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          <p className="font-semibold text-ink">{activeSlide.question}</p>
                          <p className="leading-relaxed text-muted">
                            {previewTab === "qa" ? activeSlide.answer : activeSlide.hint}
                          </p>
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        <HandArrow className="h-4 w-6 text-subtle" />
                        <button
                          type="button"
                          onClick={() => setHighlightedPage(1)}
                          className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold transition ${
                            highlightedPage === 1
                              ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                              : "border-line bg-surface text-muted hover:text-ink"
                          }`}
                        >
                          {t.pageCitation(1)}
                        </button>
                        <button
                          type="button"
                          onClick={() => setHighlightedPage(2)}
                          className={`rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold transition ${
                            highlightedPage === 2
                              ? "border-hl-yellow-line bg-hl-yellow text-hl-yellow-ink"
                              : "border-line bg-surface text-muted hover:text-ink"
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
          </div>
        </section>

        {/* Grounded 3-Step Notebook Strip */}
        <section className="mt-16 border-t border-dashed border-line-strong/70 pt-10">
          <h2 className="font-display text-2xl tracking-wide text-ink sm:text-3xl">
            {t.workflowTitle}
          </h2>
          <div className="mt-6 grid gap-8 md:grid-cols-3">
            {t.workflowItems.map((item, idx) => (
              <div key={item.title} className="space-y-2">
                <span
                  className={`inline-block rounded-lg border px-3 py-1.5 font-display text-lg leading-none ${
                    workflowTabClasses[idx % workflowTabClasses.length]
                  }`}
                >
                  {item.title}
                </span>
                <p className="text-sm leading-relaxed text-muted">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-paper-alt/70">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-subtle sm:px-8">
          <span>{t.footerNote}</span>
        </div>
      </footer>
    </AppShell>
  );
}
