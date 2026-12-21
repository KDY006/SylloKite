import type { Metadata } from "next";
import { cookies } from "next/headers";
import { PreferencesProvider } from "@/components/Preferences";
import { messages } from "@/lib/messages";
import { LOCALE_COOKIE, resolveLocale, resolveTheme, THEME_COOKIE } from "@/lib/preferences";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { title: messages[locale].metaTitle, description: messages[locale].metaDescription };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const preferences = await cookies();
  const locale = resolveLocale(preferences.get(LOCALE_COOKIE)?.value);
  const theme = resolveTheme(preferences.get(THEME_COOKIE)?.value);

  return (
    <html lang={locale} data-theme={theme}>
      <body className="min-h-screen">
        <PreferencesProvider initialLocale={locale} initialTheme={theme}>
          {children}
        </PreferencesProvider>
      </body>
    </html>
  );
}
