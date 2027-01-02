from __future__ import annotations

from uuid import uuid4

import pymupdf
import pytest
from fastapi.testclient import TestClient

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.main import app
from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import normalize_search_text
from app.retrieval.highlighter import locate_citation
from app.storage.cloud import cloud_for
from app.storage.repository import SAMPLE_DOC_ID, SAMPLE_PACK_ID, WalkingSkeletonRepository

client = TestClient(app)


class InMemoryCloud:
    """Test double for the persistent repository. Each account has isolated state."""

    def __init__(self, temp_dir) -> None:
        self.temp_dir = temp_dir
        self.accounts = {}
        self.turns = []
        self.attempts = []

    def account(self, user_id):
        if user_id not in self.accounts:
            self.accounts[user_id] = WalkingSkeletonRepository(PdfLruCache(self.temp_dir / user_id))
        return self.accounts[user_id]

    def save_upload(self, user_id, parsed, content):
        doc, cached = self.account(user_id).save_uploaded_document(parsed, content)
        doc.user_id = user_id
        return doc, cached

    def document(self, doc_id, user_id, *, public_source=False):
        if public_source:
            return next((repo.get_document(doc_id) for repo in self.accounts.values() if doc_id in repo.documents), None)
        return self.account(user_id).get_document(doc_id) if user_id else None

    def load_chunks(self, doc_id):
        return self.document(doc_id, None, public_source=True).chunks

    def get_pdf_path(self, doc):
        return self.account(doc.user_id).get_pdf_path(doc.id)

    def record_turn(self, user_id, doc, question, answer, citations):
        self.turns.append((user_id, doc.id, citations))

    def find_pack(self, user_id, doc_id, start, end, locale):
        return self.account(user_id).find_pack_by_range(doc_id, start, end, locale)

    def create_pack(self, user_id, **content):
        pack = self.account(user_id).create_study_pack(**content)
        pack.user_id = user_id
        pack.is_public = False
        return pack

    def pack(self, pack_id, user_id=None, *, public_only=False):
        for repo in self.accounts.values():
            pack = repo.study_packs.get(pack_id)
            if pack and (pack.is_public or (not public_only and pack.user_id == user_id)):
                return pack
        return None

    def publish_pack(self, pack_id, user_id, is_public):
        pack = self.account(user_id).study_packs.get(pack_id)
        if pack:
            pack.is_public = is_public
        return pack is not None

    def read_shared_pack(self, pack_id):
        return self.pack(pack_id, public_only=True)

    def update_pack(self, pack_id, user_id, changes):
        pack = self.account(user_id).study_packs.get(pack_id)
        if not pack:
            return None
        for key, value in changes.items():
            if hasattr(pack, key):
                setattr(pack, key, value)
        return pack

    def delete_pack(self, pack_id, user_id):
        return self.account(user_id).study_packs.pop(pack_id, None) is not None

    def profile(self, user_id):
        return {"id": user_id, "is_demo": True}

    def save_attempt(self, user_id, pack, answers):
        from app.services.study_ai import grade_quiz_question

        score = sum(1 for quiz, answer in zip(pack.quizzes, answers) if grade_quiz_question(quiz, answer))
        result = {"user_id": user_id, "pack_id": pack.id, "score": score, "total_questions": len(answers)}
        self.attempts.append(result)
        return result

    def save_exam_attempt(self, user_id, pack_id, *, score, total_questions, answers_payload):
        result = {
            "id": str(uuid4()),
            "user_id": user_id,
            "pack_id": pack_id,
            "score": score,
            "total_questions": total_questions,
            "answers_json": answers_payload,
        }
        self.attempts.append(result)
        return result


@pytest.fixture
def signed_client(monkeypatch, tmp_path):
    repo = InMemoryCloud(tmp_path)
    owner = Account(str(uuid4()), "owner@example.test", "test-session")
    signed_app = api.create_app(Settings(
        supabase_url="https://example.test", supabase_service_role_key="test",
        pdf_ticket_secret="a-test-secret-that-is-more-than-32-characters",
        gemini_api_key="",
    ))
    signed_app.dependency_overrides[optional_account] = lambda: owner
    signed_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)
    with TestClient(signed_app) as test_client:
        yield test_client, signed_app, repo, owner


def _make_pdf_bytes(pages: list[str], encrypted: bool = False) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page(width=595, height=842)
        if text:
            page.insert_text((72, 90), text, fontsize=12)
    if encrypted:
        data = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="secret", user_pw="secret")
    else:
        data = doc.tobytes()
    doc.close()
    return data


def test_health_endpoint() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"


def test_vietnamese_search_normalization() -> None:
    assert normalize_search_text("Định lý Giải tích & Tối ưu hóa") == "dinh ly giai tich & toi uu hoa"


def test_sample_deck_and_precomputed_rects() -> None:
    doc_resp = client.get(f"/api/documents/{SAMPLE_DOC_ID}")
    assert doc_resp.status_code == 200
    assert doc_resp.json()["is_sample"] is True

    pdf_resp = client.get(f"/api/documents/{SAMPLE_DOC_ID}/pdf")
    assert pdf_resp.status_code == 200
    assert pdf_resp.headers["content-type"] == "application/pdf"
    assert "immutable" in pdf_resp.headers["cache-control"]

    pack_resp = client.get(f"/api/study-packs/{SAMPLE_PACK_ID}")
    assert pack_resp.status_code == 200
    pack = pack_resp.json()
    assert "edit_token" not in pack
    assert pack["flashcards"][0]["citation"]["match_level"] == "exact"
    assert len(pack["flashcards"][0]["citation"]["rects"]) >= 1
    assert pack["flashcards"][2]["citation"]["match_level"] == "page"


def test_upload_deduplication_and_validation(signed_client) -> None:
    client, signed_app, repo, owner = signed_client
    pdf_bytes = _make_pdf_bytes(
        [
            "Gradient descent minimizes objective functions iteratively along negative gradients.",
            "Adaptive step sizes prevent divergence on steep convex optimization valleys.",
        ]
    )

    first = client.post(
        "/api/documents/upload",
        files={"file": ("lecture.pdf", pdf_bytes, "application/pdf")},
    )
    assert first.status_code == 200
    assert first.json()["cached"] is False
    doc_id = first.json()["document_id"]

    second = client.post(
        "/api/documents/upload",
        files={"file": ("lecture.pdf", pdf_bytes, "application/pdf")},
    )
    assert second.status_code == 200
    assert second.json()["cached"] is True
    assert second.json()["document_id"] == doc_id

    # Encrypted PDF rejection
    locked = _make_pdf_bytes(["Locked content"], encrypted=True)
    locked_resp = client.post(
        "/api/documents/upload",
        files={"file": ("locked.pdf", locked, "application/pdf")},
    )
    assert locked_resp.status_code == 422

    # Non-PDF rejection
    txt_resp = client.post(
        "/api/documents/upload",
        files={"file": ("notes.txt", b"hello world", "text/plain")},
    )
    assert txt_resp.status_code == 422

    # Chat & Click-to-Highlight on uploaded PDF
    chat_resp = client.post(
        "/api/chat",
        json={
            "document_id": doc_id,
            "question": "What prevents divergence?",
        },
    )
    assert chat_resp.status_code == 200
    data = chat_resp.json()
    assert "mode" not in data
    assert len(data["citations"]) == 1
    assert data["citations"][0]["match_level"] in {"exact", "block"}

    # The owner can delete a private pack. A different account cannot mutate it.
    gen_resp = client.post(
        "/api/study-packs/generate",
        json={"document_id": doc_id, "start_page": 1, "end_page": 2},
    )
    assert gen_resp.status_code == 200
    pack_id = gen_resp.json()["id"]
    assert repo.turns[0][0] == owner.id
    assert not gen_resp.json()["is_public"]
    other = Account(str(uuid4()), "other@example.test", "test-session")
    signed_app.dependency_overrides[optional_account] = lambda: other
    assert client.delete(f"/api/study-packs/{pack_id}").status_code == 404
    assert client.get(f"/api/documents/{doc_id}").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/pdf").status_code == 404
    same_pdf = client.post("/api/documents/upload", files={"file": ("lecture.pdf", pdf_bytes, "application/pdf")})
    assert same_pdf.json()["document_id"] != doc_id
    signed_app.dependency_overrides[optional_account] = lambda: owner
    good_del = client.delete(f"/api/study-packs/{pack_id}")
    assert good_del.status_code == 200


def test_vietnamese_study_pack_cache_is_scoped_by_language(signed_client) -> None:
    client, _, _, _ = signed_client
    uploaded = client.post(
        "/api/documents/upload",
        files={"file": ("language.pdf", _make_pdf_bytes(["Gradient descent updates parameters."]), "application/pdf")},
    )
    payload = {"document_id": uploaded.json()["document_id"], "start_page": 1, "end_page": 1}
    vi = client.post("/api/study-packs/generate", json=payload, headers={"Accept-Language": "vi"})
    en = client.post("/api/study-packs/generate", json=payload)
    assert vi.status_code == en.status_code == 200
    assert vi.json()["id"] != en.json()["id"]
    assert vi.json()["summary_md"].startswith("## Tóm tắt")
    assert en.json()["summary_md"].startswith("## Summary")
    assert vi.json()["flashcards"][0]["a"] == en.json()["flashcards"][0]["a"]

    vi_again = client.post("/api/study-packs/generate", json=payload, headers={"Accept-Language": "vi-VN"})
    assert vi_again.json()["cached"]
    assert vi_again.json()["id"] == vi.json()["id"]
    assert client.put(f"/api/packs/{vi.json()['id']}/visibility", json={"is_public": True}).status_code == 200
    shared_vi = client.get(f"/api/study-packs/{vi.json()['id']}", headers={"Accept-Language": "en"})
    assert shared_vi.json()["summary_md"] == vi.json()["summary_md"]


def test_public_pdf_requires_the_shared_pack_and_supports_ranges(signed_client) -> None:
    client, signed_app, repo, owner = signed_client
    pdf = _make_pdf_bytes(["Gradient descent uses iterative parameter updates."])
    upload = client.post("/api/documents/upload", files={"file": ("private.pdf", pdf, "application/pdf")})
    doc_id = upload.json()["document_id"]
    pack = client.post("/api/study-packs/generate", json={"document_id": doc_id}).json()
    pdf_url = f"/api/documents/{doc_id}/pdf"
    ticket = client.post(f"/api/documents/{doc_id}/pdf-ticket").json()["ticket"]
    assert client.patch("/api/me/credentials", json={"password": "new-password"}).status_code == 403
    assert client.delete("/api/me").status_code == 403
    result = client.post(f"/api/packs/{pack['id']}/quiz-attempts", json={"answers": [0]})
    assert result.status_code == 201
    assert repo.attempts[0]["score"] == 1
    signed_app.dependency_overrides[optional_account] = lambda: None
    resp = client.get(f"{pdf_url}?ticket={ticket}", headers={"Range": "bytes=0-7"})
    assert resp.status_code == 206 and resp.content.startswith(b"%PDF")
    assert client.get(f"{pdf_url}?ticket={ticket}invalid").status_code == 403
    assert client.get(pdf_url).status_code == 404
    shared_pdf_url = f"{pdf_url}?pack_id={pack['id']}"
    assert client.get(shared_pdf_url).status_code == 404
    repo.publish_pack(pack["id"], owner.id, True)
    assert client.get(shared_pdf_url).content == pdf
    repo.publish_pack(pack["id"], owner.id, False)
    assert client.get(shared_pdf_url).status_code == 404


def test_anonymous_accounts_cannot_write_private_data() -> None:
    assert client.get("/api/documents").status_code == 401
    assert client.get("/api/history").status_code == 401
    assert client.post("/api/documents/upload", files={"file": ("doc.pdf", b"%PDF")}).status_code == 401


def test_vietnamese_sample_keeps_original_citations() -> None:
    url = f"/api/study-packs/{SAMPLE_PACK_ID}"
    en = client.get(url).json()
    vi = client.get(url, headers={"Accept-Language": "vi"}).json()
    assert vi["summary_md"].startswith("## Nội dung chính")
    assert vi["flashcards"][0]["citation"] == en["flashcards"][0]["citation"]
    assert vi["quizzes"][0]["answer_idx"] == en["quizzes"][0]["answer_idx"]

    reply = client.post(
        "/api/chat",
        json={"document_id": SAMPLE_DOC_ID, "question": "Hạ gradient cập nhật những gì?"},
        headers={"Accept-Language": "vi"},
    ).json()
    assert reply["answer"].startswith("Trích từ ")
    assert "[tr. 1]" in reply["answer"]
    assert reply["citations"][0]["page"] == 1


def test_rotated_page_highlight_bounds(tmp_path) -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 120), "Rotated lecture citation phrase for testing", fontsize=12)
    page.set_rotation(90)
    pdf_file = tmp_path / "rotated.pdf"
    doc.save(pdf_file)
    doc.close()

    cit = locate_citation(pdf_file, 1, "Rotated lecture citation phrase", citation_id="rot_1")
    assert cit["match_level"] == "exact"
    assert len(cit["rects"]) >= 1
    for rect in cit["rects"]:
        assert 0.0 <= rect["x"] <= 1.0
        assert 0.0 <= rect["y"] <= 1.0
        assert 0.0 < rect["w"] <= 1.0
        assert 0.0 < rect["h"] <= 1.0
