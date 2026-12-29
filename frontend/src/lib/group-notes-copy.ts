import type { SlideNoteColor } from "./types";

export const groupNotesCopy = {
  en: {
    // Quick Share from SubjectLibrary
    shareToGroup: "Share to group",
    shareDialogTitle: "Share to study group",
    shareDialogHint: (docTitle: string) =>
      `Share a read-only link to “${docTitle}” with a study group. The PDF stays in your library and is never duplicated.`,
    loadingGroups: "Loading your study groups…",
    migrationTitle: "Study groups need a quick database migration",
    migrationBody:
      "Run supabase/migrations/005_study_groups.sql in your Supabase Cloud SQL Editor to enable Study Groups and shared slide notes.",
    noGroupsTitle: "No study groups yet",
    noGroupsBody:
      "Create a study group or join one with an invite code to share slides and study notes together.",
    goToGroupsCta: "Create or join a group",
    membersRatio: (count: number, max: number) => `${count}/${max}`,
    roleOwner: "Owner",
    roleMember: "Member",
    shareAction: "Share",
    sharingAction: "Sharing…",
    shareLoadFailed: "Could not load your study groups. Please try again.",
    shareFailed: "Could not share this document to the group. Please try again.",
    sharedToastTitle: "Shared to study group",
    sharedToastBody: (docTitle: string, groupName: string) =>
      groupName ? `“${docTitle}” is now shared in ${groupName}.` : `“${docTitle}” has been shared to the group.`,

    // Workspace Group Context & Tab
    groupBadgePrefix: "Group:",
    openGroupTitle: "Open study group",
    sharedReadOnlyBadge: "Shared PDF",
    openNotesQuickBtn: "Group notes",
    groupNotesTab: "Group notes",
    sharedNoPackTitle: "No Study Pack from the owner yet",
    sharedNoPackBody:
      "You are viewing a group-shared PDF in read-only mode. Once the document owner generates a Study Pack, its summary, flashcards, and quiz will appear here.",

    // GroupSlideNotes panel
    viewingInGroup: (groupName: string) => `Group: ${groupName}`,
    scopeLabel: "Slide note scope",
    scopeThisPage: (page: number) => `This page [p. ${page}]`,
    scopeAllPages: "All pages",
    refresh: "Refresh",
    refreshing: "Refreshing…",
    pageTag: (page: number) => `[p. ${page}]`,
    jumpToPage: (page: number) => `Jump to page ${page}`,
    composerLabel: "Add a group note",
    composerPlaceholder: (page: number) => `Pin a sticky note for classmates on page ${page}…`,
    colorLabel: "Sticky color",
    colorNames: {
      yellow: "Sunflower yellow",
      mint: "Mint leaf",
      sky: "Sky blue",
    } as Record<SlideNoteColor, string>,
    submitNote: "Pin note",
    submittingNote: "Pinning…",
    loadingNotes: "Loading group notes…",
    emptyPageTitle: (page: number) => `No notes on page ${page} yet`,
    emptyPageHint: "Leave the first sticky note above so classmates can follow along on this slide.",
    emptyAllTitle: "No group notes on this document yet",
    emptyAllHint: "Pin a quick takeaway or question on any slide for your study group.",
    youBadge: "You",
    deleteNote: "Delete note",
    deletingNote: "Deleting…",
    loadNotesError: "Could not load group notes. Click Refresh to try again.",
    createNoteError: "Could not save your note. Please try again.",
    deleteNoteError: "Could not delete this note. Please try again.",
    notesCount: (n: number) => `${n} ${n === 1 ? "note" : "notes"}`,
  },
  vi: {
    // Quick Share from SubjectLibrary
    shareToGroup: "Chia sẻ vào nhóm",
    shareDialogTitle: "Chia sẻ vào nhóm học",
    shareDialogHint: (docTitle: string) =>
      `Chia sẻ quyền xem tài liệu “${docTitle}” với nhóm học. Tệp PDF vẫn nằm nguyên trong thư viện của bạn và không bị nhân bản.`,
    loadingGroups: "Đang tải danh sách nhóm học…",
    migrationTitle: "Cần chạy migration cơ sở dữ liệu cho Nhóm học",
    migrationBody:
      "Hãy chạy tệp supabase/migrations/005_study_groups.sql trên Supabase Cloud SQL Editor để bật tính năng Nhóm học và ghi chú theo trang slide.",
    noGroupsTitle: "Bạn chưa tham gia nhóm học nào",
    noGroupsBody:
      "Hãy tạo một nhóm học mới hoặc tham gia bằng mã mời để chia sẻ slide và ghi chú cùng nhau.",
    goToGroupsCta: "Tạo hoặc tham gia nhóm",
    membersRatio: (count: number, max: number) => `${count}/${max}`,
    roleOwner: "Trưởng nhóm",
    roleMember: "Thành viên",
    shareAction: "Chia sẻ",
    sharingAction: "Đang chia sẻ…",
    shareLoadFailed: "Không thể tải danh sách nhóm học. Vui lòng thử lại.",
    shareFailed: "Không thể chia sẻ tài liệu vào nhóm. Vui lòng thử lại.",
    sharedToastTitle: "Đã chia sẻ vào nhóm học",
    sharedToastBody: (docTitle: string, groupName: string) =>
      groupName ? `“${docTitle}” đã được chia sẻ vào nhóm ${groupName}.` : `“${docTitle}” đã được chia sẻ vào nhóm học.`,

    // Workspace Group Context & Tab
    groupBadgePrefix: "Nhóm:",
    openGroupTitle: "Mở trang nhóm học",
    sharedReadOnlyBadge: "Tài liệu nhóm",
    openNotesQuickBtn: "Ghi chú nhóm",
    groupNotesTab: "Ghi chú nhóm",
    sharedNoPackTitle: "Chủ tài liệu chưa tạo Bộ ôn tập",
    sharedNoPackBody:
      "Bạn đang xem tài liệu PDF được chia sẻ trong nhóm ở chế độ chỉ đọc. Khi chủ tài liệu tạo Bộ ôn tập, phần tóm tắt, flashcard và quiz sẽ xuất hiện tại đây.",

    // GroupSlideNotes panel
    viewingInGroup: (groupName: string) => `Nhóm: ${groupName}`,
    scopeLabel: "Phạm vi ghi chú slide",
    scopeThisPage: (page: number) => `Trang này [tr. ${page}]`,
    scopeAllPages: "Tất cả các trang",
    refresh: "Làm mới",
    refreshing: "Đang tải…",
    pageTag: (page: number) => `[tr. ${page}]`,
    jumpToPage: (page: number) => `Đi tới trang ${page}`,
    composerLabel: "Thêm ghi chú nhóm",
    composerPlaceholder: (page: number) => `Ghim giấy nhớ cho cả nhóm ở trang ${page}…`,
    colorLabel: "Màu giấy nhớ",
    colorNames: {
      yellow: "Vàng nắng",
      mint: "Xanh bạc hà",
      sky: "Xanh da trời",
    } as Record<SlideNoteColor, string>,
    submitNote: "Ghim ghi chú",
    submittingNote: "Đang ghim…",
    loadingNotes: "Đang tải ghi chú nhóm…",
    emptyPageTitle: (page: number) => `Chưa có ghi chú ở trang ${page}`,
    emptyPageHint: "Hãy ghim ghi chú đầu tiên phía trên để cả nhóm cùng theo dõi trang slide này.",
    emptyAllTitle: "Chưa có ghi chú nhóm nào",
    emptyAllHint: "Ghim một ý chính hoặc câu hỏi ở bất kỳ trang slide nào cho nhóm học của bạn.",
    youBadge: "Bạn",
    deleteNote: "Xóa ghi chú",
    deletingNote: "Đang xóa…",
    loadNotesError: "Không thể tải ghi chú nhóm. Nhấn Làm mới để thử lại.",
    createNoteError: "Không thể gửi ghi chú. Vui lòng thử lại.",
    deleteNoteError: "Không thể xóa ghi chú này. Vui lòng thử lại.",
    notesCount: (n: number) => `${n} ghi chú`,
  },
} as const;
