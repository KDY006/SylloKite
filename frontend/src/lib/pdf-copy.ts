import type { Locale } from "@/lib/preferences";

export interface PdfViewerCopy {
  fitWidth: string;
  fitWidthActive: string;
  enterFullscreen: string;
  exitFullscreen: string;
  pageShort: (page: number) => string;
  pageLabel: (page: number) => string;
  notesToolbarButton: (count: number) => string;
  closeNotesDrawer: string;
  selectToAskLabel: string;
  askAi: string;
  explain: string;
  summarize: string;
  flashcard: string;
  addNote: string;
  quickAskTitle: string;
  quickAskPlaceholder: string;
  quickAskSend: string;
  quickAskLoading: string;
  quickAskError: string;
  quickAskCopy: string;
  quickAskCopied: string;
  quickAskViewFullChat: string;
  quickAskClose: string;
  quickAskCustomPrompt: (page: number, text: string, question: string) => string;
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
    fitWidth: "Fit width",
    fitWidthActive: "Fitting width",
    enterFullscreen: "Fullscreen",
    exitFullscreen: "Exit fullscreen",
    pageShort: (page) => `p. ${page}`,
    pageLabel: (page) => `Page ${page}`,
    notesToolbarButton: (count) => (count > 0 ? `Notes (${count})` : "Notes"),
    closeNotesDrawer: "Close notes panel",
    selectToAskLabel: "Ask AI or add note for selected text",
    askAi: "Ask AI",
    explain: "Explain",
    summarize: "Summarize",
    flashcard: "Make flashcard",
    addNote: "Add note",
    quickAskTitle: "Ask AI",
    quickAskPlaceholder: "Ask anything about this passage…",
    quickAskSend: "Send",
    quickAskLoading: "Thinking through this passage…",
    quickAskError: "Could not get an answer. Try again.",
    quickAskCopy: "Copy",
    quickAskCopied: "Copied",
    quickAskViewFullChat: "View full conversation",
    quickAskClose: "Close Ask AI",
    quickAskCustomPrompt: (page, text, question) =>
      `Regarding this passage on page ${page}:\n\n"${text}"\n\nQuestion: ${question}`,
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
    fitWidth: "Vừa chiều rộng",
    fitWidthActive: "Đang vừa chiều rộng",
    enterFullscreen: "Toàn màn hình",
    exitFullscreen: "Thoát toàn màn hình",
    pageShort: (page) => `tr. ${page}`,
    pageLabel: (page) => `Trang ${page}`,
    notesToolbarButton: (count) => (count > 0 ? `Ghi chú (${count})` : "Ghi chú"),
    closeNotesDrawer: "Đóng bảng ghi chú",
    selectToAskLabel: "Hỏi AI hoặc ghi chú đoạn văn đã chọn",
    askAi: "Hỏi AI",
    explain: "Giải thích",
    summarize: "Tóm tắt",
    flashcard: "Tạo thẻ nhớ",
    addNote: "Ghi chú",
    quickAskTitle: "Hỏi AI",
    quickAskPlaceholder: "Hỏi bất kỳ điều gì về đoạn này…",
    quickAskSend: "Gửi",
    quickAskLoading: "Đang phân tích đoạn vừa chọn…",
    quickAskError: "Không thể lấy câu trả lời. Vui lòng thử lại.",
    quickAskCopy: "Sao chép",
    quickAskCopied: "Đã chép",
    quickAskViewFullChat: "Xem toàn bộ hội thoại",
    quickAskClose: "Đóng hộp Hỏi AI",
    quickAskCustomPrompt: (page, text, question) =>
      `Về đoạn sau ở trang ${page}:\n\n"${text}"\n\nCâu hỏi: ${question}`,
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
