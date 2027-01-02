from __future__ import annotations

import json
from types import SimpleNamespace
from uuid import uuid4

import pymupdf
from fastapi.testclient import TestClient

from app.services import insights as insights_service
from app.services import study_ai
from tests.test_folder_chat import _make_test_app


def test_folder_study_auth_ownership_and_doc_count_limits(tmp_path) -> None:
    test_app, backend, owner, other, current_user = _make_test_app(tmp_path, gemini_api_key="")
    folder = backend.seed_folder(user_id=owner.id, name="Web Programming")
    other_folder = backend.seed_folder(user_id=owner.id, name="Other Subject")

    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lecture 1 - HTML.pdf",
        pages=["Semantic HTML tags include header, nav, main, article, and footer."],
    )
    outside_doc = backend.seed_document(
        user_id=owner.id,
        folder_id=other_folder["id"],
        title="Outside.pdf",
        pages=["Unrelated folder content."],
    )

    with TestClient(test_app) as client:
        # Unauthenticated -> 401
        current_user[0] = None
        assert client.post(f"/api/folders/{folder['id']}/summary", json={}).status_code == 401

        # Other user -> 404
        current_user[0] = other
        assert client.post(f"/api/folders/{folder['id']}/summary", json={}).status_code == 404

        # Owner with only 1 document in folder -> 400 min_two_documents
        current_user[0] = owner
        res_one = client.post(
            f"/api/folders/{folder['id']}/summary",
            json={"document_ids": [doc1["id"]]},
        )
        assert res_one.status_code == 400
        assert res_one.json()["code"] == "min_two_documents"

        # Passing 1 folder doc + 1 outside-folder doc -> filtered down to 1 -> 400 min_two_documents
        res_outside = client.post(
            f"/api/folders/{folder['id']}/mindmap",
            json={"document_ids": [doc1["id"], outside_doc["id"]]},
        )
        assert res_outside.status_code == 400
        assert res_outside.json()["code"] == "min_two_documents"

        # More than 8 documents -> 400 too_many_documents
        nine_ids = [str(uuid4()) for _ in range(9)]
        res_nine = client.post(
            f"/api/folders/{folder['id']}/study-pack",
            json={"document_ids": nine_ids},
        )
        assert res_nine.status_code == 400
        assert res_nine.json()["code"] == "too_many_documents"


def test_folder_study_endpoints_gemini_success_and_zero_pymupdf(tmp_path, monkeypatch) -> None:
    def _forbid_pymupdf_open(*_args, **_kwargs):
        raise AssertionError("pymupdf.open must NOT be called during folder multi-doc study!")

    monkeypatch.setattr(pymupdf, "open", _forbid_pymupdf_open)
    monkeypatch.setattr(study_ai.random, "shuffle", lambda items: items.reverse())

    seen_calls: list[tuple[str, str | None]] = []

    class FakeStudyModels:
        def generate_content(self, *, model, contents, config):
            mime = getattr(config, "response_mime_type", None)
            seen_calls.append((model, mime))
            if "synthesized Markdown summary" in contents:
                return SimpleNamespace(
                    text=(
                        "## Tổng hợp Web Platform\n\n"
                        "- **HTML ngữ nghĩa** giúp cấu trúc tài liệu rõ ràng [1 · tr. 1].\n"
                        "- **CSS Flexbox** bố trí layout linh hoạt [2 · tr. 1]."
                    )
                )
            if "concept mindmap" in contents:
                return SimpleNamespace(
                    text=json.dumps(
                        {
                            "label": "Web Programming",
                            "doc_index": None,
                            "page": None,
                            "children": [
                                {
                                    "label": "HTML5 Semantics",
                                    "doc_index": 1,
                                    "page": 1,
                                    "children": [
                                        {
                                            "label": "Article and Header",
                                            "doc_index": 1,
                                            "page": 2,
                                            "children": [],
                                        }
                                    ],
                                },
                                {
                                    "label": "CSS3 Layout",
                                    "doc_index": 2,
                                    "page": 1,
                                    "children": [],
                                },
                            ],
                        },
                        ensure_ascii=False,
                    )
                )
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "title": "Bộ ôn tập Web Platform",
                        "summary": "## Tóm tắt\n- Kết hợp HTML5 [1 · tr. 1] và CSS3 [2 · tr. 1].",
                        "flashcards": [
                            {
                                "q": "Thẻ ngữ nghĩa HTML5 dùng để làm gì?",
                                "a": "Mô tả ý nghĩa nội dung thay vì chỉ hình thức hiển thị.",
                                "doc_index": 1,
                                "page": 1,
                                "quote": "Semantic HTML describes meaning rather than visual styling",
                            },
                            {
                                "q": "Flexbox tối ưu cho bố cục mấy chiều?",
                                "a": "Bố cục một chiều theo hàng hoặc cột.",
                                "doc_index": 2,
                                "page": 1,
                                "quote": "CSS Flexbox arranges items along a single axis",
                            },
                        ],
                        "quizzes": [
                            {
                                "question": "Đâu là mục tiêu chính của HTML ngữ nghĩa?",
                                "options": [
                                    "Mô tả ý nghĩa cấu trúc tài liệu",
                                    "Thay thế hoàn toàn JavaScript",
                                    "Tăng kích thước file ảnh",
                                    "Ẩn toàn bộ nội dung với trình đọc màn hình",
                                ],
                                "answer_idx": 0,
                                "explanation": "HTML ngữ nghĩa giúp trình duyệt và công cụ hỗ trợ hiểu cấu trúc.",
                                "doc_index": 1,
                                "page": 1,
                                "quote": "Semantic HTML describes meaning rather than visual styling",
                            }
                        ],
                    },
                    ensure_ascii=False,
                )
            )

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            self.models = FakeStudyModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    test_app, backend, owner, _other, _current_user = _make_test_app(
        tmp_path,
        gemini_api_key="server-key",
    )
    folder = backend.seed_folder(user_id=owner.id, name="Web Programming")
    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="L1 - HTML5.pdf",
        pages=[
            "Semantic HTML describes meaning rather than visual styling on web pages.",
            "Use header, nav, main, article, and footer elements properly.",
        ],
    )
    doc2 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="L2 - CSS3.pdf",
        pages=[
            "CSS Flexbox arranges items along a single axis with justify-content and align-items.",
            "CSS Grid enables two-dimensional layouts with rows and columns.",
        ],
    )
    selected = [doc1["id"], doc2["id"]]

    with TestClient(test_app) as client:
        # 1. Summary
        s_res = client.post(
            f"/api/folders/{folder['id']}/summary",
            json={"document_ids": selected},
            headers={"Accept-Language": "vi"},
        )
        assert s_res.status_code == 200
        s_body = s_res.json()
        assert s_body["ai_fallback"] is False
        assert s_body["fallback_reason"] is None
        assert s_body["used_document_ids"] == selected
        assert len(s_body["sources"]) == 2
        assert s_body["sources"][0]["index"] == 1
        assert s_body["sources"][1]["document_id"] == doc2["id"]
        assert "[1 · tr. 1]" in s_body["summary_md"]

        # 2. Mindmap
        m_res = client.post(
            f"/api/folders/{folder['id']}/mindmap",
            json={"document_ids": selected},
            headers={"Accept-Language": "vi"},
        )
        assert m_res.status_code == 200
        m_body = m_res.json()
        assert m_body["ai_fallback"] is False
        assert m_body["used_document_ids"] == selected
        first_branch = m_body["root"]["children"][0]
        assert first_branch["document_id"] == doc1["id"]
        assert first_branch["document_title"] == "L1 - HTML5.pdf"
        assert first_branch["page"] == 1
        assert first_branch["children"][0]["page"] == 2

        # 3. Study Pack
        p_res = client.post(
            f"/api/folders/{folder['id']}/study-pack",
            json={"document_ids": selected},
            headers={"Accept-Language": "vi"},
        )
        assert p_res.status_code == 200
        p_body = p_res.json()
        assert p_body["ai_fallback"] is False
        assert p_body["title"] == "Bộ ôn tập Web Platform"
        assert len(p_body["flashcards"]) == 2
        assert p_body["flashcards"][1]["citation"]["document_id"] == doc2["id"]
        assert len(p_body["quizzes"]) == 1
        # Because shuffle reversed the list, answer_idx moved from 0 to 3 while preserving exact answer
        quiz = p_body["quizzes"][0]
        assert quiz["answer_idx"] == 3
        assert quiz["options"][quiz["answer_idx"]] == "Mô tả ý nghĩa cấu trúc tài liệu"
        assert quiz["citation"]["document_id"] == doc1["id"]

        # Mindmap & Study Pack explicitly requested response_mime_type="application/json"
        assert seen_calls[1][1] == "application/json"
        assert seen_calls[2][1] == "application/json"
        # Server key recorded 3 quota increments
        assert any(row["count"] == 3 for key, row in backend.usage_counters.items() if key.startswith("ai:rpd:"))


def test_folder_study_offline_fallbacks_and_byok_bypass(tmp_path) -> None:
    test_app, backend, owner, _other, _current_user = _make_test_app(
        tmp_path,
        gemini_api_key="",
    )
    folder = backend.seed_folder(user_id=owner.id, name="ML Fundamentals")
    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Gradient Descent.pdf",
        pages=["Gradient descent updates parameters iteratively opposite the gradient direction."],
    )
    doc2 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Regularization.pdf",
        pages=["L2 regularization penalizes large weights to reduce variance and overfitting."],
    )
    selected = [doc1["id"], doc2["id"]]

    with TestClient(test_app) as client:
        s_res = client.post(
            f"/api/folders/{folder['id']}/summary",
            json={"document_ids": selected},
            headers={"Accept-Language": "vi"},
        )
        assert s_res.status_code == 200
        s_body = s_res.json()
        assert s_body["ai_fallback"] is True
        assert s_body["fallback_reason"]
        assert "[1 · tr. 1]" in s_body["summary_md"]
        assert "[2 · tr. 1]" in s_body["summary_md"]

        m_res = client.post(
            f"/api/folders/{folder['id']}/mindmap",
            json={"document_ids": selected},
            headers={"Accept-Language": "en"},
        )
        assert m_res.status_code == 200
        m_body = m_res.json()
        assert m_body["ai_fallback"] is True
        assert len(m_body["root"]["children"]) == 2
        assert m_body["root"]["children"][0]["document_id"] == doc1["id"]

        p_res = client.post(
            f"/api/folders/{folder['id']}/study-pack",
            json={"document_ids": selected},
            headers={"Accept-Language": "en"},
        )
        assert p_res.status_code == 200
        p_body = p_res.json()
        assert p_body["ai_fallback"] is True
        assert len(p_body["flashcards"]) >= 2
        assert len(p_body["quizzes"]) >= 1
        assert p_body["flashcards"][0]["citation"]["document_id"] == doc1["id"]
        assert 0 <= p_body["quizzes"][0]["answer_idx"] < len(p_body["quizzes"][0]["options"])


def test_folder_study_pack_independent_targets_3_types_and_exam_attempt(tmp_path) -> None:
    test_app, backend, owner, _other, _current_user = _make_test_app(
        tmp_path,
        gemini_api_key="",
    )
    folder = backend.seed_folder(user_id=owner.id, name="Database Systems")
    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lecture 1 - SQL.pdf",
        pages=[
            "Primary keys uniquely identify every row inside a relational table.",
            "Foreign keys enforce referential integrity between related tables.",
        ],
    )
    doc2 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lecture 2 - Indexing.pdf",
        pages=[
            "B-tree indexes accelerate range queries and equality lookups on sorted keys.",
            "ACID transactions guarantee atomicity, consistency, isolation, and durability.",
        ],
    )
    selected = [doc1["id"], doc2["id"]]

    with TestClient(test_app) as client:
        # Independent flashcards only
        fc_res = client.post(
            f"/api/folders/{folder['id']}/study-pack",
            json={
                "document_ids": selected,
                "target": "flashcards",
                "flashcard_count": 5,
            },
            headers={"Accept-Language": "vi"},
        )
        assert fc_res.status_code == 200
        fc_body = fc_res.json()
        assert len(fc_body["flashcards"]) == 4
        assert fc_body["quizzes"] == []

        # Independent questions only with 3 types
        q_res = client.post(
            f"/api/folders/{folder['id']}/study-pack",
            json={
                "document_ids": selected,
                "target": "questions",
                "question_count": 5,
                "question_types": ["single", "multiple", "short"],
            },
            headers={"Accept-Language": "vi"},
        )
        assert q_res.status_code == 200
        q_body = q_res.json()
        assert q_body["flashcards"] == []
        assert len(q_body["quizzes"]) == 4
        assert {q["type"] for q in q_body["quizzes"]} == {"single", "multiple", "short"}

        # Record 2 folder exam attempts -> reuses 1 single lightweight anchor row in study_packs
        ex1 = client.post(
            f"/api/folders/{folder['id']}/exam-attempts",
            json={
                "document_ids": selected,
                "mode": "flashcards_exam",
                "score": 4,
                "total_questions": 4,
            },
            headers={"Accept-Language": "vi"},
        )
        assert ex1.status_code == 201
        assert ex1.json()["score"] == 4
        assert "Database Systems" in ex1.json()["study_packs"]["title"]

        ex2 = client.post(
            f"/api/folders/{folder['id']}/exam-attempts",
            json={
                "document_ids": selected,
                "mode": "questions",
                "score": 3,
                "total_questions": 4,
            },
            headers={"Accept-Language": "vi"},
        )
        assert ex2.status_code == 201
        assert len(backend.study_packs) == 1
        assert backend.study_packs[0]["start_page"] == 0
        assert len(backend.quiz_attempts) == 2
