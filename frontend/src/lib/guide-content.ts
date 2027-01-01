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
  | "timer";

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
        "Tất cả công cụ đang có trên SylloKite, chia thành 5 nhóm rõ ràng để bạn tra cứu bất cứ lúc nào.",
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
      title: "Tạo Workspace hoặc tải nhanh PDF",
      description:
        "Tại Trang chủ hoặc Thư viện, kéo thả một tệp PDF vào khung tải lên (hoặc bấm Tải PDF (tạo Workspace mới)). SylloKite sẽ tự tạo ngay một Workspace mang tên tài liệu và mở thẳng không gian học cho bạn. Bạn cũng có thể bấm Workspace mới để đặt tên môn học và chọn màu băng keo washi trước.",
      tip: "Mỗi tệp PDF hỗ trợ tối đa 25 MB và 150 trang, không tốn lượt AI khi tải lên.",
      tone: "yellow",
    },
    {
      step: 2,
      title: "Gom nhiều tài liệu vào cùng một Workspace",
      description:
        "Mở cột Nguồn tài liệu bên trái và bấm + Thêm PDF hoặc kéo thả thêm nhiều bài giảng, đề cương, giáo trình của cùng một môn học vào đó. Bấm vào tên tệp để đọc ở khung giữa, hoặc tick chọn ô vuông trước tên tệp để AI tham chiếu nhiều tài liệu cùng lúc.",
      tip: "Một Workspace có thể chứa nhiều tệp PDF; bạn có thể tick tối đa 8 tài liệu cho mỗi lượt hỏi đáp tổng hợp.",
      tone: "sky",
    },
    {
      step: 3,
      title: "Đọc, bôi đen hỏi AI & tô màu ghi chú",
      description:
        "Khi gặp đoạn khó hiểu trên PDF, chỉ cần bôi đen đoạn chữ đó — thanh công cụ nổi sẽ hiện ra với 4 nút: Giải thích, Tóm tắt, Tạo thẻ nhớ và Ghi chú. Bạn cũng có thể đặt câu hỏi trực tiếp ở cột SylloKite AI bên phải và bấm vào số trích dẫn [1] để nhảy thẳng về đúng đoạn nguồn.",
      tone: "mint",
    },
    {
      step: 4,
      title: "Tạo Tóm tắt, Mindmap & Bộ ôn tập",
      description:
        "Chuyển qua 3 tab bìa sổ trên cùng: Tóm tắt (toàn tài liệu hoặc theo khoảng trang), Mindmap (sơ đồ tư duy bấm nhánh nhảy trang) và Bộ ôn tập (Thẻ ghi nhớ lật 2 mặt + Trắc nghiệm nhanh). Toàn bộ kết quả đều được lưu sẵn để mở lại tức thì.",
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
        "Đọc tài liệu ở chế độ Đọc PDF toàn màn hình; mở thanh điều hướng bên trái của trình đọc PDF để xem Mục lục (tự đọc Mục lục gốc hoặc bấm Tạo mục lục bằng AI nếu file chưa có) và tab Trang để lướt nhanh trang thu nhỏ.",
        "Bôi đen đoạn công thức hoặc khái niệm khó để dùng 4 nút nổi: Giải thích, Tóm tắt, Tạo thẻ nhớ hoặc Ghi chú (tô sáng 4 màu Vàng, Xanh bạc hà, Xanh dương, Hồng ngay trên mặt giấy PDF).",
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
        "Tick chọn các tài liệu muốn đối chiếu (tối đa 8 tài liệu cùng lúc, hoặc bấm Chọn tất cả (tối đa 8)). Hộp Hỏi đáp sẽ tự chuyển sang chế độ hỏi đáp đa tài liệu.",
        "Đặt câu hỏi so sánh hoặc tổng hợp — câu trả lời đi kèm trích dẫn dạng [1] Tên file · tr. X. Bấm vào trích dẫn để tự động chuyển sang đúng tệp PDF và nhảy ngay tới trang tương ứng.",
        "Chuyển sang tab Bộ ôn tập để tạo Thẻ ghi nhớ (đánh dấu Đã nắm vững / Ôn lại) và làm Trắc nghiệm nhanh. Theo dõi biểu đồ điểm và danh sách thẻ cần ôn tại Tiến độ học tập, hoặc quay lại ngay bàn học cũ bằng tab Đang học trên thanh trên cùng.",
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
        "Cả nhóm cùng đọc chung một bộ slide, chia sẻ ghi chú theo từng trang mà không phải gửi đi gửi lại tệp PDF.",
      tone: "pink",
      steps: [
        "Vào tab Nhóm học → bấm Tạo nhóm học để nhận mã mời 4 chữ số (mỗi nhóm tối đa 8 thành viên), hoặc bấm Tham gia bằng mã mời để nhập mã từ trưởng nhóm.",
        "Trong trang chi tiết nhóm, bấm Chia sẻ tài liệu từ Thư viện (hoặc chọn Chia sẻ vào nhóm từ menu ⋮ của tệp trong Workspace). Tệp PDF gốc không bị sao chép và chỉ chủ tệp mới có quyền xóa.",
        "Nếu muốn chia sẻ luôn các đoạn bạn đã tô sáng và ghi chú, bật công tắc Chia sẻ kèm ghi chú cá nhân của tôi trên file này (có thể bật/tắt bất cứ lúc nào).",
        "Cả nhóm mở chung tài liệu, đọc các bản Tóm tắt / Mindmap / Bộ ôn tập đã có sẵn và ghim Ghi chú nhóm theo từng trang slide (bấm Làm mới để cập nhật ghi chú mới từ bạn học). Với bạn ngoài nhóm chưa có tài khoản, bạn có thể bật Bật liên kết chia sẻ ở Bộ ôn tập để gửi link xem trực tiếp.",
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
        "Đọc PDF: hiển thị rộng rãi, giữ nguyên màu giấy tài liệu kể cả ở chế độ Tối; có Vừa chiều rộng, Toàn màn hình, Mục lục (gốc hoặc AI) và tab Trang thu nhỏ.",
        "Tóm tắt: chọn Toàn tài liệu hoặc Theo khoảng trang (Từ trang → Đến trang), có nút Sao chép và bấm vào nhãn [tr. X] để nhảy về đúng trang PDF.",
        "Mindmap: sơ đồ tư duy tương tác (kéo để di chuyển, cuộn để thu phóng, nút Vừa khung); bấm nhánh có số trang để mở ngay trang nguồn.",
        "Bộ ôn tập: tạo Tóm tắt, Thẻ ghi nhớ và Trắc nghiệm nhanh cho tối đa 40 trang mỗi bộ; hỗ trợ Bật liên kết chia sẻ để gửi link chỉ đọc cho bất kỳ ai.",
      ],
    },
    {
      id: "ai-and-highlights",
      icon: "message",
      title: "Trợ lý SylloKite AI & Ghi chú Highlight",
      summary:
        "Cột trợ lý đặt song song bên phải màn hình, vừa hỏi đáp trích dẫn vừa quản lý mọi ghi chú bôi màu trên trang.",
      tone: "mint",
      bullets: [
        "Kéo thanh viền giữa khung PDF và cột SylloKite AI để chỉnh độ rộng thoải mái, hoặc bấm Cửa sổ nổi / Ghim sang cạnh phải tùy thói quen.",
        "Tự động thích ứng theo số tệp đang tick: chọn 1 tệp sẽ hỏi đáp sâu kèm tô sáng nguyên văn trên PDF; chọn 2–8 tệp sẽ tổng hợp xuyên tài liệu kèm nút nhảy file [1] Tên file · tr. X và nút Xóa hội thoại.",
        "Thanh vàng hiển thị đoạn trích dẫn ở trên đầu PDF cho phép bấm để cuộn lại đúng chỗ tô sáng, hoặc bấm dấu × để đóng và xóa vệt tô sáng.",
        "Bôi đen chữ trên PDF → bấm Ghi chú để tô màu 4 sắc pastel (Vàng, Xanh bạc hà, Xanh dương, Hồng); di chuột vào vùng tô màu để xem nhanh hoặc bấm để ghim, đồng bộ 2 chiều với tab Ghi chú.",
      ],
    },
    {
      id: "study-groups",
      icon: "users",
      title: "Nhóm học (tối đa 8 thành viên)",
      summary:
        "Không gian ôn bài nhóm nhỏ gọn nhẹ, không nhân bản tệp PDF gốc và kiểm soát quyền riêng tư rõ ràng.",
      tone: "pink",
      bullets: [
        "Tham gia nhanh bằng mã mời 4 chữ số; trưởng nhóm có thể bấm Tạo mã mới hoặc quản lý thành viên bất kỳ lúc nào.",
        "Chia sẻ tài liệu từ Thư viện ở chế độ chỉ đọc: thành viên xem được PDF, Mục lục, Tóm tắt, Mindmap và Bộ ôn tập do chủ tệp tạo.",
        "Bật/tắt Chia sẻ kèm ghi chú cá nhân của tôi trên file này cho từng tài liệu được chia sẻ.",
        "Ghim Ghi chú nhóm theo trang hiện tại hoặc xem Tất cả các trang, bấm Làm mới để đồng bộ ghi chú mới của các thành viên.",
      ],
      action: {
        label: "Đi tới Nhóm học",
        href: "/groups",
        requiresAuth: true,
      },
    },
    {
      id: "timer-and-progress",
      icon: "timer",
      title: "Đồng hồ Pomodoro, Thông báo & Tiến độ học tập",
      summary:
        "Giữ nhịp học đều đặn mỗi ngày và nhìn rõ sự tiến bộ qua biểu đồ điểm số lẫn thẻ ghi nhớ.",
      tone: "yellow",
      bullets: [
        "Đồng hồ học tập chạy liên tục kể cả khi bạn chuyển trang: hỗ trợ mốc 5p, 10p, 15p, 25p, 30p, 45p và Nghỉ 5p.",
        "Mục tiêu học tập mỗi ngày tùy chọn gọn trong Cài đặt tài khoản (15p, 30p, 45p, 60p, 90p, 120p) cùng 3 kiểu âm báo dài ~15 giây (Chuông gió dịu, Giai điệu ấm, Báo thức cổ điển) có nút Nghe thử và nút Tắt chuông tức thì trên thông báo.",
        "Biểu tượng Chuông thông báo ở góc trên phải lưu lịch sử thông báo gần đây (hoàn thành Pomodoro, đạt mục tiêu ngày, tải PDF, tạo Bộ ôn tập, hoàn thành Quiz).",
        "Trang Tiến độ học tập hiển thị biểu đồ Xu hướng điểm trắc nghiệm, biểu đồ tròn Tiến độ thẻ ghi nhớ và danh sách Đang học dở.",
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
        title: "Bôi đen hỏi nhanh trên PDF",
        detail:
          "Các nút Giải thích, Tóm tắt và Tạo thẻ nhớ khi bôi đen một đoạn văn.",
      },
      {
        title: "Tạo mục lục bằng AI (dự phòng)",
        detail:
          "Chỉ dùng 1 lượt AI khi tệp PDF không có sẵn Mục lục gốc; kết quả được lưu lại cho những lần mở sau.",
      },
      {
        title: "Tóm tắt & Mindmap",
        detail:
          "Tổng hợp ghi chú ôn thi và sơ đồ tư duy; mở lại tài liệu đã tạo sẽ dùng bản đã lưu mà không tốn thêm lượt.",
      },
      {
        title: "Tạo bộ ôn tập",
        detail: "Sinh Thẻ ghi nhớ và câu hỏi Trắc nghiệm nhanh kèm giải thích.",
      },
    ],
    freeHeading: "Miễn phí 100% — KHÔNG tốn lượt AI",
    freeItems: [
      "Tải lên PDF, tạo và sắp xếp Workspace",
      "Đọc PDF, Mục lục gốc, xem Trang thu nhỏ",
      "Ghi chú tô sáng 4 màu cá nhân & Ghi chú nhóm",
      "Tạo Nhóm học, chia sẻ tài liệu và xem lại Tóm tắt / Mindmap / Bộ ôn tập đã lưu",
      "Ôn lại Thẻ ghi nhớ, làm lại Trắc nghiệm nhanh & chia sẻ liên kết công khai",
      "Đồng hồ học tập Pomodoro, Thông báo, Tab Đang học & Tiến độ học tập",
    ],
    personalKeyHeading: "Dùng Khóa API Gemini cá nhân (không lo hết lượt chung)",
    personalKeyIntro:
      "SylloKite có sẵn hạn mức AI miễn phí dùng chung mỗi ngày để bạn trải nghiệm ngay. Nếu bạn ôn thi cường độ cao và muốn dùng riêng không bị giới hạn lượt chung, hãy gắn Khóa API Gemini cá nhân miễn phí từ Google AI Studio:",
    personalKeySteps: [
      "Truy cập Google AI Studio (aistudio.google.com) bằng tài khoản Google và tạo một khóa API mới.",
      "Mở menu Avatar ở góc trên bên phải → chọn Cài đặt tài khoản → chuyển sang tab Giao diện & AI.",
      "Dán khóa vào ô Khóa API Gemini và bấm Lưu cho thẻ này. Thanh hạn mức sẽ chuyển sang trạng thái khóa cá nhân ngay lập tức.",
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
      question: "Tại sao mỗi lượt hỏi đáp đa tài liệu chỉ chọn tối đa 8 tệp PDF?",
      answer:
        "Giới hạn 8 tài liệu cho mỗi câu hỏi giúp trợ lý AI tập trung vào các bài giảng liên quan nhất, giữ câu trả lời chính xác, trích dẫn rõ ràng [1] Tên file · tr. X và tránh vượt quá hạn mức xử lý của gói miễn phí. Bạn có thể thay đổi các ô tick ở cột Nguồn tài liệu bất kỳ lúc nào giữa các câu hỏi.",
    },
    {
      id: "missing-workspace",
      question: "Nếu tôi xóa một Workspace thì các tệp PDF bên trong có bị mất không?",
      answer:
        "Không bị mất! Khi bạn xóa một Workspace khỏi Thư viện, các tệp PDF bên trong vẫn được giữ an toàn và tự động chuyển về mục Tài liệu cũ chưa thuộc Workspace ở phía dưới trang Thư viện để bạn mở lại hoặc chuyển sang Workspace khác. Nếu muốn xóa vĩnh viễn một tệp PDF, hãy chọn Xóa khỏi Workspace ở menu ⋮ của chính tệp đó.",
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
        "Every tool built into SylloKite, organized into 5 clear groups so you can look up anything fast.",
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
      title: "Create a Workspace or quick-upload a PDF",
      description:
        "From Home or Library, drag and drop any PDF into the upload box (or click Upload PDF (new workspace)). SylloKite automatically wraps the file in a new Workspace named after your PDF and opens it right away. You can also click New workspace to name your course and pick a washi tape color first.",
      tip: "Each PDF supports up to 25 MB and 150 pages, with zero AI calls during upload.",
      tone: "yellow",
    },
    {
      step: 2,
      title: "Add multiple sources to the same Workspace",
      description:
        "Open the Sources column on the left and click + Add PDF (or drag and drop multiple lecture decks and handouts at once). Click any file name to read it in the center, and tick checkboxes beside the files you want AI to consult together.",
      tip: "A Workspace holds as many PDFs as you need, and you can select up to 8 PDFs at once for multi-document Q&A.",
      tone: "sky",
    },
    {
      step: 3,
      title: "Read, highlight to ask AI & pin color notes",
      description:
        "Select any tricky paragraph on the PDF to bring up the floating toolbar with 4 instant actions: Explain, Summarize, Make flashcard, and Add note. You can also type questions directly in SylloKite AI on the right and click citation badges like [1] to jump straight to the exact source passage.",
      tone: "mint",
    },
    {
      step: 4,
      title: "Build Summaries, Mindmaps & Study Packs",
      description:
        "Switch across the top binder tabs to open Summary (whole document or a custom page range), Mindmap (interactive concept map with clickable page tags), and Study Pack (two-sided Flashcards and Quick quiz). Generated results stay saved for instant reopening.",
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
        "Read cleanly in Read PDF mode. Open the PDF Navigator on the left to browse Outline (reads the PDF outline automatically, or click Generate AI TOC if the file has none) and Pages thumbnails.",
        "Highlight any dense formula or definition to use Explain, Summarize, Make flashcard, or Add note (4 pastel highlight colors: Yellow, Mint, Blue, Pink pinned directly on the page).",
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
        "Tick the PDFs you want to cross-check (up to 8 PDFs at once, or click Select all (max 8)). The Q&A tab automatically switches into multi-document mode.",
        "Ask comparison or review questions — answers include clickable citations like [1] File name · p. X. Click any citation to switch files and jump right to that page.",
        "Switch to Study Pack to generate Flashcards (mark Mastered or Review again) and take Quick quiz. Track your score trend and pending cards in Study progress, and return to your desk anytime via the Resume tab.",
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
        "Review the same slide deck and pin page notes together without passing duplicate PDFs around.",
      tone: "pink",
      steps: [
        "Open Study groups → click Create study group to get a 4-digit invite code (up to 8 members per group), or click Join with invite code to enter your friend’s code.",
        "Inside your group, click Share PDF from Library (or pick Share to group from a file’s ⋮ menu in any Workspace). Your original file is never duplicated and only you can delete it.",
        "Want classmates to see your own highlights? Turn on Share my personal notes on this PDF with the group (you can toggle this on or off anytime).",
        "Everyone can view the shared PDF, cached Summary / Mindmap / Study Pack, and pin Group notes per page (click Refresh to pull new notes from classmates). For friends outside the group without an account, turn on Publish share link in Study Pack to share a read-only link.",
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
        "Read PDF: full-width clean reading that keeps original white paper pages even in Dark mode, with Fit width, Fullscreen, Outline (native or AI), and Pages thumbnails.",
        "Summary: choose Whole document or Page range (From → To), copy cleanly with one click, and tap any [p. X] tag to jump back to the PDF.",
        "Mindmap: interactive concept map (drag to pan, scroll to zoom, Fit to view); click any node with a page tag to jump straight to that slide.",
        "Study Pack: generates Summary, Flashcards, and Quick quiz for up to 40 pages per pack, plus Publish share link for read-only sharing.",
      ],
    },
    {
      id: "ai-and-highlights",
      icon: "message",
      title: "SylloKite AI & Highlight Notes",
      summary:
        "A side-by-side study assistant that adapts to your checked sources and syncs color highlights directly on your PDF.",
      tone: "mint",
      bullets: [
        "Drag the divider between the PDF and SylloKite AI to resize the panel, or toggle Floating window / Dock to side whenever you want more room.",
        "Adapts automatically to your checked sources: 1 checked file runs deep single-document Q&A with exact PDF highlighting; 2–8 checked files run cross-document Q&A with [1] File name · p. X jumps and Clear chat.",
        "Click the yellow active-citation bar above the PDF to scroll back to the highlighted passage, or click × to dismiss and clear the highlight.",
        "Highlight any text on a PDF → click Add note to mark it in 4 pastel colors (Yellow, Mint, Blue, Pink). Hover a highlight to preview or click to pin, synced two-way with the Notes tab.",
      ],
    },
    {
      id: "study-groups",
      icon: "users",
      title: "Study groups (up to 8 members)",
      summary:
        "Small, distraction-free study circles with 4-digit invite codes and zero duplicate PDF files.",
      tone: "pink",
      bullets: [
        "Join in seconds with a 4-digit numeric invite code; group owners can generate a New code or manage members anytime.",
        "Share PDFs read-only from your Library so members can read the slides, Outline, Summary, Mindmap, and your generated Study Packs.",
        "Toggle Share my personal notes on this PDF with the group on or off per shared document.",
        "Pin Group notes to the current page or browse All pages, and click Refresh to see new notes from classmates.",
      ],
      action: {
        label: "Open Study groups",
        href: "/groups",
        requiresAuth: true,
      },
    },
    {
      id: "timer-and-progress",
      icon: "timer",
      title: "Pomodoro Timer, Notifications & Study Progress",
      summary:
        "Stay consistent with built-in focus blocks, gentle alarm melodies, and visual retention charts.",
      tone: "yellow",
      bullets: [
        "Study timer keeps running as you switch pages: presets for 5m, 10m, 15m, 25m, 30m, 45m plus a 5m break.",
        "Pick your Daily study goal in Account settings (15m, 30m, 45m, 60m, 90m, 120m) and choose from 3 ~15-second alarm melodies (Gentle chimes, Warm melody, Classic alarm) with Preview and instant Stop alarm on the notification.",
        "The Notification bell in the top-right keeps recent updates (completed Pomodoro, daily goal reached, PDF uploaded, Study Pack ready, Quiz completed).",
        "Study progress shows your Quiz score trend chart, Flashcard mastery donut, and Continue studying cards.",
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
        title: "Highlight-to-ask toolbar",
        detail: "Explain, Summarize, and Make flashcard actions on selected PDF text.",
      },
      {
        title: "Generate AI TOC (fallback)",
        detail: "Uses 1 AI request only when a PDF has no built-in outline, then stays saved.",
      },
      {
        title: "Summary & Mindmap",
        detail: "Creates structured study notes and interactive concept maps (saved so reopening costs 0 requests).",
      },
      {
        title: "Create study pack",
        detail: "Builds Flashcards and randomized Quick quiz questions with explanations.",
      },
    ],
    freeHeading: "100% Free — NEVER uses AI requests",
    freeItems: [
      "Uploading PDFs, creating & organizing Workspaces",
      "Reading PDFs, browsing native Outlines, and viewing Page thumbnails",
      "Personal 4-color highlight notes & Group slide notes",
      "Creating Study groups, sharing PDFs, and viewing saved Summaries / Mindmaps / Study Packs",
      "Reviewing Flashcards, retaking Quick quizzes & opening public Study Pack links",
      "Pomodoro Study timer, Notifications, Resume tab & Study progress charts",
    ],
    personalKeyHeading: "Connect a Personal Gemini API key (unlimited personal quota)",
    personalKeyIntro:
      "SylloKite includes a shared daily free AI pool so you can start studying right away. If you are cramming for finals and want your own personal quota, you can plug in a free Personal Gemini API key from Google AI Studio:",
    personalKeySteps: [
      "Open Google AI Studio (aistudio.google.com) with your Google account and create a new API key.",
      "Click your Avatar in the top-right corner → Account settings → open the Preferences & AI tab.",
      "Paste your key into the Gemini API key field and click Save for this tab. Your AI usage strip immediately switches to your personal key.",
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
      question: "Why can I tick at most 8 PDFs at once for multi-document Q&A?",
      answer:
        "Capping each question at 8 checked PDFs keeps answers focused, preserves accurate [1] File name · p. X citations, and stays safely within free-tier AI processing limits. You can adjust the checkboxes in the Sources panel anytime between questions.",
    },
    {
      id: "missing-workspace",
      question: "If I delete a Workspace, will my PDFs inside be deleted too?",
      answer:
        "No — your PDFs stay safe! Deleting a Workspace only removes the container from your shelf; any PDFs inside move automatically to Legacy documents not in a Workspace at the bottom of your Library so you can reopen or move them into another Workspace. To permanently delete a PDF, use Remove from workspace in that file’s ⋮ menu.",
    },
  ],
};

export const guideContent: Record<Locale, GuideContent> = { vi, en };
