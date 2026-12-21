from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class StudyLanguage:
    locale: str
    page: str
    citation_prefix: str
    summary: str
    no_text: str
    flashcard_question: str
    quiz_question: str
    appendix_only: str
    not_covered: str
    explanation: str
    no_match: str
    direct_reply: str
    socratic_reply: str


ENGLISH = StudyLanguage(
    locale="en",
    page="Page {page}",
    citation_prefix="p.",
    summary="Summary",
    no_text="No text could be extracted from the selected pages.",
    flashcard_question="What key concept is introduced on page {page}?",
    quiz_question="Which page contains this passage? “{quote}”",
    appendix_only="Appendix only",
    not_covered="Not covered in this range",
    explanation="This passage appears on page {page}.",
    no_match="No matching passage was found in {title}. Try using a term that appears in the PDF.",
    direct_reply="From {title} {citation}: {excerpt}",
    socratic_reply=(
        "Consider this excerpt {citation}: “{quote}”\n\n"
        "Which idea in the excerpt is most relevant to your question? How would you explain the connection?"
    ),
)

VIETNAMESE = StudyLanguage(
    locale="vi",
    page="Trang {page}",
    citation_prefix="tr.",
    summary="Tóm tắt",
    no_text="Không trích xuất được văn bản từ các trang đã chọn.",
    flashcard_question="Trang {page} giới thiệu khái niệm chính nào?",
    quiz_question="Đoạn trích sau nằm ở trang nào? “{quote}”",
    appendix_only="Chỉ có trong phụ lục",
    not_covered="Không có trong phạm vi đã chọn",
    explanation="Đoạn trích này nằm ở trang {page}.",
    no_match="Không tìm thấy đoạn phù hợp trong {title}. Hãy thử dùng một thuật ngữ có trong PDF.",
    direct_reply="Trích từ {title} {citation}: {excerpt}",
    socratic_reply=(
        "Hãy đọc đoạn trích {citation}: “{quote}”\n\n"
        "Ý nào trong đoạn trích liên quan nhất đến câu hỏi của bạn? Bạn sẽ giải thích mối liên hệ đó thế nào?"
    ),
)

VIETNAMESE_SAMPLE_QUERIES = {
    "ha gradient cap nhat nhung gi": "gradient descent updates parameters",
    "dieu gi xay ra neu toc do hoc qua lon": "learning rate step size convergence",
}


def study_language(accept_language: str) -> StudyLanguage:
    preferred = accept_language.partition(",")[0].partition(";")[0].strip().lower()
    return VIETNAMESE if preferred.split("-")[0] == "vi" else ENGLISH


def vietnamese_sample_content(
    flashcards: list[dict[str, Any]], quizzes: list[dict[str, Any]]
) -> dict:
    card_text = [
        (
            "Phương pháp hạ gradient cập nhật tham số mô hình theo hướng nào?",
            "Theo hướng ngược với gradient của hàm mất mát để giảm giá trị của hàm.",
        ),
        (
            "Tốc độ học (alpha) kiểm soát đại lượng nào?",
            "Nó kiểm soát độ lớn của bước cập nhật tham số.",
        ),
        (
            "Biểu đồ hàm mất mát lồi ở trang 3 minh họa điều gì?",
            "Các bước lặp đi xuống trên bề mặt hàm mất mát và tiến dần về điểm cực tiểu.",
        ),
    ]
    quiz_text = [
        {
            "question": "Điều gì thường xảy ra khi đặt tốc độ học quá lớn?",
            "options": [
                "Thuật toán tối ưu tìm ngay điểm cực tiểu toàn cục",
                "Các bước cập nhật vượt quá điểm cực tiểu và giá trị hàm mất mát có thể phân kỳ",
                "Gradient tự động bằng 0",
                "Quá trình huấn luyện bỏ qua bước lan truyền ngược",
            ],
            "explanation": "Bước cập nhật quá lớn có thể đưa tham số vượt qua điểm cực tiểu và khiến quá trình lặp dao động hoặc phân kỳ.",
        },
        {
            "question": "Vì sao phương pháp hạ gradient di chuyển ngược hướng gradient?",
            "options": [
                "Gradient chỉ hướng tăng nhanh nhất, còn hướng ngược lại là hướng giảm nhanh nhất",
                "Gradient luôn âm đối với hàm lồi",
                "Tham số phải luôn dương",
                "Hướng đó làm tăng giá trị hàm mất mát đến cực đại",
            ],
            "explanation": "Xét tại vị trí hiện tại, hướng ngược gradient làm giá trị hàm mất mát giảm nhanh nhất trên mỗi đơn vị dịch chuyển.",
        },
    ]
    return {
        "title": "CS229, bài giảng 1 — Kiến thức cơ bản về tối ưu hóa",
        "summary_md": (
            "## Nội dung chính\n\n"
            "- **Hạ gradient `[tr. 1]`:** Thuật toán lặp cập nhật tham số mô hình theo hướng ngược với gradient của hàm mất mát.\n"
            "- **Tốc độ học và sự hội tụ `[tr. 2]`:** Chọn bước cập nhật phù hợp giúp quá trình lặp hội tụ và tránh phân kỳ.\n"
            "- **Bề mặt hàm mất mát `[tr. 3]`:** Hình minh họa cho thấy các bước cập nhật đi xuống trên bề mặt lồi về phía điểm cực tiểu."
        ),
        "flashcards": [
            {**card, "q": question, "a": answer}
            for card, (question, answer) in zip(flashcards, card_text, strict=True)
        ],
        "quizzes": [
            {**quiz, **localized}
            for quiz, localized in zip(quizzes, quiz_text, strict=True)
        ],
    }
