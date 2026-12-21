from __future__ import annotations

import pymupdf
from fastapi.testclient import TestClient

from app.main import app
from app.parser.pdf_parser import normalize_search_text
from app.retrieval.highlighter import locate_citation
from app.storage.repository import SAMPLE_DOC_ID, SAMPLE_PACK_ID

client = TestClient(app)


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


def test_upload_deduplication_and_validation(tmp_path) -> None:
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
            "mode": "socratic",
        },
    )
    assert chat_resp.status_code == 200
    data = chat_resp.json()
    assert data["mode"] == "socratic"
    assert len(data["citations"]) == 1
    assert data["citations"][0]["match_level"] in {"exact", "block"}

    # Study pack create & delete protection
    gen_resp = client.post(
        "/api/study-packs/generate",
        json={"document_id": doc_id, "start_page": 1, "end_page": 2},
    )
    assert gen_resp.status_code == 200
    pack_id = gen_resp.json()["id"]
    edit_token = gen_resp.json()["edit_token"]

    bad_del = client.delete(f"/api/study-packs/{pack_id}", headers={"X-Edit-Token": "wrong"})
    assert bad_del.status_code == 403

    good_del = client.delete(f"/api/study-packs/{pack_id}", headers={"X-Edit-Token": edit_token})
    assert good_del.status_code == 200


def test_vietnamese_study_pack_cache_is_scoped_by_language() -> None:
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
    shared_vi = client.get(f"/api/study-packs/{vi.json()['id']}", headers={"Accept-Language": "en"})
    assert shared_vi.json()["summary_md"] == vi.json()["summary_md"]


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
