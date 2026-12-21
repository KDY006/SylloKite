import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SylloKite — AI Study Assistant & Shareable Study Packs",
  description:
    "Turn lecture PDFs and slides into page-cited Q&A, quizzes, flashcards, and shareable study packs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
