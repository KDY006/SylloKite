import type { Locale } from "./preferences";

const en = {
  // Navigation
  navLabel: "Study groups",

  // /groups overview page
  pageTitle: "Study groups",
  pageSubtitle: "Share slides, AI study packs, and slide notes with classmates in small focused study circles.",
  createGroupButton: "Create study group",
  joinGroupButton: "Join with invite code",
  loadingGroups: "Loading study groups…",
  emptyTitle: "No study groups yet",
  emptyDescription:
    "Start a small study circle for your course or join a classmate’s group with a 4-digit invite code.",
  openGroup: "Open group",
  openingGroup: "Opening group…",
  roleOwner: "Owner",
  roleMember: "Member",
  documentsCountLabel: (count: number) => `${count} ${count === 1 ? "PDF" : "PDFs"}`,
  noSubject: "General study",

  // Create group modal
  createModalTitle: "Create a study group",
  createModalSubtitle: "Up to 8 members per group to review PDFs, highlights, and slide notes together.",
  groupNameLabel: "Group name",
  groupNamePlaceholder: "e.g. Calculus II Midterm Squad",
  groupNameRequired: "Please enter a group name.",
  subjectLabel: "Subject / Course",
  optionalTag: "optional",
  subjectPlaceholder: "e.g. MATH 201, Macroeconomics…",
  maxMembersLabel: "Max members",
  maxMembersValue: "Up to 8 members",
  maxMembersHint: "Each group allows up to 8 members by default to keep highlights and slide notes focused.",
  createSubmit: "Create group",
  creating: "Creating…",

  // Join group modal
  joinModalTitle: "Join with invite code",
  joinModalSubtitle: "Ask your group owner for their 4-digit numeric invite code.",
  inviteCodeInputLabel: "4-digit invite code",
  inviteCodePlaceholder: "4829",
  inviteCodeRequired: "Please enter the 4-digit invite code.",
  inviteCodeInvalid: "Invite code must be exactly 4 digits.",
  joinSubmit: "Join group",
  joining: "Joining…",

  // Migration banner
  migrationTitle: "Study groups database table is not set up yet",
  migrationDescription:
    "Run the SQL migrations below in your Supabase SQL Editor to enable Study Groups, shared document links, and slide notes.",
  migrationFile: "supabase/migrations/006_highlight_notes_and_groups.sql",

  // /groups/[id] detail page
  backToGroups: "All study groups",
  loadingDetail: "Loading group workspace…",
  notFoundTitle: "Study group not found",
  notFoundDescription: "This group may have been deleted, or you are no longer a member.",
  createdOn: (date: string) => `Created ${date}`,
  inviteCodeBoxLabel: "Invite code",
  copyCode: "Copy",
  copiedCode: "Copied",
  regenerateCode: "New code",
  regeneratingCode: "Updating…",
  deleteGroupButton: "Delete group",
  leaveGroupButton: "Leave group",

  // Shared workspaces section (primary)
  sharedWorkspacesTitle: "Shared Workspaces",
  shareWorkspaceButton: "Share Workspace from Library",
  emptyWorkspacesTitle: "No shared Workspaces yet",
  emptyWorkspacesDescription:
    "Share an entire Workspace from your Library so classmates can read all its PDFs, reuse your AI Summary, Mindmap & Study Pack, and pin slide notes together — with zero file duplication.",
  pdfsCount: (n: number) => `${n} ${n === 1 ? "PDF" : "PDFs"}`,
  shareWorkspaceModalTitle: "Share Workspace from Library",
  shareWorkspaceModalSubtitle:
    "Sharing links your Workspace read-only to this group. PDFs are never duplicated and members reuse your cached AI notes without spending extra quota.",
  searchWorkspacePlaceholder: "Search your Workspaces…",
  emptyWorkspacesLibraryTitle: "No Workspaces in your Library yet",
  emptyWorkspacesLibraryDescription:
    "Create a Workspace or upload a PDF in your Library first, then share it with this group.",
  noMatchingWorkspaces: "No matching Workspaces found.",
  shareWorkspaceNotesLabel: "Share my personal notes on all files in this Workspace",
  shareWorkspaceNotesHint:
    "Group members can view your personal highlights and notes across every PDF in this Workspace (read-only).",
  toastWorkspaceSharedTitle: "Workspace shared to group",
  toastWorkspaceSharedBody: (name: string, groupName: string) =>
    `Workspace “${name}” is now shared in ${groupName}.`,
  toastWorkspaceUnsharedTitle: "Workspace unshared",
  toastWorkspaceUnsharedBody: (name: string) =>
    `Removed Workspace “${name}” from this group. Your original Workspace and PDFs stay safe.`,
  toastWorkspaceNotesOnBody: (name: string) =>
    `Group members can now view your personal notes across “${name}”.`,
  toastWorkspaceNotesOffBody: (name: string) =>
    `Your personal notes across “${name}” are private again.`,
  legacySharedDocsTitle: "Legacy shared individual PDFs",
  legacySharedDocsHint:
    "Individual PDFs shared earlier. They stay fully readable here; going forward, share an entire Workspace above.",
  sharedWorkspacesMigrationTitle: "Shared Workspaces migration required",
  sharedWorkspacesMigrationBody:
    "Run supabase/migrations/007_shared_workspaces.sql in your Supabase SQL Editor to enable sharing entire Workspaces and caching AI notes for group members.",

  // Shared documents section
  sharedDocsTitle: "Shared documents & study packs",
  shareFromLibraryButton: "Share PDF from Library",
  emptyDocsTitle: "No shared documents yet",
  emptyDocsDescription:
    "Share a PDF from your Library so everyone in the group can read slides, study packs, and pin sticky notes together without duplicating files.",
  pagesCount: (n: number) => `${n} ${n === 1 ? "page" : "pages"}`,
  studyPacksCount: (n: number) => `${n} ${n === 1 ? "study pack" : "study packs"}`,
  sharedByLabel: (name: string) => `Shared by ${name}`,
  openWorkspaceButton: "Open workspace",
  unshareButton: "Unshare",
  confirmUnshare: "Remove?",
  unsharing: "Removing…",
  shareOwnerNotesLabel: "Share my personal notes on this PDF with the group",
  shareOwnerNotesHint:
    "Group members can view your personal highlights and notes on this PDF (read-only).",
  ownerNotesSharedBadge: "Personal notes shared",
  toggleOwnerNotesShare: "Share my notes",
  toggleOwnerNotesHide: "Notes shared",
  updatingOwnerNotes: "Updating…",

  // Share from library modal
  shareModalTitle: "Share PDF from Library",
  shareModalSubtitle:
    "Sharing links your existing PDF read-only to this group. Your file is never duplicated and only you can delete it.",
  searchLibraryPlaceholder: "Search your PDFs…",
  loadingLibrary: "Loading your library…",
  emptyLibraryTitle: "Your library is empty",
  emptyLibraryDescription: "Upload a PDF in your Library first, then share it with this group.",
  goToLibrary: "Go to Library",
  alreadyShared: "Shared",
  shareAction: "Share",
  sharingAction: "Sharing…",
  noMatchingDocs: "No matching documents found.",

  // Members section
  membersTitle: "Members",
  youBadge: "You",
  joinedOn: (date: string) => `Joined ${date}`,
  kickButton: "Remove",
  confirmKick: "Remove member?",
  kicking: "Removing…",

  // Confirmation dialogs
  deleteModalTitle: "Delete this study group?",
  deleteModalDescription: (name: string) =>
    `“${name}” and its group slide notes will be permanently removed. Original PDFs stay safely in their owners’ libraries.`,
  confirmDeleteGroup: "Delete group",
  deletingGroup: "Deleting…",
  leaveModalTitle: "Leave this study group?",
  leaveModalDescription: (name: string) =>
    `You will lose access to shared slides and notes in “${name}” unless someone invites you again.`,
  confirmLeaveGroup: "Leave group",
  leavingGroup: "Leaving…",
  cancel: "Cancel",
  close: "Close",

  // Toasts
  toastGroupCreatedTitle: "Study group created",
  toastGroupCreatedBody: (name: string, code: string) => `“${name}” is ready. Share code ${code} with classmates.`,
  toastGroupJoinedTitle: "Joined study group",
  toastGroupJoinedBody: (name: string) => `Welcome to “${name}”!`,
  toastCodeCopiedTitle: "Invite code copied",
  toastCodeCopiedBody: (code: string) => `Copied ${code} to your clipboard.`,
  toastCodeRegeneratedTitle: "New invite code ready",
  toastCodeRegeneratedBody: (code: string) => `Updated invite code to ${code}. Previous codes no longer work.`,
  toastDocSharedTitle: "PDF shared to group",
  toastDocSharedBody: (title: string, groupName: string) => `“${title}” is now shared in ${groupName}.`,
  toastOwnerNotesOnTitle: "Personal notes shared",
  toastOwnerNotesOnBody: (title: string) =>
    `Group members can now view your personal notes on “${title}”.`,
  toastOwnerNotesOffTitle: "Personal notes set to private",
  toastOwnerNotesOffBody: (title: string) =>
    `Your personal notes on “${title}” are private again.`,
  toastDocUnsharedTitle: "Document unshared",
  toastDocUnsharedBody: (title: string) => `Removed “${title}” from this group. The original PDF remains in its library.`,
  toastMemberKickedTitle: "Member removed",
  toastMemberKickedBody: (name: string) => `Removed ${name} from this study group.`,
  toastLeftGroupTitle: "Left study group",
  toastLeftGroupBody: (name: string) => `You left “${name}”.`,
  toastGroupDeletedTitle: "Study group deleted",
  toastGroupDeletedBody: (name: string) => `Deleted “${name}”.`,

  // Errors
  errors: {
    group_not_found: "Invite code not found. Check the 4-digit code and try again.",
    group_full: "This study group has reached its maximum member limit.",
    join_rate_limited: "Too many join attempts. Please wait a minute and try again.",
    owner_cannot_leave: "Group owners cannot leave. Delete the group if you no longer need it.",
    groups_not_migrated: "Study groups migration has not been applied yet.",
    shared_workspaces_not_migrated:
      "Run supabase/migrations/007_shared_workspaces.sql in Supabase SQL Editor to enable Shared Workspaces.",
    folder_not_found: "Workspace not found or you do not own this Workspace.",
    auth_required: "Please sign in to continue.",
    forbidden: "You do not have permission to perform this action.",
    document_not_found: "Document not found or you do not own this PDF.",
    loadGroupsFailed: "Could not load your study groups. Please refresh and try again.",
    loadDetailFailed: "Could not load this study group.",
    createFailed: "Could not create the study group. Please check the details and try again.",
    joinFailed: "Could not join the study group. Check the 4-digit code and try again.",
    regenerateFailed: "Could not generate a new invite code. Try again.",
    deleteFailed: "Could not delete this group. Try again.",
    leaveFailed: "Could not leave this group. Try again.",
    kickFailed: "Could not remove this member. Try again.",
    shareFailed: "Could not share this document. Try again.",
    updateShareSettingsFailed: "Could not update note sharing for this document. Try again.",
    unshareFailed: "Could not unshare this document. Try again.",
    loadLibraryFailed: "Could not load your PDF library.",
    copyFailed: "Could not copy automatically. Select and copy the code manually.",
  },
};

const vi: typeof en = {
  // Navigation
  navLabel: "Nhóm học",

  // /groups overview page
  pageTitle: "Nhóm học",
  pageSubtitle: "Chia sẻ slide PDF, bộ ôn tập AI và ghi chú theo trang cùng bạn học trong nhóm nhỏ tập trung.",
  createGroupButton: "Tạo nhóm học",
  joinGroupButton: "Tham gia bằng mã mời",
  loadingGroups: "Đang tải danh sách nhóm học…",
  emptyTitle: "Chưa có nhóm học nào",
  emptyDescription:
    "Tạo một nhóm học nhỏ cho môn học của bạn hoặc tham gia nhóm của bạn bè bằng mã mời 4 chữ số.",
  openGroup: "Mở nhóm",
  openingGroup: "Đang mở nhóm…",
  roleOwner: "Trưởng nhóm",
  roleMember: "Thành viên",
  documentsCountLabel: (count: number) => `${count} tài liệu PDF`,
  noSubject: "Học tập chung",

  // Create group modal
  createModalTitle: "Tạo nhóm học mới",
  createModalSubtitle: "Tối đa 8 thành viên mỗi nhóm cùng xem PDF, đoạn tô sáng và ghi chú theo trang.",
  groupNameLabel: "Tên nhóm học",
  groupNamePlaceholder: "VD: Ôn thi Giải tích II - Nhóm 3",
  groupNameRequired: "Vui lòng nhập tên nhóm học.",
  subjectLabel: "Môn học / Học phần",
  optionalTag: "không bắt buộc",
  subjectPlaceholder: "VD: Giải tích II, Kinh tế vĩ mô…",
  maxMembersLabel: "Số thành viên tối đa",
  maxMembersValue: "Tối đa 8 người",
  maxMembersHint: "Mỗi nhóm mặc định cho phép tối đa 8 thành viên để giữ ghi chú và đoạn tô sáng gọn gàng.",
  createSubmit: "Tạo nhóm",
  creating: "Đang tạo…",

  // Join group modal
  joinModalTitle: "Tham gia bằng mã mời",
  joinModalSubtitle: "Nhập mã mời gồm 4 chữ số mà trưởng nhóm đã chia sẻ cho bạn.",
  inviteCodeInputLabel: "Mã mời 4 chữ số",
  inviteCodePlaceholder: "4829",
  inviteCodeRequired: "Vui lòng nhập mã mời 4 chữ số.",
  inviteCodeInvalid: "Mã mời phải gồm đúng 4 chữ số.",
  joinSubmit: "Tham gia nhóm",
  joining: "Đang tham gia…",

  // Migration banner
  migrationTitle: "Chưa khởi tạo bảng dữ liệu Nhóm học trên Supabase",
  migrationDescription:
    "Hãy chạy các tệp SQL migration bên dưới trong Supabase SQL Editor để kích hoạt tính năng Nhóm học, chia sẻ tài liệu và ghi chú slide.",
  migrationFile: "supabase/migrations/006_highlight_notes_and_groups.sql",

  // /groups/[id] detail page
  backToGroups: "Tất cả nhóm học",
  loadingDetail: "Đang tải thông tin nhóm học…",
  notFoundTitle: "Không tìm thấy nhóm học",
  notFoundDescription: "Nhóm này có thể đã bị xóa hoặc bạn không còn là thành viên của nhóm.",
  createdOn: (date: string) => `Tạo ngày ${date}`,
  inviteCodeBoxLabel: "Mã mời tham gia",
  copyCode: "Sao chép",
  copiedCode: "Đã chép",
  regenerateCode: "Tạo mã mới",
  regeneratingCode: "Đang đổi…",
  deleteGroupButton: "Xóa nhóm",
  leaveGroupButton: "Rời nhóm",

  // Shared workspaces section (primary)
  sharedWorkspacesTitle: "Workspace đã chia sẻ",
  shareWorkspaceButton: "Chia sẻ Workspace từ Thư viện",
  emptyWorkspacesTitle: "Chưa có Workspace nào được chia sẻ",
  emptyWorkspacesDescription:
    "Chia sẻ trọn bộ một Workspace từ Thư viện để cả nhóm cùng đọc toàn bộ PDF bên trong, xem ngay Tóm tắt, Mindmap, Bộ ôn tập có sẵn và dán ghi chú theo trang mà không nhân bản tệp.",
  pdfsCount: (n: number) => `${n} tệp PDF`,
  shareWorkspaceModalTitle: "Chia sẻ Workspace từ Thư viện",
  shareWorkspaceModalSubtitle:
    "Workspace được liên kết ở chế độ chỉ đọc cho thành viên nhóm. Tệp PDF gốc không bị sao chép và mọi người có thể xem lại Tóm tắt, Mindmap, Bộ ôn tập bạn đã tạo mà không tốn lượt AI.",
  searchWorkspacePlaceholder: "Tìm Workspace của bạn…",
  emptyWorkspacesLibraryTitle: "Thư viện của bạn chưa có Workspace nào",
  emptyWorkspacesLibraryDescription:
    "Hãy tạo Workspace hoặc tải lên một tệp PDF trong Thư viện trước rồi chia sẻ vào nhóm này.",
  noMatchingWorkspaces: "Không tìm thấy Workspace phù hợp.",
  shareWorkspaceNotesLabel: "Chia sẻ kèm ghi chú cá nhân của tôi trên các file trong Workspace này",
  shareWorkspaceNotesHint:
    "Thành viên trong nhóm có thể xem các đoạn tô sáng và ghi chú cá nhân của bạn trên toàn bộ PDF thuộc Workspace này (chỉ đọc).",
  toastWorkspaceSharedTitle: "Đã chia sẻ Workspace vào nhóm",
  toastWorkspaceSharedBody: (name: string, groupName: string) =>
    `Workspace “${name}” đã được chia sẻ vào nhóm ${groupName}.`,
  toastWorkspaceUnsharedTitle: "Đã gỡ Workspace khỏi nhóm",
  toastWorkspaceUnsharedBody: (name: string) =>
    `Đã gỡ Workspace “${name}” khỏi nhóm. Workspace và các tệp PDF gốc của bạn vẫn an toàn.`,
  toastWorkspaceNotesOnBody: (name: string) =>
    `Thành viên nhóm hiện có thể xem ghi chú cá nhân của bạn trên các tệp trong “${name}”.`,
  toastWorkspaceNotesOffBody: (name: string) =>
    `Ghi chú cá nhân của bạn trên “${name}” đã chuyển về riêng tư.`,
  legacySharedDocsTitle: "Tài liệu lẻ đã chia sẻ",
  legacySharedDocsHint:
    "Các tệp PDF riêng lẻ được chia sẻ trước đây vẫn hoạt động bình thường. Từ nay bạn nên chia sẻ cả Workspace ở mục trên.",
  sharedWorkspacesMigrationTitle: "Cần chạy migration cho Workspace chia sẻ",
  sharedWorkspacesMigrationBody:
    "Hãy chạy tệp supabase/migrations/007_shared_workspaces.sql trên Supabase SQL Editor để bật tính năng chia sẻ trọn bộ Workspace và lưu cache AI dùng chung cho nhóm.",

  // Shared documents section
  sharedDocsTitle: "Tài liệu & Bộ ôn tập đã chia sẻ",
  shareFromLibraryButton: "Chia sẻ tài liệu từ Thư viện",
  emptyDocsTitle: "Chưa có tài liệu nào được chia sẻ",
  emptyDocsDescription:
    "Chia sẻ tài liệu PDF từ Thư viện của bạn để cả nhóm cùng xem slide, dùng bộ ôn tập AI và ghim ghi chú theo trang mà không nhân bản tệp.",
  pagesCount: (n: number) => `${n} trang`,
  studyPacksCount: (n: number) => `${n} bộ ôn tập`,
  sharedByLabel: (name: string) => `Chia sẻ bởi ${name}`,
  openWorkspaceButton: "Mở không gian học",
  unshareButton: "Gỡ chia sẻ",
  confirmUnshare: "Xác nhận gỡ?",
  unsharing: "Đang gỡ…",
  shareOwnerNotesLabel: "Chia sẻ kèm ghi chú cá nhân của tôi trên file này",
  shareOwnerNotesHint:
    "Thành viên trong nhóm có thể xem các đoạn tô sáng và ghi chú cá nhân của bạn trên PDF này (chỉ đọc).",
  ownerNotesSharedBadge: "Đang chia sẻ ghi chú cá nhân",
  toggleOwnerNotesShare: "Chia sẻ ghi chú",
  toggleOwnerNotesHide: "Đang chia sẻ ghi chú",
  updatingOwnerNotes: "Đang cập nhật…",

  // Share from library modal
  shareModalTitle: "Chia sẻ tài liệu từ Thư viện",
  shareModalSubtitle:
    "Tài liệu được liên kết ở chế độ chỉ đọc cho thành viên nhóm. Tệp gốc không bị sao chép và chỉ bạn mới có quyền xóa.",
  searchLibraryPlaceholder: "Tìm tài liệu PDF của bạn…",
  loadingLibrary: "Đang tải thư viện của bạn…",
  emptyLibraryTitle: "Thư viện của bạn đang trống",
  emptyLibraryDescription: "Hãy tải lên một tệp PDF trong Thư viện trước rồi chia sẻ vào nhóm này.",
  goToLibrary: "Đi tới Thư viện",
  alreadyShared: "Đã chia sẻ",
  shareAction: "Chia sẻ",
  sharingAction: "Đang chia sẻ…",
  noMatchingDocs: "Không tìm thấy tài liệu phù hợp.",

  // Members section
  membersTitle: "Thành viên",
  youBadge: "Bạn",
  joinedOn: (date: string) => `Tham gia ${date}`,
  kickButton: "Mời ra",
  confirmKick: "Xóa khỏi nhóm?",
  kicking: "Đang xử lý…",

  // Confirmation dialogs
  deleteModalTitle: "Xóa nhóm học này?",
  deleteModalDescription: (name: string) =>
    `Nhóm “${name}” cùng toàn bộ ghi chú slide trong nhóm sẽ bị xóa vĩnh viễn. Các tệp PDF gốc vẫn được giữ nguyên an toàn trong thư viện của chủ sở hữu.`,
  confirmDeleteGroup: "Xác nhận xóa nhóm",
  deletingGroup: "Đang xóa…",
  leaveModalTitle: "Rời khỏi nhóm học?",
  leaveModalDescription: (name: string) =>
    `Bạn sẽ không còn xem được tài liệu chia sẻ và ghi chú trong nhóm “${name}” trừ khi tham gia lại bằng mã mời.`,
  confirmLeaveGroup: "Rời nhóm",
  leavingGroup: "Đang rời…",
  cancel: "Hủy",
  close: "Đóng",

  // Toasts
  toastGroupCreatedTitle: "Đã tạo nhóm học",
  toastGroupCreatedBody: (name: string, code: string) =>
    `Nhóm “${name}” đã sẵn sàng. Gửi mã ${code} cho bạn học để tham gia.`,
  toastGroupJoinedTitle: "Đã tham gia nhóm học",
  toastGroupJoinedBody: (name: string) => `Chào mừng bạn đến với nhóm “${name}”!`,
  toastCodeCopiedTitle: "Đã sao chép mã mời",
  toastCodeCopiedBody: (code: string) => `Đã chép mã ${code} vào bộ nhớ tạm.`,
  toastCodeRegeneratedTitle: "Đã tạo mã mời mới",
  toastCodeRegeneratedBody: (code: string) => `Mã mời mới là ${code}. Mã cũ sẽ không còn hiệu lực.`,
  toastDocSharedTitle: "Đã chia sẻ PDF vào nhóm",
  toastDocSharedBody: (title: string, groupName: string) =>
    `“${title}” đã được chia sẻ vào nhóm ${groupName}.`,
  toastOwnerNotesOnTitle: "Đã bật chia sẻ ghi chú cá nhân",
  toastOwnerNotesOnBody: (title: string) =>
    `Thành viên nhóm hiện có thể xem ghi chú cá nhân của bạn trên “${title}”.`,
  toastOwnerNotesOffTitle: "Đã tắt chia sẻ ghi chú cá nhân",
  toastOwnerNotesOffBody: (title: string) =>
    `Ghi chú cá nhân của bạn trên “${title}” đã chuyển về riêng tư.`,
  toastDocUnsharedTitle: "Đã gỡ tài liệu khỏi nhóm",
  toastDocUnsharedBody: (title: string) =>
    `Đã gỡ “${title}” khỏi nhóm. Tệp PDF gốc vẫn an toàn trong thư viện.`,
  toastMemberKickedTitle: "Đã mời thành viên ra khỏi nhóm",
  toastMemberKickedBody: (name: string) => `Đã xóa ${name} khỏi nhóm học.`,
  toastLeftGroupTitle: "Đã rời nhóm học",
  toastLeftGroupBody: (name: string) => `Bạn đã rời khỏi nhóm “${name}”.`,
  toastGroupDeletedTitle: "Đã xóa nhóm học",
  toastGroupDeletedBody: (name: string) => `Đã xóa nhóm “${name}”.`,

  // Errors
  errors: {
    group_not_found: "Mã mời không tồn tại hoặc đã hết hạn. Hãy kiểm tra lại mã 4 chữ số và thử lại.",
    group_full: "Nhóm học này đã đạt số lượng thành viên tối đa.",
    join_rate_limited: "Bạn đã thử nhập mã quá nhiều lần. Vui lòng đợi 1 phút rồi thử lại.",
    owner_cannot_leave: "Trưởng nhóm không thể rời nhóm. Hãy xóa nhóm nếu bạn không dùng nữa.",
    groups_not_migrated: "Chưa áp dụng migration Nhóm học trên Supabase.",
    shared_workspaces_not_migrated:
      "Hãy chạy tệp supabase/migrations/007_shared_workspaces.sql trên Supabase SQL Editor để bật chia sẻ Workspace.",
    folder_not_found: "Không tìm thấy Workspace hoặc bạn không phải chủ sở hữu Workspace này.",
    auth_required: "Vui lòng đăng nhập để tiếp tục.",
    forbidden: "Bạn không có quyền thực hiện thao tác này.",
    document_not_found: "Không tìm thấy tài liệu hoặc bạn không phải chủ sở hữu tệp PDF này.",
    loadGroupsFailed: "Không thể tải danh sách nhóm học. Vui lòng thử lại.",
    loadDetailFailed: "Không thể tải chi tiết nhóm học này.",
    createFailed: "Không thể tạo nhóm học. Kiểm tra lại thông tin và thử lại.",
    joinFailed: "Không thể tham gia nhóm học. Hãy kiểm tra mã mời 4 chữ số và thử lại.",
    regenerateFailed: "Không thể tạo mã mời mới. Vui lòng thử lại.",
    deleteFailed: "Không thể xóa nhóm học. Vui lòng thử lại.",
    leaveFailed: "Không thể rời khỏi nhóm học. Vui lòng thử lại.",
    kickFailed: "Không thể xóa thành viên này. Vui lòng thử lại.",
    shareFailed: "Không thể chia sẻ tài liệu này. Vui lòng thử lại.",
    updateShareSettingsFailed: "Không thể cập nhật trạng thái chia sẻ ghi chú. Vui lòng thử lại.",
    unshareFailed: "Không thể gỡ chia sẻ tài liệu này. Vui lòng thử lại.",
    loadLibraryFailed: "Không thể tải thư viện PDF của bạn.",
    copyFailed: "Không thể sao chép tự động. Hãy chọn và sao chép mã thủ công.",
  },
};

export const groupsCopy = { en, vi };

export type GroupErrorFallback = keyof typeof en.errors;

export function getGroupErrorMessage(
  code: string | undefined,
  locale: Locale,
  fallback: GroupErrorFallback,
): string {
  const dict = groupsCopy[locale].errors;
  if (code && Object.hasOwn(dict, code)) {
    return dict[code as keyof typeof dict];
  }
  return dict[fallback];
}
