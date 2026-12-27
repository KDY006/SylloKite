import type { Metadata } from "next";
import { Be_Vietnam_Pro, JetBrains_Mono, Patrick_Hand } from "next/font/google";
import { PreferencesProvider } from "@/components/Preferences";
import { AccountProvider } from "@/components/AccountNav";
import { StudyToolsProvider } from "@/components/StudyToolsProvider";
import { messages } from "@/lib/messages";
import { getAccountId, getServerPreferences } from "@/lib/supabase/server";
import "./globals.css";

const sansFont = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans-family",
  display: "swap",
});

const displayFont = Patrick_Hand({
  subsets: ["latin", "vietnamese"],
  weight: "400",
  variable: "--font-display-family",
  display: "swap",
});

const monoFont = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600"],
  variable: "--font-mono-family",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getServerPreferences();
  return {
    title: messages[locale].metaTitle,
    description: messages[locale].metaDescription,
    icons: {
      icon: [
        { url: "/favicon.ico" },
        { url: "/logo.svg", type: "image/svg+xml" },
      ],
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const accountId = await getAccountId();
  const { locale, theme } = await getServerPreferences();

  return (
    <html
      lang={locale}
      data-theme={theme}
      className={`${sansFont.variable} ${displayFont.variable} ${monoFont.variable}`}
    >
      <body className="min-h-screen font-sans">
        <PreferencesProvider initialLocale={locale} initialTheme={theme} accountId={accountId}>
          <AccountProvider accountId={accountId ?? null}>
            <StudyToolsProvider>{children}</StudyToolsProvider>
          </AccountProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
