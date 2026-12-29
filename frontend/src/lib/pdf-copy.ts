import type { Locale } from "@/lib/preferences";

export interface PdfViewerCopy {
  toggleSidebar: string;
  closeSidebar: string;
  sidebarTitle: string;
  tocTab: string;
  minimapTab: string;
  fitWidth: string;
  fitWidthActive: string;
  enterFullscreen: string;
  exitFullscreen: string;
  nativeTocBadge: string;
  aiTocBadge: string;
  tocLoading: string;
  noNativeTocTitle: string;
  noNativeTocHint: string;
  noTocReadOnly: string;
  generateAiToc: string;
  generatingAiToc: string;
  regenerateAiToc: string;
  aiTocError: string;
  aiTocEmpty: string;
  minimapEmpty: string;
  pageShort: (page: number) => string;
  pageLabel: (page: number) => string;
  selectToAskLabel: string;
  explain: string;
  summarize: string;
  flashcard: string;
}

export const pdfCopy: Record<Locale, PdfViewerCopy> = {
  en: {
    toggleSidebar: "Toggle outline & thumbnails",
    closeSidebar: "Close sidebar",
    sidebarTitle: "Navigator",
    tocTab: "Outline",
    minimapTab: "Pages",
    fitWidth: "Fit width",
    fitWidthActive: "Fitting width",
    enterFullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    nativeTocBadge: "PDF outline",
    aiTocBadge: "AI outline",
    tocLoading: "Reading PDF outline...",
    noNativeTocTitle: "No embedded outline",
    noNativeTocHint: "Generate a clickable section outline with AI to jump straight to any topic.",
    noTocReadOnly: "This PDF has no embedded outline.",
    generateAiToc: "Generate AI TOC",
    generatingAiToc: "Generating outline...",
    regenerateAiToc: "Regenerate",
    aiTocError: "Could not generate an AI outline. Please try again.",
    aiTocEmpty: "No distinct sections were found in this PDF.",
    minimapEmpty: "Loading page thumbnails...",
    pageShort: (page) => `p. ${page}`,
    pageLabel: (page) => `Page ${page}`,
    selectToAskLabel: "Ask AI about selected text",
    explain: "Explain",
    summarize: "Summarize",
    flashcard: "Make flashcard",
  },
  vi: {
    toggleSidebar: "Ẩn/hiện mục lục & trang thu nhỏ",
    closeSidebar: "Đóng thanh điều hướng",
    sidebarTitle: "Điều hướng",
    tocTab: "Mục lục",
    minimapTab: "Trang",
    fitWidth: "Vừa chiều rộng",
    fitWidthActive: "Đang vừa chiều rộng",
    enterFullscreen: "Toàn màn hình",
    exitFullscreen: "Thoát toàn màn hình",
    nativeTocBadge: "Mục lục gốc",
    aiTocBadge: "Mục lục AI",
    tocLoading: "Đang đọc mục lục PDF...",
    noNativeTocTitle: "PDF chưa có mục lục gốc",
    noNativeTocHint: "Tạo mục lục theo chương bằng AI để nhảy trang nhanh hơn.",
    noTocReadOnly: "Tài liệu PDF này không có mục lục nhúng sẵn.",
    generateAiToc: "Tạo mục lục bằng AI",
    generatingAiToc: "Đang tạo mục lục...",
    regenerateAiToc: "Tạo lại",
    aiTocError: "Không thể tạo mục lục AI. Vui lòng thử lại.",
    aiTocEmpty: "Không tìm thấy chương mục rõ ràng trong tài liệu này.",
    minimapEmpty: "Đang tải trang thu nhỏ...",
    pageShort: (page) => `tr. ${page}`,
    pageLabel: (page) => `Trang ${page}`,
    selectToAskLabel: "Hỏi AI về đoạn văn đã chọn",
    explain: "Giải thích",
    summarize: "Tóm tắt",
    flashcard: "Tạo thẻ nhớ",
  },
};
