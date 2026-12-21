# Tiến trình SylloKite

Cập nhật ngày 21/12/2026. Tài liệu này ghi lại trạng thái triển khai trong mã nguồn để có thể tiếp tục công việc từ đây.

## Sản phẩm và kiến trúc

SylloKite là trợ lý học tập từ PDF cho Cosmo Hacks 2026. Người dùng có thể tải tài liệu lên, hỏi đáp có trích dẫn theo trang và chia sẻ bộ ôn tập gồm bản tóm tắt, thẻ ghi nhớ và bài trắc nghiệm. Luồng hiện tại hoạt động không cần tài khoản.

| Phần | Điểm vào và vai trò |
| --- | --- |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS và react-pdf. Trang chủ ở `/`, không gian học tập ở `/workspace/[id]`, bộ ôn tập được chia sẻ ở `/pack/[id]`. |
| Backend | FastAPI trong `backend/app/main.py`. Xử lý upload, tài liệu và PDF, hỏi đáp, Vision và bộ ôn tập. PDF mẫu nằm trong `backend/assets/`. |
| Phân tích PDF | `backend/app/parser/pdf_parser.py` kiểm tra định dạng, kích thước và số trang, trích xuất văn bản và mục lục, chuẩn hóa từ khóa tiếng Việt, đánh dấu trang ít chữ hoặc có hình ảnh. PDF được nhận diện bằng SHA-256. |
| Trích dẫn | `backend/app/retrieval/highlighter.py` xác định tọa độ vùng tô sáng theo đoạn khớp chính xác, khối văn bản gần khớp hoặc toàn trang. `PdfViewer.tsx` hiển thị vùng tô sáng trên PDF. |
| Lưu trữ | `WalkingSkeletonRepository` giữ metadata và bộ ôn tập trong RAM. PDF nằm trong bộ nhớ đệm LRU trên đĩa. `supabase/migrations/001_init.sql` mô tả schema dự kiến cho tài liệu, đoạn văn bản, bộ ôn tập và bộ đếm hạn mức. |

## Đã triển khai

- Tải PDF tối đa 25 MB và 150 trang, dùng lại tài liệu trùng nội dung và phân tích PDF cục bộ mà không gọi AI. Có bài giảng mẫu về hạ gradient để thử ngay.
- Hỏi đáp theo từ khóa trong tài liệu, với chế độ trả lời trực tiếp và gợi mở kiểu Socrates. Khi không tìm được đoạn khớp, hệ thống báo rõ và bỏ trích dẫn.
- Tạo bộ ôn tập theo phạm vi tối đa 40 trang. Liên kết chia sẻ mở bộ ôn tập chỉ đọc và cho phép xem PDF nguồn. Có xuất thẻ CSV cho Anki, tải tóm tắt Markdown và in.
- Hai ngôn ngữ **Tiếng Việt** và **English** cho trang chủ, không gian học tập, trình xem PDF, trang chia sẻ, hộp thoại khóa API, trạng thái tải và lỗi hiển thị. Từ điển có kiểu dữ liệu chung ở `frontend/src/lib/messages.ts`. Bộ điều khiển dùng chung ở `frontend/src/components/Preferences.tsx`.
- Giao diện **Sáng** và **Tối** dùng chung các biến màu trong `frontend/src/app/globals.css`. Trình xem giữ màu gốc của trang PDF. Bản in dùng chữ tối trên nền sáng.
- Mặc định là **Tiếng Việt** và **Sáng**. Hai tùy chọn lưu bằng cookie `syllokite_locale` và `syllokite_theme`. Next.js đọc các cookie khi kết xuất trang để áp dụng ngay khi tải lại hoặc mở liên kết trên cùng trình duyệt. Lựa chọn ngôn ngữ cũng cập nhật thuộc tính `lang` và metadata.
- Frontend gửi `Accept-Language: vi` hoặc `en` khi hỏi đáp, tạo bộ ôn tập và mở trang chia sẻ. Backend định nghĩa mẫu nội dung song ngữ trong `backend/app/study_tools/localization.py`. Bộ ôn tập mới được lưu và tra bộ nhớ đệm theo ngôn ngữ đã chọn lúc tạo. Bộ mẫu có hai bản nội dung trên cùng một URL.
- Câu chữ của giao diện đổi ngay khi chọn ngôn ngữ. Tên tài liệu, nội dung PDF, trích dẫn nguyên văn, lịch sử hỏi đáp và các bộ ôn tập người dùng đã tạo giữ nội dung gốc. Bộ mẫu cập nhật theo ngôn ngữ người xem. Quy tắc tìm kiếm hiện tại dựa vào từ khóa, nên với PDF khác ngôn ngữ, hãy dùng thuật ngữ có trong tài liệu. Hai câu hỏi gợi ý tiếng Việt của bài mẫu có bộ từ khóa đối chiếu riêng.

## Chạy và kiểm tra tại máy

- Backend từ thư mục `backend/`: cài `requirements.txt` vào môi trường ảo rồi chạy `python -m uvicorn app.main:app --reload --port 8000`. Kiểm thử bằng `python -m pytest -q`. Trên Windows có thể dùng trực tiếp `./.venv/Scripts/python.exe`.
- Frontend từ thư mục `frontend/`: chạy `npm install` rồi `npm run dev`. Mở `http://localhost:3000`. Lệnh kiểm tra là `npm run lint` và `npm run build`.
- Mẫu biến môi trường nằm trong `backend/.env.example` và `frontend/.env.example`. Luồng cục bộ và bài mẫu chạy được khi chưa có khóa Gemini hoặc Supabase. Hai Dockerfile đã có trong từng thư mục ứng dụng. Tình trạng triển khai từ xa chưa được kiểm tra trong đợt này.

### Kết quả kiểm tra ngày 21/12/2026

- Backend vượt qua 7 kiểm thử. Hai kiểm thử mới xác nhận bộ nhớ đệm tách theo ngôn ngữ và bản dịch bộ mẫu giữ nguyên nguồn trích dẫn.
- Frontend vượt qua ESLint, kiểm tra kiểu TypeScript và build production.
- Trên Chrome với bản build cục bộ, đã kiểm tra đổi ngôn ngữ và giao diện, lưu lựa chọn qua tải lại, metadata, hộp thoại khóa API, hỏi đáp và trích dẫn trong PDF, tạo bộ ôn tập, lật thẻ, trang chia sẻ và bản xem PDF nguồn. Ở khung rộng 390 px, đã kiểm tra chuyển thẻ hỏi đáp, ôn tập, PDF và thông báo khi chọn tệp sai định dạng.

## Phần còn lại của lộ trình

- Kết nối Gemini cho tổng hợp câu trả lời, gợi mở theo ngữ cảnh, sinh nội dung ôn tập và phân tích ảnh theo yêu cầu. Thiết lập BYOK hiện lưu khóa cho thẻ trình duyệt. Endpoint Vision chỉ trả dữ liệu có sẵn của bài mẫu hoặc trạng thái chưa hỗ trợ.
- Nối Supabase PostgreSQL và Object Storage. Dữ liệu upload và bộ ôn tập của người dùng hiện mất khi tiến trình backend khởi động lại. PDF bị đẩy khỏi cache chưa có nguồn lưu trữ để tải lại.
- Nối PostgreSQL FTS và truy xuất thích ứng theo độ dài tài liệu, thực thi hạn mức sử dụng và xác minh cấu hình triển khai. README và các tài liệu đặc tả có mô tả kiến trúc mục tiêu, bao gồm các phần đang chờ triển khai này.
- Roadmap v2 đề cập pgvector, không gian học tập nhiều tài liệu và công cụ lập kế hoạch học tập. Đây là phần mở rộng sau lõi v1.
