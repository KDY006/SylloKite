from __future__ import annotations

import json
import logging
from types import SimpleNamespace
from uuid import uuid4

import pymupdf
from fastapi.testclient import TestClient

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.services import insights as insights_service
from app.services import study_ai
from app.storage.cloud import cloud_for
from tests.test_walking_skeleton import InMemoryCloud


def _make_pdf_bytes(pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page(width=595, height=842)
        if text:
            page.insert_text((72, 90), text, fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


def _build_client(tmp_path, monkeypatch, *, gemini_api_key: str = ""):
    repo = InMemoryCloud(tmp_path)
    owner = Account(str(uuid4()), "student@example.test", "test-session")
    test_app = api.create_app(
        Settings(
            _env_file=None,
            supabase_url="https://example.test",
            supabase_service_role_key="test",
            pdf_ticket_secret="a-test-secret-that-is-more-than-32-characters",
            gemini_api_key=gemini_api_key,
        )
    )
    test_app.dependency_overrides[optional_account] = lambda: owner
    test_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)
    return test_app, repo, owner


def test_default_gemini_model_and_free_tier_cache_cap() -> None:
    cfg = Settings(_env_file=None)
    assert cfg.gemini_model_fast == "gemini-3.5-flash-lite"
    assert cfg.gemini_model_fallback == "gemini-3.1-flash-lite"
    assert cfg.ai_quota_rpd_limit == 500
    assert cfg.ai_quota_rpm_limit == 15
    assert cfg.pdf_cache_max_mb == 50


def test_locate_citation_opens_pdf_once_per_study_pack_generation(tmp_path, monkeypatch) -> None:
    open_calls = 0
    real_open = pymupdf.open

    def counting_open(*args, **kwargs):
        nonlocal open_calls
        open_calls += 1
        return real_open(*args, **kwargs)

    pdf_bytes = _make_pdf_bytes(
        [
            "Gradient descent minimizes objective functions iteratively along negative gradients.",
            "Learning rate controls step size and prevents divergence on convex valleys.",
            "Stochastic gradient descent samples mini-batches for faster updates.",
            "Regularization prevents overfitting by penalizing large parameter norms.",
        ]
    )
    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="")

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("opt.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        monkeypatch.setattr(study_ai.pymupdf, "open", counting_open)
        resp = client.post(
            "/api/study-packs/generate",
            json={"document_id": doc_id, "start_page": 1, "end_page": 4},
        )
        assert resp.status_code == 200
        assert len(resp.json()["flashcards"]) == 4
        assert open_calls == 1


def test_server_key_rate_limit_blocks_spam_and_byok_bypasses(tmp_path, monkeypatch) -> None:
    repo = InMemoryCloud(tmp_path)
    owner = Account(str(uuid4()), "student@example.test", "test-session")
    test_app = api.create_app(
        Settings(
            _env_file=None,
            supabase_url="https://example.test",
            supabase_service_role_key="test",
            pdf_ticket_secret="a-test-secret-that-is-more-than-32-characters",
            gemini_api_key="",
            rate_limit_chat_per_hour=2,
            rate_limit_pack_per_hour=1,
            rate_limit_insights_per_hour=1,
        )
    )
    test_app.dependency_overrides[optional_account] = lambda: owner
    test_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)

    pdf_bytes = _make_pdf_bytes(
        ["Gradient descent minimizes objective functions iteratively along negative gradients."]
    )
    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("cs229.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        # Chat allows 2 server-key requests, 3rd returns 429 rate_limited
        for _ in range(2):
            assert (
                client.post(
                    "/api/chat",
                    json={"document_id": doc_id, "question": "What is gradient descent?"},
                ).status_code
                == 200
            )
        blocked = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "One more question"},
        )
        assert blocked.status_code == 429
        assert blocked.json()["code"] == "rate_limited"
        assert int(blocked.headers["retry-after"]) >= 1

        # Supplying BYOK key bypasses server-key limit cleanly
        byok_ok = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "BYOK question"},
            headers={"X-Gemini-Api-Key": "user-own-key"},
        )
        assert byok_ok.status_code == 200

        # Study pack: 1st succeeds, cached hit does not count, regenerate=True triggers 429
        assert (
            client.post(
                "/api/study-packs/generate",
                json={"document_id": doc_id, "start_page": 1, "end_page": 1},
            ).status_code
            == 200
        )
        cached_hit = client.post(
            "/api/study-packs/generate",
            json={"document_id": doc_id, "start_page": 1, "end_page": 1},
        )
        assert cached_hit.status_code == 200
        assert cached_hit.json()["cached"] is True

        regen_blocked = client.post(
            "/api/study-packs/generate",
            json={"document_id": doc_id, "start_page": 1, "end_page": 1, "regenerate": True},
        )
        assert regen_blocked.status_code == 429
        assert regen_blocked.json()["code"] == "rate_limited"


def test_chat_uses_gemini_for_cross_lingual_and_byok_with_exact_highlight(tmp_path, monkeypatch) -> None:
    captured: list[dict] = []

    class FakeModels:
        def generate_content(self, *, model, contents, config):
            captured.append(
                {
                    "model": model,
                    "contents": contents,
                    "system_instruction": getattr(config, "system_instruction", None),
                    "temperature": getattr(config, "temperature", None),
                }
            )
            payload = {
                "answer": "Hạ gradient cập nhật tham số ngược hướng gradient để giảm hàm mất mát [tr. 1].",
                "citations": [
                    {
                        "page": 1,
                        "quote": "Gradient descent minimizes objective functions iteratively along negative gradients",
                    }
                ],
            }
            return SimpleNamespace(text=json.dumps(payload, ensure_ascii=False))

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            captured.append({"api_key": api_key})
            self.models = FakeModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="")
    pdf_bytes = _make_pdf_bytes(
        [
            "Gradient descent minimizes objective functions iteratively along negative gradients.",
            "Adaptive step sizes prevent divergence on steep convex optimization valleys.",
        ]
    )

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("cs229.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        resp = client.post(
            "/api/chat",
            json={
                "document_id": doc_id,
                "question": "Hãy giải thích hạ gradient hoạt động như thế nào?",
            },
            headers={"Accept-Language": "vi", "X-Gemini-Api-Key": "byok-secret-key"},
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["ai_fallback"] is False
        assert "mode" not in body
        assert "Hạ gradient" in body["answer"]
        assert len(body["citations"]) == 1
        assert body["citations"][0]["page"] == 1
        assert body["citations"][0]["match_level"] == "exact"
        assert len(body["citations"][0]["rects"]) >= 1

    assert captured[0]["api_key"] == "byok-secret-key"
    assert captured[1]["model"] == "gemini-3.5-flash-lite"
    assert captured[1]["temperature"] is None
    assert "ANSWER-FIRST" in (captured[1]["system_instruction"] or "")
    assert "IEEE CITATION RULES" in (captured[1]["system_instruction"] or "")
    assert "[Page 1]" in captured[1]["contents"]


def test_study_pack_uses_gemini_with_4_to_6_cards_and_shuffled_quizzes(tmp_path, monkeypatch) -> None:
    def fake_shuffle(items):
        # Deterministically rotate so index 0 moves to index 2 to verify answer_idx tracking
        items.append(items.pop(0))
        items.append(items.pop(0))

    monkeypatch.setattr(study_ai.random, "shuffle", fake_shuffle)

    class FakeModels:
        def generate_content(self, *, model, contents, config):
            payload = {
                "summary_md": "## Summary (1–2)\n\n- **Gradient descent [p. 1]:** Moves opposite to the gradient.",
                "flashcards": [
                    {
                        "q": f"Concept question {i}?",
                        "a": f"Grounded answer {i}.",
                        "page": 1 if i % 2 == 1 else 2,
                        "quote": (
                            "Gradient descent minimizes objective functions iteratively"
                            if i % 2 == 1
                            else "Adaptive step sizes prevent divergence on steep"
                        ),
                    }
                    for i in range(1, 6)
                ],
                "quizzes": [
                    {
                        "question": f"Why does concept {i} work?",
                        "options": ["Correct explanation", "Distractor B", "Distractor C", "Distractor D"],
                        "answer_idx": 0,
                        "explanation": "Grounded on page 1.",
                        "page": 1,
                        "quote": "Gradient descent minimizes objective functions iteratively",
                    }
                    for i in range(1, 5)
                ],
            }
            return SimpleNamespace(text=json.dumps(payload))

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            self.models = FakeModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="server-gemini-key")
    pdf_bytes = _make_pdf_bytes(
        [
            "Gradient descent minimizes objective functions iteratively along negative gradients.",
            "Adaptive step sizes prevent divergence on steep convex optimization valleys.",
        ]
    )

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("cs229.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        resp = client.post(
            "/api/study-packs/generate",
            json={"document_id": doc_id, "start_page": 1, "end_page": 2},
        )
        assert resp.status_code == 200
        pack = resp.json()
        assert pack["ai_fallback"] is False
        assert 4 <= len(pack["flashcards"]) <= 6
        assert 4 <= len(pack["quizzes"]) <= 5
        assert pack["flashcards"][0]["citation"]["match_level"] == "exact"
        for q in pack["quizzes"]:
            assert q["answer_idx"] == 2
            assert q["options"][q["answer_idx"]] == "Correct explanation"


def test_gemini_error_logs_warning_and_falls_back_safely(tmp_path, monkeypatch, caplog) -> None:
    class FailingModels:
        def generate_content(self, *, model, contents, config):
            raise RuntimeError("404 NOT_FOUND: model unavailable for secret-key-123")

    class FailingClient:
        def __init__(self, api_key: str) -> None:
            self.models = FailingModels()

    monkeypatch.setattr(insights_service.genai, "Client", FailingClient)

    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="secret-key-123")
    pdf_bytes = _make_pdf_bytes(
        ["Gradient descent minimizes objective functions iteratively along negative gradients."]
    )

    with caplog.at_level(logging.WARNING), TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("cs229.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        resp = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "What minimizes objective functions?"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["ai_fallback"] is True
        assert isinstance(data["fallback_reason"], str) and "404" in data["fallback_reason"]
        assert len(data["citations"]) == 1

    warn_text = "\n".join(rec.getMessage() for rec in caplog.records)
    assert "gemini-3.5-flash-lite" in warn_text
    assert "RuntimeError" in warn_text
    assert "secret-key-123" not in warn_text


def test_503_auto_fallback_and_delayed_retry_with_ieee_prompt(tmp_path, monkeypatch) -> None:
    seen_models: list[str] = []
    sleeps: list[float] = []
    monkeypatch.setattr(insights_service.time, "sleep", lambda sec: sleeps.append(sec))

    # Scenario 1: Primary 503 -> Fallback succeeds immediately (0 sleep)
    class FallbackSucceedsModels:
        def generate_content(self, *, model, contents, config):
            seen_models.append(model)
            if model == "gemini-3.5-flash-lite":
                raise RuntimeError("503 UNAVAILABLE: This model is currently experiencing high demand.")
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "answer": "HTML ngữ nghĩa dùng thẻ mô tả ý nghĩa nội dung [1].",
                        "citations": [
                            {
                                "page": 1,
                                "quote": "Write HTML that describes meaning not appearance",
                            }
                        ],
                    },
                    ensure_ascii=False,
                )
            )

    class Client1:
        def __init__(self, api_key: str) -> None:
            self.models = FallbackSucceedsModels()

    monkeypatch.setattr(insights_service.genai, "Client", Client1)

    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="server-key")
    pdf_bytes = _make_pdf_bytes(["Write HTML that describes meaning not appearance on modern web pages."])

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("web.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        res = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "Giải thích câu trên trang 1"},
            headers={"Accept-Language": "vi"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["ai_fallback"] is False
        assert body["fallback_reason"] is None
        assert "[1]" in body["answer"]
        assert seen_models == ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
        assert sleeps == []

        # Scenario 2: Both primary & fallback hit 503 -> sleeps 1s -> final retry fails -> returns fallback_reason with 503
        seen_models.clear()

        class Always503Models:
            def generate_content(self, *, model, contents, config):
                seen_models.append(model)
                raise RuntimeError("503 UNAVAILABLE: overloaded")

        class Client2:
            def __init__(self, api_key: str) -> None:
                self.models = Always503Models()

        monkeypatch.setattr(insights_service.genai, "Client", Client2)

        res2 = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "Write HTML meaning"},
            headers={"Accept-Language": "vi"},
        )
        assert res2.status_code == 200
        body2 = res2.json()
        assert body2["ai_fallback"] is True
        assert body2["fallback_reason"] and "503" in body2["fallback_reason"]
        assert seen_models == [
            "gemini-3.5-flash-lite",
            "gemini-3.1-flash-lite",
            "gemini-3.1-flash-lite",
        ]
        assert sleeps == [1.0]


def test_parse_json_payload_handles_code_snippets_fences_and_unescaped_newlines() -> None:
    raw_with_unescaped_newline = (
        'Here is the result:\n```json\n'
        '{"answer": "Use <header> for semantics.\nExample: const x = \\"ok\\";", "citations": [{"page": 1, "quote": "HTML5 semantic tags"}]}\n'
        '```\nHope this helps!'
    )
    parsed = insights_service._parse_json_payload(raw_with_unescaped_newline)
    assert isinstance(parsed, dict)
    assert "<header>" in parsed["answer"]
    assert parsed["citations"][0]["page"] == 1


def test_chat_passes_response_mime_type_and_rescues_malformed_json_answer(tmp_path, monkeypatch) -> None:
    seen_mime_types: list[str | None] = []

    class BrokenJsonModels:
        def generate_content(self, *, model, contents, config):
            seen_mime_types.append(getattr(config, "response_mime_type", None))
            # Malformed JSON (broken escaping inside answer, truncated before closing brace)
            return SimpleNamespace(
                text='{"answer": "Thẻ `<article>` dùng cho nội dung độc lập như bài viết blog.\\nVí dụ: `<article><h2>Tiêu đề</h2></article>`", "citations": [{"page": 1, "quote": "broken'
            )

    class BrokenJsonClient:
        def __init__(self, api_key: str) -> None:
            self.models = BrokenJsonModels()

    monkeypatch.setattr(insights_service.genai, "Client", BrokenJsonClient)

    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="server-key")
    pdf_bytes = _make_pdf_bytes(["Semantic HTML elements such as article and header improve accessibility."])

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("html.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        res = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "Giải thích thẻ article"},
            headers={"Accept-Language": "vi"},
        )
        assert res.status_code == 200
        body = res.json()
        assert seen_mime_types == ["application/json"]
        assert body["ai_fallback"] is False
        assert body["fallback_reason"] is None
        assert "<article>" in body["answer"]
        assert body["citations"] == []


def test_fallback_chat_reply_recognizes_page_number_without_keyword_overlap(tmp_path, monkeypatch) -> None:
    test_app, _, _ = _build_client(tmp_path, monkeypatch, gemini_api_key="")
    pdf_bytes = _make_pdf_bytes(
        [
            "Introduction to CSS Flexbox layout containers.",
            "Backpropagation computes gradients via the chain rule across neural network layers.",
        ]
    )

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("notes.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        # Vietnamese page query with zero English keyword overlap
        res_vi = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "trang 2 nói về gì?"},
            headers={"Accept-Language": "vi"},
        )
        assert res_vi.status_code == 200
        body_vi = res_vi.json()
        assert body_vi["ai_fallback"] is True
        assert "Backpropagation" in body_vi["answer"]
        assert len(body_vi["citations"]) == 1
        assert body_vi["citations"][0]["page"] == 2

        # English page query with zero keyword overlap
        res_en = client.post(
            "/api/chat",
            json={"document_id": doc_id, "question": "What is on page 2?"},
            headers={"Accept-Language": "en"},
        )
        assert res_en.status_code == 200
        body_en = res_en.json()
        assert "Backpropagation" in body_en["answer"]
        assert body_en["citations"][0]["page"] == 2


def test_study_pack_independent_targets_merge_in_place_and_3_question_types(tmp_path, monkeypatch) -> None:
    test_app, repo, owner = _build_client(tmp_path, monkeypatch, gemini_api_key="")
    pdf_bytes = _make_pdf_bytes(
        [
            "Semantic HTML elements describe document meaning rather than visual style.",
            "CSS Flexbox aligns items along a primary axis with flexible spacing.",
            "JavaScript closures retain access to lexical scope after outer functions return.",
            "REST APIs expose stateless resources over standard HTTP methods.",
            "PostgreSQL Row Level Security isolates rows per authenticated user.",
        ]
    )

    with TestClient(test_app) as client:
        doc_id = client.post(
            "/api/documents/upload",
            files={"file": ("fullstack.pdf", pdf_bytes, "application/pdf")},
        ).json()["document_id"]

        # Step 1: Generate ONLY flashcards (target="flashcards")
        fc_res = client.post(
            "/api/study-packs/generate",
            json={
                "document_id": doc_id,
                "start_page": 1,
                "end_page": 5,
                "target": "flashcards",
                "flashcard_count": 5,
            },
            headers={"Accept-Language": "vi"},
        )
        assert fc_res.status_code == 200
        fc_pack = fc_res.json()
        assert len(fc_pack["flashcards"]) == 5
        assert fc_pack["quizzes"] == []
        pack_id = fc_pack["id"]

        # Step 2: Generate ONLY questions (target="questions", 3 types) -> merges into SAME pack row (0 DB bloat!)
        q_res = client.post(
            "/api/study-packs/generate",
            json={
                "document_id": doc_id,
                "start_page": 1,
                "end_page": 5,
                "target": "questions",
                "question_count": 5,
                "question_types": ["single", "multiple", "short"],
            },
            headers={"Accept-Language": "vi"},
        )
        assert q_res.status_code == 200
        merged_pack = q_res.json()
        assert merged_pack["id"] == pack_id
        assert len(merged_pack["flashcards"]) == 5
        assert len(merged_pack["quizzes"]) == 5
        assert {q["type"] for q in merged_pack["quizzes"]} == {"single", "multiple", "short"}
        doc_packs = [
            p for p in repo.account(owner.id).study_packs.values() if p.document_id == doc_id
        ]
        assert len(doc_packs) == 1

        # Step 3: Submit mixed 3-type answers to POST /api/packs/{pack_id}/quiz-attempts
        answers = []
        for q in merged_pack["quizzes"]:
            if q["type"] == "multiple":
                answers.append(q["answer_indices"])
            elif q["type"] == "short":
                answers.append(q["sample_answer"].upper() + "!")
            else:
                answers.append(q["answer_idx"])

        attempt_res = client.post(
            f"/api/packs/{pack_id}/quiz-attempts",
            json={"mode": "questions", "answers": answers},
        )
        assert attempt_res.status_code == 201
        assert attempt_res.json()["score"] == 5
        assert attempt_res.json()["total_questions"] == 5

        # Step 4: Submit flashcard exam score (mode="flashcards_exam")
        fc_exam_res = client.post(
            f"/api/packs/{pack_id}/quiz-attempts",
            json={"mode": "flashcards_exam", "score": 4, "total_questions": 5},
        )
        assert fc_exam_res.status_code == 201
        assert fc_exam_res.json()["score"] == 4
        assert fc_exam_res.json()["total_questions"] == 5


def test_grade_short_answer_normalization() -> None:
    assert study_ai.grade_short_answer("  Đệ quy!! ", ["đệ quy", "recursion"]) is True
    assert study_ai.grade_short_answer("de quy", ["đệ quy"]) is True
    assert study_ai.grade_short_answer("totally wrong", ["đệ quy"]) is False
