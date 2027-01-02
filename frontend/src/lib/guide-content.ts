import type { Locale } from "./preferences";

export type GuideTone = "yellow" | "sky" | "mint" | "pink";

export type GuideSectionId =
  | "quickstart"
  | "workflows"
  | "features"
  | "ai-quota"
  | "faq";

export type GuideIconName =
  | "rocket"
  | "compass"
  | "layers"
  | "sparkles"
  | "help"
  | "folder"
  | "book"
  | "message"
  | "users"
  | "timer"
  | "chart";

export interface GuideActionLink {
  label: string;
  href: string;
  requiresAuth?: boolean;
}

export interface GuideSection {
  id: GuideSectionId;
  navLabel: string;
  title: string;
  subtitle: string;
  icon: GuideIconName;
  tone: GuideTone;
}

export interface GuideQuickStep {
  step: number;
  title: string;
  description: string;
  tip?: string;
  tone: GuideTone;
}

export interface GuideWorkflow {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  tone: GuideTone;
  steps: string[];
  action?: GuideActionLink;
}

export interface GuideFeatureCard {
  id: string;
  icon: GuideIconName;
  title: string;
  summary: string;
  bullets: string[];
  tone: GuideTone;
  action?: GuideActionLink;
}

export interface GuideAiBreakdown {
  usesAiHeading: string;
  usesAiItems: Array<{ title: string; detail: string }>;
  freeHeading: string;
  freeItems: string[];
  personalKeyHeading: string;
  personalKeyIntro: string;
  personalKeySteps: string[];
  personalKeyPrivacyNote: string;
  action: GuideActionLink;
}

export interface GuideFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface GuideContent {
  pageTitle: string;
  pageSubtitle: string;
  badgeLabel: string;
  searchPlaceholder: string;
  clearSearch: string;
  tocHeading: string;
  noSearchMatchTitle: string;
  noSearchMatchBody: string;
  backHome: string;
  signInCta: string;
  guestBanner: string;
  stepPrefix: (n: number) => string;
  sections: GuideSection[];
  quickStartSteps: GuideQuickStep[];
  quickStartAction: GuideActionLink;
  workflows: GuideWorkflow[];
  features: GuideFeatureCard[];
  aiBreakdown: GuideAiBreakdown;
  faqs: GuideFaqItem[];
}

const vi: GuideContent = {
  pageTitle: "Hướng dẫn sử dụng SylloKite",
  pageSubtitle:
    "Sổ tay học tập số giúp bạn đọc giáo trình PDF, hỏi đáp có trích dẫn theo trang, ghi chú tô màu và ôn thi cùng bạn bè gọn gàng trong một nơi.",
  badgeLabel: "Sổ tay hướng dẫn",
  searchPlaceholder: "Tìm hướng dẫn…",
  clearSearch: "Xóa từ khóa tìm kiếm",
  tocHeading: "Mục lục nhanh",
  noSearchMatchTitle: "Không tìm thấy nội dung phù hợp",
  noSearchMatchBody:
    "Hãy thử từ khóa ngắn hơn (ví dụ: Workspace, Mindmap, Pomodoro, Nhóm học, khóa API).",
  backHome: "Về trang chủ",
  signInCta: "Đăng nhập / Tạo tài khoản",
  guestBanner:
    "Bạn đang xem sổ tay hướng dẫn ở chế độ khách. Đăng nhập để mở Thư viện, Workspace và lưu toàn bộ tiến độ học tập.",
  stepPrefix: (n) => `Bước ${n}`,

  sections: [
    {
      id: "quickstart",
      navLabel: "Bắt đầu nhanh (2 phút)",
      title: "Bắt đầu nhanh trong 2 phút",
      subtitle:
        "Chỉ 4 bước ngắn gọn để biến slide bài giảng hay giáo trình PDF thành sổ tay học tập tương tác.",
      icon: "rocket",
      tone: "yellow",
    },
    {
      id: "workflows",
      navLabel: "3 Luồng học tập đề xuất",
      title: "3 Luồng học tập hiệu quả nhất",
      subtitle:
        "Chọn cách học phù hợp với tình huống của bạn: tự học bài mới, ôn thi tổng hợp nhiều chương, hay học nhóm cùng bạn bè.",
      icon: "compass",
      tone: "sky",
    },
    {
      id: "features",
      navLabel: "Sổ tay tính năng",
      title: "Sổ tay tính năng chi tiết",
      subtitle:
        "Tất cả công cụ đang có trên SylloKite, chia thành 6 nhóm rõ ràng để bạn tra cứu bất cứ lúc nào.",
      icon: "layers",
      tone: "mint",
    },
    {
      id: "ai-quota",
      navLabel: "Hạn mức AI & Khóa cá nhân",
      title: "Hạn mức AI miễn phí & Khóa API cá nhân",
      subtitle:
        "Minh bạch hoàn toàn tính năng nào dùng lượt AI, tính năng nào miễn phí không giới hạn và cách gắn Khóa API Gemini cá nhân.",
      icon: "sparkles",
      tone: "pink",
    },
    {
      id: "faq",
      navLabel: "Câu hỏi thường gặp",
      title: "Câu hỏi thường gặp (FAQ)",
      subtitle:
        "Giải đáp nhanh các thắc mắc phổ biến về dung lượng PDF, trích dẫn, chia sẻ và giới hạn nguồn tài liệu.",
      icon: "help",
      tone: "yellow",
    },
  ],

  quickStartSteps: [
    {
      step: 1,
      title: "Tạo Workspace cho môn học hoặc tải nhanh PDF",
      description:
        "Mọi buổi học trên SylloKite đều bắt đầu từ một Workspace (mỗi môn học hoặc chủ đề là một sổ tay riêng). Tại Thư viện, bấm Workspace mới để đặt tên môn học, chọn màu băng keo washi rồi bấm Tạo & mở ngay. Hoặc nhanh hơn: kéo thả một tệp PDF vào khung tải lên tại Trang chủ (bấm Tải lên PDF bài giảng) hay Thư viện (bấm Tải PDF (tạo Workspace mới)) — SylloKite sẽ tự tạo Workspace và mở thẳng không gian học cho bạn.",
      tip: "Mỗi tệp PDF hỗ trợ tối đa 25 MB và 150 trang, không tốn lượt AI khi tải lên.",
      tone: "yellow",
    },
    {
      step: 2,
      title: "Gom nhiều tài liệu vào cùng một Workspace",
      description:
        "Mở cột Nguồn tài liệu bên trái và bấm + Thêm PDF hoặc kéo thả thêm nhiều bài giảng, đề cương, giáo trình của cùng một môn học vào đó. Bấm vào tên tệp để đọc ở khung giữa, hoặc tick chọn ô vuông trước tên tệp để AI hỏi đáp và tổng hợp nhiều tài liệu cùng lúc.",
      tip: "Một Workspace có thể chứa nhiều tệp PDF; bạn có thể tick tối đa 8 tài liệu cho Hỏi đáp, Tóm tắt, Mindmap và Bộ ôn tập tổng hợp.",
      tone: "sky",
    },
    {
      step: 3,
      title: "Đọc, bôi đen Hỏi AI tại chỗ & ghi chú tô màu",
      description:
        "Khi gặp đoạn khó hiểu trên PDF, bôi đen đoạn chữ đó để hiện 2 nút nổi: Hỏi AI và Ghi chú. Bấm Hỏi AI để mở ô chat mini ngay dưới đoạn bôi đen (chọn nhanh Giải thích, Tóm tắt, Tạo thẻ nhớ hoặc gõ câu hỏi tự do — câu trả lời tự đồng bộ vào lịch sử trò chuyện), hoặc bấm Ghi chú để tô sáng 4 màu pastel. Bạn cũng có thể bấm SylloKite AI trên thanh tiêu đề để xem toàn bộ lịch sử trò chuyện bất cứ lúc nào.",
      tone: "mint",
    },
    {
      step: 4,
      title: "Tạo Tóm tắt, Mindmap & Bộ ôn tập (1 file hoặc tổng hợp 2–8 file)",
      description:
        "Chuyển qua 3 tab bìa sổ trên cùng: Tóm tắt, Mindmap và Bộ ôn tập. Nếu tick 1 tệp, công cụ tạo cho đúng tệp đó; nếu tick 2–8 tệp ở cột Nguồn tài liệu, cả 3 tab tự chuyển sang chế độ tổng hợp đa tài liệu (bấm Tạo tổng hợp hoặc Tạo lại) kèm nút nhảy thẳng tới đúng tệp và trang nguồn.",
      tone: "pink",
    },
  ],
  quickStartAction: {
    label: "Mở Thư viện",
    href: "/dashboard",
    requiresAuth: true,
  },

  workflows: [
    {
      id: "self-study",
      badge: "Luồng 1 · Học bài mới",
      title: "Tự học bài giảng mới thật tập trung",
      subtitle:
        "Phù hợp khi bạn mới nhận slide tuần mới và muốn hiểu sâu từng khái niệm mà không bị sao nhãng.",
      tone: "yellow",
      steps: [
        "Bấm vào đồng hồ ở góc trên bên phải để mở Đồng hồ học tập, chọn mốc tập trung (5p, 10p, 15p, 25p, 30p hoặc 45p) cùng 1 trong 3 giai điệu báo thức êm tai trong Cài đặt tài khoản.",
        "Đọc tài liệu rộng rãi ở chế độ Đọc PDF toàn chiều ngang (có Vừa chiều rộng, phóng to/thu nhỏ, nhập số trang và Toàn màn hình); mở nút Ghi chú (N) ngay trên thanh công cụ PDF bất cứ lúc nào để xem danh sách ghi chú theo trang.",
        "Bôi đen đoạn công thức hoặc khái niệm khó để bấm Hỏi AI tại chỗ (dùng nhanh Giải thích, Tóm tắt, Tạo thẻ nhớ hoặc gõ câu hỏi tự do; bấm Xem toàn bộ hội thoại → nếu muốn hỏi nối tiếp trong SylloKite AI) hoặc bấm Ghi chú để tô sáng 4 màu Vàng, Xanh bạc hà, Xanh dương, Hồng ngay trên mặt giấy PDF.",
        "Sau khi đọc xong, chuyển sang tab Tóm tắt và tab Mindmap trên thanh tiêu đề để chốt lại khung kiến thức toàn bài.",
      ],
      action: {
        label: "Mở Thư viện để bắt đầu",
        href: "/dashboard",
        requiresAuth: true,
      },
    },
    {
      id: "exam-prep",
      badge: "Luồng 2 · Ôn thi tổng hợp",
      title: "Ôn thi nhiều tài liệu trong cùng 1 Workspace",
      subtitle:
        "Lý tưởng cho mùa thi giữa kỳ / cuối kỳ khi bạn cần nối kiến thức giữa nhiều bài giảng và đề cương.",
      tone: "sky",
      steps: [
        "Tạo 1 Workspace cho môn học (ví dụ: Giải tích II) và thêm toàn bộ slide chương, tài liệu ôn tập vào cột Nguồn tài liệu bên trái.",
        "Tick chọn các tài liệu muốn đối chiếu (tối đa 8 tài liệu cùng lúc, hoặc bấm Chọn tất cả (tối đa 8)), rồi bấm SylloKite AI trên thanh tiêu đề để mở khung Hỏi đáp đa tài liệu.",
        "Đặt câu hỏi so sánh hoặc tổng hợp — câu trả lời đi kèm trích dẫn dạng [1] Tên file · tr. X. Bấm vào trích dẫn để tự động chuyển sang đúng tệp PDF và nhảy ngay tới trang tương ứng.",
        "Chuyển sang tab Tóm tắt, Mindmap hoặc Bộ ôn tập để bấm Tạo tổng hợp xuyên suốt cả 2–8 tệp đã chọn: bấm [1 · tr. X], bấm nhánh Mindmap hoặc bấm Xem nguồn [Tên file · tr. X] trên từng thẻ ghi nhớ / câu trắc nghiệm để nhảy ngay về đúng trang PDF gốc. Theo dõi biểu đồ điểm tại Tiến độ học tập hoặc quay lại bàn học cũ bằng tab Đang học.",
      ],
      action: {
        label: "Xem Tiến độ học tập",
        href: "/history",
        requiresAuth: true,
      },
    },
    {
      id: "group-study",
      badge: "Luồng 3 · Học nhóm",
      title: "Học nhóm cùng bạn bè (tối đa 8 người)",
      subtitle:
        "Cả nhóm cùng mở chung cả một Workspace môn học, xem ngay bản tổng hợp có sẵn và dán ghi chú theo trang mà không gửi trùng tệp PDF.",
      tone: "pink",
      steps: [
        "Vào tab Nhóm học → bấm Tạo nhóm học để nhận mã mời 4 chữ số (mỗi nhóm tối đa 8 thành viên), hoặc bấm Tham gia bằng mã mời để nhập mã từ trưởng nhóm.",
        "Trong trang chi tiết nhóm, bấm Chia sẻ Workspace từ Thư viện (hoặc chọn Chia sẻ vào nhóm từ menu ⋮ trên thẻ Workspace trong Thư viện). Toàn bộ tệp PDF gốc được liên kết chỉ đọc, không nhân bản và chỉ chủ Workspace mới có quyền thêm/xóa.",
        "Nếu muốn bạn học thấy luôn các đoạn bạn đã tô sáng và ghi chú, bật công tắc Chia sẻ kèm ghi chú cá nhân của tôi trên các file trong Workspace này (có thể bật/tắt bất cứ lúc nào).",
        "Cả nhóm mở thẳng Workspace chia sẻ để đọc PDF, xem lại bản Tóm tắt / Mindmap / Bộ ôn tập đã lưu sẵn từ chủ Workspace mà không tốn thêm lượt AI, làm bài kiểm tra tính giờ và ghim Ghi chú nhóm theo từng trang (bấm Làm mới để đồng bộ ghi chú mới từ bạn học). Với bạn ngoài nhóm chưa có tài khoản, bật Bật liên kết chia sẻ ở Bộ ôn tập để gửi link xem trực tiếp.",
      ],
      action: {
        label: "Mở Nhóm học",
        href: "/groups",
        requiresAuth: true,
      },
    },
  ],

  features: [
    {
      id: "workspace-resume",
      icon: "folder",
      title: "Workspace & Tab Đang học",
      summary:
        "Mọi tài liệu được gom gọn theo từng Workspace học tập, giúp bạn mở lại đúng chỗ đang đọc dở chỉ bằng một cú bấm.",
      tone: "yellow",
      bullets: [
        "1 Workspace có thể chứa 1 hoặc nhiều tệp PDF; kéo thả trực tiếp nhiều tệp vào cột Nguồn tài liệu để thêm nhanh.",
        "Ô tick chọn nguồn cho AI (tối đa 8 tệp) kèm nút Chọn tất cả (tối đa 8) và Bỏ chọn.",
        "Tab Đang học trên thanh bìa sổ ghi nhớ tối đa 5 Workspace bạn vừa học gần nhất trên trình duyệt (bấm vào chữ để vào ngay Workspace mới nhất đúng tệp & số trang; bấm mũi tên ▾ để chọn trong danh sách hoặc bấm × để gỡ).",
        "Các tệp cũ chưa gắn vào Workspace vẫn nằm an toàn ở mục Tài liệu cũ chưa thuộc Workspace trong Thư viện và có nút Chuyển vào Workspace.",
      ],
      action: {
        label: "Mở Thư viện",
        href: "/dashboard",
        requiresAuth: true,
      },
    },
    {
      id: "four-study-modes",
      icon: "book",
      title: "4 Chế độ học tập toàn màn hình",
      summary:
        "Chuyển mượt giữa đọc tài liệu, xem tóm tắt, sơ đồ tư duy và làm bài ôn tập ngay trên thanh bìa sổ của Workspace.",
      tone: "sky",
      bullets: [
        "Đọc PDF: luôn gắn với tệp bạn đang mở xem, tối đa hóa chiều rộng hiển thị slide, giữ nguyên màu giấy tài liệu kể cả ở chế độ Tối; có nhập số trang, Vừa chiều rộng, phóng to/thu nhỏ, Toàn màn hình và nút Ghi chú (N) mở nhanh danh sách ghi chú của tệp hiện tại.",
        "Tóm tắt: tự thích ứng theo số ô tick — tick 1 tệp để tóm tắt Toàn tài liệu hoặc Theo khoảng trang (Từ trang → Đến trang); tick 2–8 tệp để bấm Tạo tổng hợp xuyên tài liệu kèm nhãn [1 · tr. X] bấm chuyển file nhảy trang và nút Sao chép.",
        "Mindmap: sơ đồ tư duy tương tác (kéo để di chuyển, cuộn để thu phóng, nút Vừa khung); khi tick 2–8 tệp sẽ hợp nhất thành 1 sơ đồ chung với nhãn Tên file · tr. X trên mỗi nhánh để bấm mở đúng tài liệu gốc.",
        "Bộ ôn tập: gồm 2 tab con tạo độc lập cho cả 1 tệp hoặc tổng hợp 2–8 tệp — Thẻ ghi nhớ (chọn 5, 10, 15 hoặc tối đa 20 thẻ) và Câu hỏi ôn tập (chọn 5, 10 hoặc tối đa 15 câu với 3 dạng: Trắc nghiệm 1 đáp án, Chọn nhiều đáp án, Trả lời ngắn kèm giải thích ngắn gọn & nút Xem nguồn). Cả hai đều có nút Bắt đầu kiểm tra (5p / 10p / 15p, 0 lượt AI — tự biến Thẻ ghi nhớ thành trắc nghiệm 4 chọn 1, ẩn đáp án đến khi Nộp bài) và lưu điểm thẳng vào Tiến độ học tập.",
      ],
    },
    {
      id: "ai-and-highlights",
      icon: "message",
      title: "Hỏi AI tại chỗ, SylloKite AI & Ghi chú Highlight",
      summary:
        "Vừa hỏi đáp nhanh ngay trên đoạn chữ đang đọc, vừa giữ gọn toàn bộ lịch sử trò chuyện trong nút SylloKite AI và tách riêng Ghi chú ngay trên trình đọc PDF.",
      tone: "mint",
      bullets: [
        "Bôi đen chữ trên PDF → hiện 2 nút gọn: Hỏi AI (mở ô chat mini tại chỗ có Giải thích, Tóm tắt, Tạo thẻ nhớ và ô gõ câu hỏi tự do, nút Sao chép, tự đồng bộ 100% vào lịch sử trò chuyện và có nút Xem toàn bộ hội thoại →) và Ghi chú (tô sáng 4 màu Vàng, Xanh bạc hà, Xanh dương, Hồng).",
        "Mặc định đóng gọn cột SylloKite AI để trang PDF rộng rãi nhất; bấm nút SylloKite AI (kèm số lượng tin nhắn đang có) trên thanh tiêu đề bất cứ lúc nào để xem toàn bộ lịch sử trò chuyện, kéo giãn độ rộng cột hoặc chuyển sang Cửa sổ nổi.",
        "Hỏi đáp tự động thích ứng theo số tệp đang tick: chọn 1 tệp sẽ hỏi đáp sâu kèm tô sáng nguyên văn trên PDF; chọn 2–8 tệp sẽ tổng hợp xuyên tài liệu kèm nút nhảy file [1] Tên file · tr. X và nút Xóa hội thoại.",
        "Thanh vàng hiển thị đoạn trích dẫn phía trên PDF cho phép bấm để cuộn lại đúng chỗ tô sáng hoặc bấm dấu × để bỏ tô sáng; bấm nút Ghi chú (N) trên thanh công cụ PDF để mở bảng Ghi chú cá nhân & nhóm, bấm vào từng thẻ để nhảy trang và nháy sáng highlight.",
      ],
    },
    {
      id: "study-groups",
      icon: "users",
      title: "Nhóm học (tối đa 8 thành viên)",
      summary:
        "Chia sẻ trọn bộ Workspace môn học cho nhóm nhỏ gọn nhẹ, không nhân bản tệp PDF gốc và kiểm soát quyền riêng tư rõ ràng.",
      tone: "pink",
      bullets: [
        "Tham gia nhanh bằng mã mời 4 chữ số; trưởng nhóm có thể bấm Tạo mã mới hoặc quản lý thành viên bất kỳ lúc nào.",
        "Bấm Chia sẻ Workspace từ Thư viện (hoặc Chia sẻ vào nhóm trong menu ⋮ của từng thẻ Workspace) để cả nhóm mở chung toàn bộ PDF ở chế độ chỉ đọc và xem lại ngay Tóm tắt, Mindmap, Bộ ôn tập đã lưu sẵn từ chủ Workspace mà không tốn thêm lượt AI.",
        "Bật/tắt Chia sẻ kèm ghi chú cá nhân của tôi trên các file trong Workspace này ngay trên thẻ Workspace đã chia sẻ.",
        "Mở nút Ghi chú (N) ngay trên thanh công cụ PDF để ghim Ghi chú nhóm theo trang hiện tại hoặc xem Tất cả các trang, bấm Làm mới để đồng bộ ghi chú mới của các thành viên.",
      ],
      action: {
        label: "Đi tới Nhóm học",
        href: "/groups",
        requiresAuth: true,
      },
    },
    {
      id: "timer-and-notifications",
      icon: "timer",
      title: "Đồng hồ Pomodoro & Thông báo",
      summary:
        "Giữ nhịp học tập trung liên tục qua các phiên hẹn giờ êm tai và thông báo hoàn tất tức thì.",
      tone: "yellow",
      bullets: [
        "Đồng hồ học tập chạy liên tục kể cả khi bạn chuyển trang: hỗ trợ mốc 5p, 10p, 15p, 25p, 30p, 45p và Nghỉ 5p.",
        "Mục tiêu học tập mỗi ngày tùy chọn gọn trong Cài đặt tài khoản (15p, 30p, 45p, 60p, 90p, 120p) cùng 3 kiểu âm báo dài ~15 giây (Chuông gió dịu, Giai điệu ấm, Báo thức cổ điển) có nút Nghe thử và nút Tắt chuông tức thì trên thông báo.",
        "Biểu tượng Chuông thông báo ở góc trên phải và thông báo nổi góc dưới phải tự động báo khi hoàn thành Pomodoro, đạt mục tiêu ngày, tải PDF, hoàn thành bài kiểm tra, hoặc khi AI tạo xong Tóm tắt, Mindmap, Thẻ ghi nhớ, Câu hỏi ôn tập hay trả lời xong câu hỏi lúc bạn rời khung chat — bấm vào thông báo để quay lại đúng kết quả.",
        "Lưu ý: Số phút tập trung Pomodoro và mục tiêu ngày được lưu ngay trên trình duyệt hiện tại bạn đang dùng.",
      ],
      action: {
        label: "Cài đặt đồng hồ & âm báo",
        href: "/settings?tab=preferences",
        requiresAuth: true,
      },
    },
    {
      id: "study-progress",
      icon: "chart",
      title: "Tiến độ học tập & Lời khuyên của AI",
      summary:
        "Nhìn rõ điểm mạnh, môn cần củng cố và nhịp học mỗi ngày qua 4 chỉ số, 3 biểu đồ trực quan, sổ 4 tab và gợi ý cá nhân hóa.",
      tone: "sky",
      bullets: [
        "4 chỉ số nhanh & Biểu đồ Xu hướng điểm kiểm tra: theo dõi Tập trung hôm nay, Điểm TB kiểm tra (kèm mức tăng/giảm), Tỷ lệ thuộc thẻ và Chuỗi ngày học; biểu đồ điểm có sẵn đường mục tiêu 75% và hiển thị rõ ngay cả khi bạn mới hoàn thành 1 lượt.",
        "Thẻ ghi nhớ & Mức vững theo Workspace: kết hợp biểu đồ tròn Đã nắm vững / Cần ôn lại (có nút Ôn ngay N thẻ) cùng các thanh ngang so sánh mức vững của từng Workspace — bấm vào từng môn để mở thẳng Workspace tương ứng.",
        "Nhịp độ học 14 ngày & Đang học dở: biểu đồ 14 cột ghép hoạt động ôn tập hằng ngày với số phút Pomodoro, đặt cạnh khối Đang học dở giúp bạn nhảy thẳng lại đúng Workspace vừa học gần nhất.",
        "Lời khuyên của AI: bấm nút Lời khuyên của AI ở góc trên phải để nhận 2–3 bước ưu tiên kèm nút hành động nhanh (Ôn thẻ ngay, Mở bài kiểm tra, Bật Pomodoro, Mở Workspace). Để tiết kiệm hạn mức chung, hệ thống chỉ cho phân tích lại tối thiểu sau 2 ngày kể từ lần trước và khi tiến độ học của bạn có thay đổi (nếu không đổi sẽ giữ lời khuyên hiện tại với 0 lượt AI).",
        "Sổ ghi chép hoạt động 4 tab: gom gọn Thẻ cần ôn, Kết quả kiểm tra, Bộ ôn tập và Phiên hỏi đáp vào cùng một khung để tra cứu nhanh mà không cần cuộn dài.",
        "Lưu ý đồng bộ thiết bị: Điểm kiểm tra, thẻ ghi nhớ, bộ ôn tập và lịch sử hỏi đáp luôn đi theo tài khoản của bạn trên mọi thiết bị; riêng số phút tập trung Pomodoro (30 ngày gần nhất) và bản lời khuyên AI đã lưu được giữ trực tiếp trên trình duyệt hiện tại.",
      ],
      action: {
        label: "Mở Tiến độ học tập",
        href: "/history",
        requiresAuth: true,
      },
    },
  ],

  aiBreakdown: {
    usesAiHeading: "Các tính năng CÓ sử dụng lượt AI",
    usesAiItems: [
      {
        title: "Hỏi đáp theo tài liệu (1 file hoặc nhiều file)",
        detail:
          "Trả lời câu hỏi bám sát nội dung PDF kèm trích dẫn [1] bấm nhảy trang.",
      },
      {
        title: "Hỏi AI tại chỗ khi bôi đen PDF",
        detail:
          "Các nút Giải thích, Tóm tắt, Tạo thẻ nhớ hoặc câu hỏi tự do ngay trên đoạn văn bôi đen (đồng bộ vào lịch sử trò chuyện).",
      },
      {
        title: "Tóm tắt & Mindmap (1 file hoặc tổng hợp 2–8 file)",
        detail:
          "Tổng hợp ghi chú ôn thi và sơ đồ tư duy cho 1 tài liệu hoặc xuyên suốt 2–8 tài liệu đã tick; mở lại bản đã tạo sẽ dùng kết quả đã lưu mà không tốn thêm lượt.",
      },
      {
        title: "Tạo bộ ôn tập (1 file hoặc tổng hợp 2–8 file)",
        detail: "Tạo độc lập Thẻ ghi nhớ (tối đa 20 thẻ) và Câu hỏi ôn tập (tối đa 15 câu gồm Trắc nghiệm 1 đáp án, Chọn nhiều đáp án, Trả lời ngắn) kèm giải thích và nút Xem nguồn.",
      },
      {
        title: "Lời khuyên của AI (trong Tiến độ học tập)",
        detail:
          "Phân tích số liệu học tập để gợi ý 2–3 bước ưu tiên tiếp theo; chỉ chạy khi bạn bấm nút (giới hạn cập nhật tối thiểu sau 2 ngày và khi có tiến độ mới, xem lại bản đã lưu tốn 0 lượt).",
      },
    ],
    freeHeading: "Miễn phí 100% — KHÔNG tốn lượt AI",
    freeItems: [
      "Tải lên PDF, tạo và sắp xếp Workspace",
      "Đọc PDF toàn chiều rộng, phóng to/thu nhỏ, nhập số trang & Toàn màn hình",
      "Ghi chú tô sáng 4 màu cá nhân, bảng Ghi chú (N) & Ghi chú nhóm",
      "Tạo Nhóm học, chia sẻ trọn bộ Workspace và xem lại Tóm tắt / Mindmap / Bộ ôn tập đã lưu sẵn từ chủ Workspace",
      "Ôn lại Thẻ ghi nhớ, làm bài kiểm tra tính giờ (Bắt đầu kiểm tra — tự biến Thẻ ghi nhớ thành trắc nghiệm 4 chọn 1 hoặc làm đề từ Câu hỏi ôn tập, 0 lượt AI) & chia sẻ liên kết công khai",
      "Đồng hồ học tập Pomodoro, Thông báo, Tab Đang học & Tiến độ học tập",
    ],
    personalKeyHeading: "Dùng Khóa API Gemini cá nhân (không lo hết lượt chung)",
    personalKeyIntro:
      "SylloKite có sẵn hạn mức AI miễn phí dùng chung mỗi ngày để bạn trải nghiệm ngay — bạn luôn thấy huy hiệu hạn mức (ví dụ 12/500) ngay trên thanh tiêu đề Workspace ở cả 4 chế độ học và bấm vào để xem mô hình thực tế đang chạy, giờ tự đặt lại (~15:00 giờ VN, mùa hè ~14:00 VN) và lưu ý đây là bộ đếm nội bộ của hệ thống (có thể lệch nhẹ so với Google AI Studio). Nếu bạn ôn thi cường độ cao và muốn dùng riêng không bị giới hạn lượt chung, hãy gắn Khóa API Gemini cá nhân miễn phí từ Google AI Studio:",
    personalKeySteps: [
      "Truy cập Google AI Studio (aistudio.google.com) bằng tài khoản Google và tạo một khóa API mới.",
      "Bấm vào huy hiệu hạn mức AI trên thanh tiêu đề Workspace → chọn Mở Cài đặt Giao diện & AI (hoặc vào Avatar → Cài đặt tài khoản → Giao diện & AI).",
      "Dán khóa vào ô Khóa API Gemini và bấm Lưu cho thẻ này. Huy hiệu trên thanh tiêu đề sẽ chuyển ngay sang trạng thái Khóa cá nhân.",
    ],
    personalKeyPrivacyNote:
      "An toàn & riêng tư: Khóa API Gemini cá nhân chỉ được lưu tạm trong phiên của thẻ trình duyệt hiện tại và tự động xóa sạch ngay khi bạn đóng tab hoặc bấm Xóa khóa.",
    action: {
      label: "Mở Cài đặt tài khoản (Giao diện & AI)",
      href: "/settings",
      requiresAuth: true,
    },
  },

  faqs: [
    {
      id: "pdf-limits",
      question: "Mỗi tệp PDF tải lên có giới hạn dung lượng và số trang bao nhiêu?",
      answer:
        "Mỗi tệp PDF hỗ trợ tối đa 25 MB và 150 trang. Quá trình tải lên và tách trang chạy trực tiếp mà không tốn lượt AI. Nếu bạn tạo Bộ ôn tập từ một giáo trình dài, mỗi bộ hỗ trợ tối đa 40 trang — bạn có thể chia theo từng chương hoặc từng khoảng trang để câu hỏi sát bài hơn.",
    },
    {
      id: "clear-highlight",
      question: "Làm sao để bỏ vệt tô sáng màu vàng sau khi bấm vào trích dẫn [1]?",
      answer:
        "Khi bạn bấm vào trích dẫn, một thanh thông báo màu vàng sẽ hiện ngay phía trên trang PDF (ví dụ: “Đoạn được tô sáng ở trang 5”). Bạn có thể bấm vào thanh đó để cuộn nhanh về lại đoạn nguồn, hoặc bấm dấu × ở góc phải thanh để đóng và xóa hẳn vệt tô sáng khỏi trang PDF.",
    },
    {
      id: "share-pack-public",
      question: "Bạn học chưa có tài khoản SylloKite có xem được Bộ ôn tập tôi chia sẻ không?",
      answer:
        "Có! Trong tab Bộ ôn tập, bạn chỉ cần bấm Bật liên kết chia sẻ rồi bấm Sao chép liên kết chia sẻ để gửi cho bạn bè. Bất kỳ ai có đường link đều có thể xem Tóm tắt, lật Thẻ ghi nhớ, làm thử Trắc nghiệm nhanh và mở xem PDF nguồn ở chế độ chỉ đọc mà không cần đăng nhập.",
    },
    {
      id: "max-8-docs",
      question: "Tại sao mỗi lượt tổng hợp đa tài liệu chỉ chọn tối đa 8 tệp PDF?",
      answer:
        "Giới hạn 8 tài liệu cho mỗi lượt Hỏi đáp, Tóm tắt, Mindmap hoặc Bộ ôn tập tổng hợp giúp trợ lý AI tập trung vào các bài giảng liên quan nhất, giữ nội dung chính xác, trích dẫn rõ ràng từng tệp và tránh vượt quá hạn mức xử lý của gói miễn phí. Bạn có thể thay đổi các ô tick ở cột Nguồn tài liệu bất kỳ lúc nào.",
    },
    {
      id: "missing-workspace",
      question: "Nếu tôi xóa một Workspace thì các tệp PDF bên trong có bị mất không?",
      answer:
        "Không bị mất! Khi bạn xóa một Workspace khỏi Thư viện, các tệp PDF bên trong vẫn được giữ an toàn và tự động chuyển về mục Tài liệu cũ chưa thuộc Workspace ở phía dưới trang Thư viện để bạn mở lại hoặc chuyển sang Workspace khác. Nếu muốn xóa vĩnh viễn một tệp PDF, hãy chọn Xóa khỏi Workspace ở menu ⋮ của chính tệp đó.",
    },
    {
      id: "ai-coach-cooldown",
      question: "Tại sao nút Lời khuyên của AI chỉ cho phân tích mới sau tối thiểu 2 ngày?",
      answer:
        "Lời khuyên của AI được thiết kế để nhìn toàn cảnh tiến bộ sau mỗi chặng học, đồng thời bảo vệ hạn mức miễn phí dùng chung. Sau lần phân tích đầu tiên, bạn có thể mở xem lại lời khuyên đã lưu bất cứ lúc nào (0 lượt AI); nút Phân tích lại sẽ mở khóa khi đã qua đủ 2 ngày và tiến độ học tập của bạn có thêm dữ liệu mới (như bài kiểm tra, thẻ ghi nhớ hoặc phút tập trung mới).",
    },
    {
      id: "focus-browser-storage",
      question: "Vì sao số phút tập trung Pomodoro có thể khác nhau khi tôi đổi trình duyệt hoặc máy tính?",
      answer:
        "Lịch sử phút tập trung Pomodoro (30 ngày gần nhất) và bản lời khuyên AI đã lưu được giữ trực tiếp trên trình duyệt hiện tại để tải tức thì và riêng tư. Trong khi đó, toàn bộ điểm kiểm tra, tiến độ thẻ ghi nhớ, bộ ôn tập, ghi chú và lịch sử hỏi đáp đều được đồng bộ theo tài khoản SylloKite khi bạn đăng nhập trên thiết bị khác.",
    },
  ],
};

const en: GuideContent = {
  pageTitle: "SylloKite User Guide",
  pageSubtitle:
    "Your digital study journal for reading PDF lectures, asking page-cited questions, taking color-coded highlight notes, and preparing for exams with classmates.",
  badgeLabel: "Handbook",
  searchPlaceholder: "Search guide…",
  clearSearch: "Clear search",
  tocHeading: "On this page",
  noSearchMatchTitle: "No matching guide topics",
  noSearchMatchBody:
    "Try a shorter keyword such as Workspace, Mindmap, Pomodoro, Study groups, or API key.",
  backHome: "Back to home",
  signInCta: "Sign in / Create account",
  guestBanner:
    "You are browsing the guide as a guest. Sign in to open your Library, build Workspaces, and save your study progress.",
  stepPrefix: (n) => `Step ${n}`,

  sections: [
    {
      id: "quickstart",
      navLabel: "2-minute quick start",
      title: "Quick start in 2 minutes",
      subtitle:
        "Four straightforward steps to turn lecture slides or textbook PDFs into an interactive study notebook.",
      icon: "rocket",
      tone: "yellow",
    },
    {
      id: "workflows",
      navLabel: "3 Recommended workflows",
      title: "3 Recommended study workflows",
      subtitle:
        "Pick the flow that matches today’s session: learning a fresh lecture, synthesizing multiple chapters for exams, or studying with a small group.",
      icon: "compass",
      tone: "sky",
    },
    {
      id: "features",
      navLabel: "Feature handbook",
      title: "Feature handbook",
      subtitle:
        "Every tool built into SylloKite, organized into 6 clear groups so you can look up anything fast.",
      icon: "layers",
      tone: "mint",
    },
    {
      id: "ai-quota",
      navLabel: "AI limits & Personal key",
      title: "Free AI limits & Personal Gemini API key",
      subtitle:
        "See exactly which actions use AI requests, which tools are 100% free with zero limits, and how to connect your own Gemini API key.",
      icon: "sparkles",
      tone: "pink",
    },
    {
      id: "faq",
      navLabel: "FAQ",
      title: "Frequently asked questions",
      subtitle:
        "Quick answers about PDF size limits, clearing citations, public Study Pack links, and source limits.",
      icon: "help",
      tone: "yellow",
    },
  ],

  quickStartSteps: [
    {
      step: 1,
      title: "Create a course Workspace or quick-upload a PDF",
      description:
        "Every study session in SylloKite starts inside a Workspace (one notebook per course or topic). In Library, click New workspace to name your course, pick a washi tape color, and click Create & open. Or for a 1-step start: drag and drop a PDF on Home (Upload lecture PDF) or in Library (Upload PDF (new workspace)) — SylloKite automatically wraps it into a new Workspace and opens it right away.",
      tip: "Each PDF supports up to 25 MB and 150 pages, with zero AI calls during upload.",
      tone: "yellow",
    },
    {
      step: 2,
      title: "Add multiple sources to the same Workspace",
      description:
        "Open the Sources column on the left and click + Add PDF (or drag and drop multiple lecture decks and handouts at once). Click any file name to read it in the center, and tick checkboxes beside the files you want AI to consult and synthesize together.",
      tip: "A Workspace holds as many PDFs as you need, and you can tick up to 8 PDFs at once for multi-document Q&A, Summary, Mindmap, and Study Pack.",
      tone: "sky",
    },
    {
      step: 3,
      title: "Read, Ask AI inline & pin color highlight notes",
      description:
        "Highlight any tricky paragraph on the PDF to show 2 clear buttons: Ask AI and Add note. Click Ask AI to open a mini sticky-note chat right beside the text (tap Explain, Summarize, Make flashcard, or type any custom question — synced automatically to your conversation history), or click Add note to mark it in 4 pastel colors. Click SylloKite AI in the top bar anytime to open your full chat history.",
      tone: "mint",
    },
    {
      step: 4,
      title: "Build Summaries, Mindmaps & Study Packs (1 PDF or 2–8 PDFs)",
      description:
        "Switch across the top binder tabs to open Summary, Mindmap, and Study Pack. Tick 1 file to focus on that single PDF, or tick 2–8 files in Sources to switch automatically into multi-document synthesis mode (click Generate synthesis or Regenerate) with clickable badges jumping straight to the right PDF and page.",
      tone: "pink",
    },
  ],
  quickStartAction: {
    label: "Open Library",
    href: "/dashboard",
    requiresAuth: true,
  },

  workflows: [
    {
      id: "self-study",
      badge: "Workflow 1 · New lecture",
      title: "Self-study a brand-new lecture with focus",
      subtitle:
        "Great for digesting this week’s slides deeply without losing your place or getting distracted.",
      tone: "yellow",
      steps: [
        "Click the clock pill in the top-right corner to open Study timer, pick a focus block (5m, 10m, 15m, 25m, 30m, or 45m), and choose your favorite alarm melody in Account settings.",
        "Read cleanly in full-width Read PDF mode (with page jump, Fit width, zoom controls, and Fullscreen), and click Notes (N) right on the PDF toolbar anytime to browse your page notes.",
        "Highlight any dense formula or definition to click Ask AI inline (use Explain, Summarize, Make flashcard, or ask a custom question; click View full conversation → to continue inside SylloKite AI) or click Add note to pin 4 pastel highlight colors (Yellow, Mint, Blue, Pink) right on the page.",
        "Wrap up by switching to Summary and Mindmap on the top tab bar to review the big picture.",
      ],
      action: {
        label: "Open Library to start",
        href: "/dashboard",
        requiresAuth: true,
      },
    },
    {
      id: "exam-prep",
      badge: "Workflow 2 · Exam review",
      title: "Synthesize multiple PDFs inside one Workspace",
      subtitle:
        "Built for midterms and finals when you need to compare concepts and connect formulas across several decks.",
      tone: "sky",
      steps: [
        "Create one Workspace per course (for example, Calculus II) and drop all chapter slides and review sheets into the Sources panel on the left.",
        "Tick the PDFs you want to cross-check (up to 8 PDFs at once, or click Select all (max 8)), then click SylloKite AI in the top header to open multi-document Q&A.",
        "Ask comparison or review questions — answers include clickable citations like [1] File name · p. X. Click any citation to switch files and jump right to that page.",
        "Switch to Summary, Mindmap, or Study Pack and click Generate synthesis across your 2–8 checked PDFs: click [1 · p. X], any tagged Mindmap node, or View source [File · p. X] on any flashcard or quiz question to jump straight to that slide. Track scores in Study progress and return anytime via the Resume tab.",
      ],
      action: {
        label: "View Study progress",
        href: "/history",
        requiresAuth: true,
      },
    },
    {
      id: "group-study",
      badge: "Workflow 3 · Group study",
      title: "Study together in small groups (up to 8 members)",
      subtitle:
        "Share an entire course Workspace with classmates, reuse ready-made study notes, and pin page notes together without passing duplicate PDFs around.",
      tone: "pink",
      steps: [
        "Open Study groups → click Create study group to get a 4-digit invite code (up to 8 members per group), or click Join with invite code to enter your friend’s code.",
        "Inside your group, click Share Workspace from Library (or pick Share to group from a Workspace card’s ⋮ menu in Library). Your PDFs are linked read-only with zero duplication, and only the owner can add or delete files.",
        "Want classmates to see your own highlights across the course? Turn on Share my personal notes on all files in this Workspace (you can toggle this on or off anytime).",
        "Everyone opens the shared Workspace to read PDFs, reuse the owner’s saved Summary / Mindmap / Study Pack with zero extra AI calls, take timed exams, and pin Group notes per page (click Refresh to pull new notes from classmates). For friends outside the group without an account, turn on Publish share link in Study Pack to share a read-only link.",
      ],
      action: {
        label: "Open Study groups",
        href: "/groups",
        requiresAuth: true,
      },
    },
  ],

  features: [
    {
      id: "workspace-resume",
      icon: "folder",
      title: "Workspaces & the Resume tab",
      summary:
        "Keep every course neatly bundled into its own Workspace and pick up right where you paused with a single click.",
      tone: "yellow",
      bullets: [
        "Each Workspace holds 1 or many PDFs; drag and drop multiple files straight into the Sources column to add them in sequence.",
        "Checkbox source picker for AI (up to 8 PDFs) with quick Select all (max 8) and Clear selection controls.",
        "The Resume tab on the top bar remembers your 5 most recent Workspaces right in your browser (click the label to jump back to your latest file & page, click ▾ to pick from the list, or click × to clear finished ones).",
        "Older PDFs uploaded outside a Workspace stay safe under Legacy documents not in a Workspace in Library, with a 1-click Move to Workspace button.",
      ],
      action: {
        label: "Open Library",
        href: "/dashboard",
        requiresAuth: true,
      },
    },
    {
      id: "four-study-modes",
      icon: "book",
      title: "4 Full-screen study modes",
      summary:
        "Move smoothly between reading slides, structured notes, visual concept maps, and active recall inside one top bar.",
      tone: "sky",
      bullets: [
        "Read PDF: always stays anchored to the PDF you are viewing, maximizes slide width while keeping original white paper pages even in Dark mode, and provides page jump, Fit width, zoom, Fullscreen, and Notes (N) right on the toolbar.",
        "Summary: adapts automatically to your checked sources — tick 1 PDF for Whole document or Page range (From → To); tick 2–8 PDFs to click Generate synthesis with clickable [1 · p. X] cross-file jumps and one-click Copy.",
        "Mindmap: interactive concept map (drag to pan, scroll to zoom, Fit to view); with 2–8 checked PDFs it unifies concepts across files with File · p. X tags on nodes so clicking opens the exact source slide.",
        "Study Pack: organized into 2 independent sub-tabs for both 1 PDF and 2–8 checked PDFs — Flashcards (5, 10, 15, or up to 20 cards) and Review questions (5, 10, or up to 15 questions across 3 formats: Single choice, Multiple select, and Short answer with concise explanations & View source links). Both include Start timed exam (5m / 10m / 15m, 0 AI calls — auto-converting Flashcards into 4-choice quizzes, hiding answers until Submit exam) and save scores straight to Study progress.",
      ],
    },
    {
      id: "ai-and-highlights",
      icon: "message",
      title: "Inline Ask AI, SylloKite AI & Highlight Notes",
      summary:
        "Get instant answers right beside highlighted text, keep full conversation history one click away in SylloKite AI, and manage slide notes directly from the PDF toolbar.",
      tone: "mint",
      bullets: [
        "Highlight text on a PDF → 2 focused buttons appear: Ask AI (opens a compact inline note with Explain, Summarize, Make flashcard, custom question input, Copy, automatic chat history sync, and View full conversation →) and Add note (4 pastel highlight colors: Yellow, Mint, Blue, Pink).",
        "SylloKite AI stays closed by default so your PDF gets maximum space; click the SylloKite AI pill (with message count badge) in the header anytime to open full chat history, resize the panel, or switch to Floating window.",
        "Q&A adapts automatically to your checked sources: 1 checked file runs deep single-document Q&A with exact PDF highlighting; 2–8 checked files run cross-document Q&A with [1] File name · p. X jumps and Clear chat.",
        "Click the yellow active-citation bar above the PDF to jump back to the highlighted passage or click × to clear it; click Notes (N) on the PDF toolbar to open your personal & group notes drawer and tap any card to jump & pulse the highlight.",
      ],
    },
    {
      id: "study-groups",
      icon: "users",
      title: "Study groups (up to 8 members)",
      summary:
        "Share entire course Workspaces in small, distraction-free study circles with 4-digit invite codes and zero duplicate PDF files.",
      tone: "pink",
      bullets: [
        "Join in seconds with a 4-digit numeric invite code; group owners can generate a New code or manage members anytime.",
        "Click Share Workspace from Library (or Share to group in any Workspace’s ⋮ menu) so members read all its PDFs read-only and reuse the owner’s saved Summary, Mindmap, and Study Pack with zero extra AI requests.",
        "Toggle Share my personal notes on all files in this Workspace on or off directly on any shared Workspace card.",
        "Click Notes (N) on the PDF toolbar to pin Group notes to the current page or browse All pages, and click Refresh to see new notes from classmates.",
      ],
      action: {
        label: "Open Study groups",
        href: "/groups",
        requiresAuth: true,
      },
    },
    {
      id: "timer-and-notifications",
      icon: "timer",
      title: "Pomodoro Timer & Notifications",
      summary:
        "Stay in flow with built-in focus blocks, gentle alarm melodies, and instant task alerts.",
      tone: "yellow",
      bullets: [
        "Study timer keeps running as you switch pages: presets for 5m, 10m, 15m, 25m, 30m, 45m plus a 5m break.",
        "Pick your Daily study goal in Account settings (15m, 30m, 45m, 60m, 90m, 120m) and choose from 3 ~15-second alarm melodies (Gentle chimes, Warm melody, Classic alarm) with Preview and instant Stop alarm on the notification.",
        "The Notification bell in the top-right and bottom-right toast alerts keep you updated automatically when a Pomodoro ends, you hit your daily goal, upload a PDF, finish a timed exam, or when AI finishes generating a Summary, Mindmap, Flashcards, Review questions, or replies while you are away from chat — click any notification to jump right back to the result.",
        "Note: Your Pomodoro focus minutes and daily goal settings are kept on the current browser you are using.",
      ],
      action: {
        label: "Timer & alarm settings",
        href: "/settings?tab=preferences",
        requiresAuth: true,
      },
    },
    {
      id: "study-progress",
      icon: "chart",
      title: "Study Progress & AI Study Advice",
      summary:
        "Spot strong subjects, weak areas, and daily consistency at a glance with 4 summary stats, 3 visual charts, a 4-tab ledger, and personalized AI advice.",
      tone: "sky",
      bullets: [
        "4 quick summary stats & Quiz score trend chart: track Focused today, Quiz average (with up/down delta), Flashcard mastery, and Study streak; the score chart includes a 75% target line and displays cleanly even after your very first attempt.",
        "Flashcards & Mastery by Workspace: pairs a Mastered vs. Needs review donut (with a quick Review N cards button) alongside horizontal mastery bars per Workspace — click any bar to open that Workspace directly.",
        "14-day study rhythm & Continue studying: a 14-day bar chart combining daily study actions with Pomodoro focus minutes, next to Continue studying cards that jump straight back into your recent Workspaces.",
        "AI Study Advice: click AI Study Advice in the top-right corner for 2–3 prioritized next steps with quick action buttons (Review cards, Open quiz, Start Pomodoro, Open workspace). To keep shared free AI limits fair, fresh advice unlocks at most once every 2 days and only when your study progress has changed (reopening saved advice always costs 0 AI calls).",
        "4-tab activity ledger: browse Cards to review, Quiz results, Study packs, and Q&A sessions inside one compact notebook card without endless scrolling.",
        "Cross-device note: Your quiz scores, flashcard progress, study packs, notes, and Q&A history follow your account across devices, while your 30-day Pomodoro focus minutes and saved AI advice stay on the current browser.",
      ],
      action: {
        label: "Open Study progress",
        href: "/history",
        requiresAuth: true,
      },
    },
  ],

  aiBreakdown: {
    usesAiHeading: "Features that USE AI requests",
    usesAiItems: [
      {
        title: "Document Q&A (single or multi-document)",
        detail: "Answers questions grounded in your PDFs with clickable [1] citations.",
      },
      {
        title: "Inline Ask AI on highlighted PDF text",
        detail: "Explain, Summarize, Make flashcard, or custom questions right on the PDF (synced into your conversation history).",
      },
      {
        title: "Summary & Mindmap (1 PDF or 2–8 PDFs)",
        detail: "Creates structured study notes and interactive concept maps for a single PDF or synthesized across 2–8 checked PDFs (saved so reopening costs 0 requests).",
      },
      {
        title: "Create study pack (1 PDF or 2–8 PDFs)",
        detail: "Independently generates Flashcards (up to 20 cards) and Review questions (up to 15 questions across Single choice, Multiple select, and Short answer) with explanations and View source buttons.",
      },
      {
        title: "AI Study Advice (in Study progress)",
        detail:
          "Reviews your real study metrics to suggest 2–3 focused next steps; runs only when you click the button (refreshable once every 2 days when your progress changes, reopening saved advice costs 0 requests).",
      },
    ],
    freeHeading: "100% Free — NEVER uses AI requests",
    freeItems: [
      "Uploading PDFs, creating & organizing Workspaces",
      "Full-width PDF reading, zoom, page jump & Fullscreen",
      "Personal 4-color highlight notes, Notes (N) drawer & Group slide notes",
      "Creating Study groups, sharing entire Workspaces, and viewing saved Summaries / Mindmaps / Study Packs from the workspace owner",
      "Reviewing Flashcards, taking timed exams (Start timed exam — auto-converts Flashcards into 4-choice quizzes or tests your Review questions with 0 AI calls) & opening public Study Pack links",
      "Pomodoro Study timer, Notifications, Resume tab & Study progress charts",
    ],
    personalKeyHeading: "Connect a Personal Gemini API key (unlimited personal quota)",
    personalKeyIntro:
      "SylloKite includes a shared daily free AI pool so you can start studying right away — you can always see the live usage pill (for example 12/500) right in the Workspace top bar across all 4 study modes, and click it anytime to see the active model, daily reset window (~15:00 VN time, ~14:00 VN in summer), and a reminder that it is an internal counter (which may differ slightly from Google AI Studio). If you are cramming for finals and want your own personal quota, plug in a free Personal Gemini API key from Google AI Studio:",
    personalKeySteps: [
      "Open Google AI Studio (aistudio.google.com) with your Google account and create a new API key.",
      "Click the AI usage pill in the Workspace top bar → Preferences & AI settings (or open Avatar → Account settings → Preferences & AI).",
      "Paste your key into the Gemini API key field and click Save for this tab. The top-bar pill immediately switches to Personal key.",
    ],
    personalKeyPrivacyNote:
      "Private by design: Your Personal Gemini API key is kept temporarily only in the current browser tab and is cleared automatically when you close the tab or click Clear key.",
    action: {
      label: "Open Account settings (Preferences & AI)",
      href: "/settings",
      requiresAuth: true,
    },
  },

  faqs: [
    {
      id: "pdf-limits",
      question: "What are the size and page limits for uploading PDFs?",
      answer:
        "Each PDF can be up to 25 MB and 150 pages. Uploading and reading pages happens immediately with zero AI requests. When creating a Study Pack from a long textbook, each pack covers up to 40 pages — splitting by chapter or page range also keeps flashcards and quiz questions sharper.",
    },
    {
      id: "clear-highlight",
      question: "How do I clear the yellow highlight bar after clicking a [1] citation?",
      answer:
        "Clicking a citation shows a yellow bar right above the PDF (for example, “Highlighted passage on page 5”). Click the bar anytime to jump back to that passage, or click the × button on its right edge to close the bar and clear the highlight.",
    },
    {
      id: "share-pack-public",
      question: "Can classmates without a SylloKite account view my shared Study Pack?",
      answer:
        "Yes! Inside Study Pack, click Publish share link and then Copy share link. Anyone with the link can read the Summary, flip Flashcards, practice the Quick quiz, and inspect the source PDF in read-only mode without signing in.",
    },
    {
      id: "max-8-docs",
      question: "Why can I tick at most 8 PDFs at once for multi-document synthesis?",
      answer:
        "Capping multi-document Q&A, Summary, Mindmap, and Study Pack at 8 checked PDFs keeps results focused, preserves accurate per-file citations, and stays safely within free-tier AI processing limits. You can adjust the checkboxes in the Sources panel anytime.",
    },
    {
      id: "missing-workspace",
      question: "If I delete a Workspace, will my PDFs inside be deleted too?",
      answer:
        "No — your PDFs stay safe! Deleting a Workspace only removes the container from your shelf; any PDFs inside move automatically to Legacy documents not in a Workspace at the bottom of your Library so you can reopen or move them into another Workspace. To permanently delete a PDF, use Remove from workspace in that file’s ⋮ menu.",
    },
    {
      id: "ai-coach-cooldown",
      question: "Why can I refresh AI Study Advice at most once every 2 days?",
      answer:
        "AI Study Advice is built to reflect meaningful progress across study sessions while protecting the shared free AI pool. After your first analysis, you can reopen your saved advice anytime for 0 AI calls; refreshing unlocks once at least 2 days have passed and your progress has changed (such as new quiz scores, reviewed flashcards, or focus minutes).",
    },
    {
      id: "focus-browser-storage",
      question: "Why might my Pomodoro focus minutes look different on another browser or device?",
      answer:
        "Your 30-day Pomodoro focus history and saved AI advice stay directly on the current browser for instant loading and privacy. All of your quiz scores, flashcard progress, study packs, notes, and Q&A history sync automatically with your SylloKite account on any device.",
    },
  ],
};

export const guideContent: Record<Locale, GuideContent> = { vi, en };
