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
  addNote: string;
  newNoteTitle: string;
  notePlaceholder: string;
  noteColorLabel: string;
  colorYellow: string;
  colorMint: string;
  colorBlue: string;
  colorPink: string;
  cancelNote: string;
  saveNote: string;
  savingNote: string;
  saveNoteError: string;
  deleteNoteError: string;
  noteCount: (count: number) => string;
  personalBadge: string;
  groupBadge: string;
  deleteNote: string;
  closeNotesPopover: string;
  pinnedBadge: string;
  pinHint: string;
  justNow: string;
  minutesAgo: (count: number) => string;
  hoursAgo: (count: number) => string;
  daysAgo: (count: number) => string;
  anonymousAuthor: string;
  highlightRegionLabel: (count: number, page: number) => string;
  ctrlEnterHint: string;
  jumpToHighlight: (page: number) => string;
  clearHighlight: string;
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
    selectToAskLabel: "Ask AI or add note for selected text",
    explain: "Explain",
    summarize: "Summarize",
    flashcard: "Make flashcard",
    addNote: "Add note",
    newNoteTitle: "Highlight note",
    notePlaceholder: "Write a study note about this passage...",
    noteColorLabel: "Highlight color",
    colorYellow: "Yellow",
    colorMint: "Mint",
    colorBlue: "Blue",
    colorPink: "Pink",
    cancelNote: "Cancel",
    saveNote: "Save note",
    savingNote: "Saving...",
    saveNoteError: "Could not save note. Please try again.",
    deleteNoteError: "Could not delete note. Please try again.",
    noteCount: (count) => (count === 1 ? "1 note" : `${count} notes`),
    personalBadge: "Personal",
    groupBadge: "Group",
    deleteNote: "Delete note",
    closeNotesPopover: "Close notes",
    pinnedBadge: "Pinned",
    pinHint: "Click highlight to pin",
    justNow: "Just now",
    minutesAgo: (count) => `${count}m ago`,
    hoursAgo: (count) => `${count}h ago`,
    daysAgo: (count) => `${count}d ago`,
    anonymousAuthor: "Study member",
    highlightRegionLabel: (count, page) =>
      count === 1 ? `1 highlight note on page ${page}` : `${count} highlight notes on page ${page}`,
    ctrlEnterHint: "Ctrl+Enter to save",
    jumpToHighlight: (page) => `Jump to highlighted passage on page ${page}`,
    clearHighlight: "Clear highlight",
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
    selectToAskLabel: "Hỏi AI hoặc ghi chú đoạn văn đã chọn",
    explain: "Giải thích",
    summarize: "Tóm tắt",
    flashcard: "Tạo thẻ nhớ",
    addNote: "Ghi chú",
    newNoteTitle: "Ghi chú đoạn chọn",
    notePlaceholder: "Viết ghi chú học tập cho đoạn này...",
    noteColorLabel: "Màu tô sáng",
    colorYellow: "Vàng",
    colorMint: "Xanh bạc hà",
    colorBlue: "Xanh dương",
    colorPink: "Hồng",
    cancelNote: "Hủy",
    saveNote: "Lưu ghi chú",
    savingNote: "Đang lưu...",
    saveNoteError: "Không thể lưu ghi chú. Vui lòng thử lại.",
    deleteNoteError: "Không thể xóa ghi chú. Vui lòng thử lại.",
    noteCount: (count) => `${count} ghi chú`,
    personalBadge: "Cá nhân",
    groupBadge: "Nhóm",
    deleteNote: "Xóa ghi chú",
    closeNotesPopover: "Đóng ghi chú",
    pinnedBadge: "Đã ghim",
    pinHint: "Bấm vùng tô sáng để ghim",
    justNow: "Vừa xong",
    minutesAgo: (count) => `${count}p trước`,
    hoursAgo: (count) => `${count}g trước`,
    daysAgo: (count) => `${count} ngày trước`,
    anonymousAuthor: "Thành viên",
    highlightRegionLabel: (count, page) => `${count} ghi chú tô sáng ở trang ${page}`,
    ctrlEnterHint: "Ctrl+Enter để lưu",
    jumpToHighlight: (page) => `Cuộn về đoạn được tô sáng ở trang ${page}`,
    clearHighlight: "Đóng và bỏ tô sáng",
  },
};
