"use client";

import Link from "next/link";
import { PreferenceControls, usePreferences } from "@/components/Preferences";

export default function NotFound() {
  const { t } = usePreferences();

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <PreferenceControls />
      <h1 className="font-display text-3xl tracking-wide text-ink">{t.pageNotFound}</h1>
      <Link href="/" className="font-semibold text-accent hover:underline">
        {t.backHome}
      </Link>
    </main>
  );
}
