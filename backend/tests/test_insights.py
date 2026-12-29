from __future__ import annotations

import json
from datetime import datetime, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs
from uuid import uuid4

import httpx
import pymupdf
import pytest
from fastapi.testclient import TestClient
from supabase import ClientOptions, create_client

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.parser import pdf_parser
from app.parser.lru_cache import PdfLruCache
from app.services import insights as insights_service
from app.storage.cloud import CloudRepository, cloud_for
from app.storage.repository import StoredDocument


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _make_pdf_bytes(pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page(width=595, height=842)
        if text:
            page.insert_text((72, 90), text, fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


class FakeInsightsSupabaseBackend:
    """In-memory PostgREST simulator covering documents, document_chunks, and document_insights."""

    def __init__(self) -> None:
        self.documents: list[dict] = []
        self.chunks: list[dict] = []
        self.insights: list[dict] = []
        self.insights_table_error: tuple[int, dict] | None = None

    def seed_document(
        self,
        *,
        user_id: str,
        title: str = "CS229 Lecture: Optimization",
        pages: list[str] | None = None,
        toc_json: list[dict] | None = None,
    ) -> dict:
        doc_id = str(uuid4())
        now = _now_iso()
        page_texts = pages or [
            "Chapter 1: Gradient Descent\nGradient descent updates model weights iteratively to reduce loss.",
            "Chapter 2: Learning Rate Schedules\nChoosing an appropriate learning rate prevents divergence and oscillation.",
            "Chapter 3: Convexity and Convergence\nConvex objective functions guarantee that any local minimum is global.",
        ]
        doc_row = {
            "id": doc_id,
            "user_id": user_id,
            "sha256": uuid4().hex,
            "title": title,
            "page_count": len(page_texts),
            "token_estimate": sum(max(1, len(p) // 4) for p in page_texts),
            "toc_json": toc_json if toc_json is not None else [],
            "storage_path": f"{user_id}/{doc_id}.pdf",
            "is_scanned_like": False,
            "is_sample": False,
            "status": "ready",
            "created_at": now,
            "last_accessed_at": now,
            "is_seed_protected": False,
            "folder_id": None,
        }
        self.documents.append(doc_row)
        for idx, content in enumerate(page_texts, start=1):
            self.chunks.append(
                {
                    "document_id": doc_id,
                    "page_number": idx,
                    "chunk_index": 0,
                    "content": content,
                    "vision_summary": "",
                    "vision_status": "none",
                    "search_text": content.lower(),
                    "token_count": max(1, len(content) // 4),
                    "has_visual": False,
                }
            )
        return doc_row

    def _matches(self, row: dict, params: dict[str, list[str]]) -> bool:
        for key, values in params.items():
            if key in {"select", "order", "limit", "offset"}:
                continue
            for expr in values:
                if expr.startswith("eq."):
                    expected = expr[3:]
                    actual = row.get(key)
                    if expected in {"true", "false"}:
                        if bool(actual) != (expected == "true"):
                            return False
                    elif str(actual) != expected:
                        return False
        return True

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = parse_qs(request.url.query.decode("utf-8"))

        if path.endswith("/rest/v1/documents") and request.method == "GET":
            matched = [dict(r) for r in self.documents if self._matches(r, params)]
            if "limit" in params:
                matched = matched[: int(params["limit"][0])]
            return httpx.Response(200, json=matched)

        if path.endswith("/rest/v1/document_chunks") and request.method == "GET":
            matched = [dict(r) for r in self.chunks if self._matches(r, params)]
            matched.sort(key=lambda r: (r["page_number"], r["chunk_index"]))
            range_hdr = request.headers.get("range")
            if range_hdr and "-" in range_hdr:
                start_s, end_s = range_hdr.split("-", 1)
                start_i = int(start_s)
                end_i = int(end_s)
                matched = matched[start_i : end_i + 1]
            return httpx.Response(200, json=matched)

        if path.endswith("/rest/v1/document_insights"):
            if self.insights_table_error is not None:
                status, err = self.insights_table_error
                return httpx.Response(status, json=err)

            if request.method == "GET":
                matched = [dict(r) for r in self.insights if self._matches(r, params)]
                if "limit" in params:
                    matched = matched[: int(params["limit"][0])]
                return httpx.Response(200, json=matched)

            if request.method == "POST":
                payload = json.loads(request.content.decode("utf-8"))
                if any(r["document_id"] == payload["document_id"] for r in self.insights):
                    return httpx.Response(
                        409,
                        json={"code": "23505", "message": "duplicate key value violates unique constraint"},
                    )
                row = {
                    "id": str(uuid4()),
                    "document_id": payload["document_id"],
                    "user_id": payload["user_id"],
                    "toc_json": payload.get("toc_json"),
                    "summary_md": payload.get("summary_md"),
                    "mindmap_json": payload.get("mindmap_json"),
                    "updated_at": payload.get("updated_at") or _now_iso(),
                }
                self.insights.append(row)
                return httpx.Response(201, json=[dict(row)])

            if request.method == "PATCH":
                updates = json.loads(request.content.decode("utf-8"))
                updated = []
                for row in self.insights:
                    if self._matches(row, params):
                        row.update(updates)
                        updated.append(dict(row))
                return httpx.Response(200, json=updated)

        return httpx.Response(404, json={"message": f"Unhandled mock route: {request.method} {path}"})


@pytest.fixture
def insights_env(monkeypatch, tmp_path):
    backend = FakeInsightsSupabaseBackend()
    owner = Account(str(uuid4()), "owner@example.test", "token-owner")
    other = Account(str(uuid4()), "other@example.test", "token-other")

    http = httpx.Client(transport=httpx.MockTransport(backend.handle))
    supa = create_client("https://example.test", "service-role-key", options=ClientOptions(httpx_client=http))
    repo = CloudRepository(supa, "syllokite-pdfs", PdfLruCache(str(tmp_path)))

    signed_app = api.create_app(
        Settings(
            _env_file=None,
            supabase_url="https://example.test",
            supabase_service_role_key="service-role-key",
            pdf_ticket_secret="a-test-secret-that-is-more-than-32-characters",
            gemini_api_key="",
        )
    )
    signed_app.dependency_overrides[optional_account] = lambda: owner
    signed_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)

    with TestClient(signed_app) as test_client:
        yield test_client, signed_app, backend, owner, other

    http.close()


def test_pdf_parser_per_page_resilience_and_toc_fallback(monkeypatch) -> None:
    """Broken font encoding / math page exceptions and broken TOC must never crash parsing."""

    class BrokenPage:
        def get_text(self, mode: str = "text") -> str:
            raise RuntimeError("broken CMap font encoding on math page")

        def get_images(self, full: bool = False) -> list:
            return []

    class BrokenImagesPage:
        def get_text(self, mode: str = "text") -> str:
            return "Healthy text that fails during image scan."

        def get_images(self, full: bool = False) -> list:
            raise ValueError("corrupted image xref")

    class HealthyPage:
        def get_text(self, mode: str = "text") -> str:
            return "Healthy lecture page explaining eigenvalues, eigenvectors, and spectral decomposition in detail."

        def get_images(self, full: bool = False) -> list:
            return []

    class FakeDoc:
        is_encrypted = False
        needs_pass = False
        page_count = 3
        metadata = {"title": "Math & Formulas"}

        def __init__(self) -> None:
            self._pages = [HealthyPage(), BrokenPage(), BrokenImagesPage()]

        def get_toc(self, simple: bool = True) -> list:
            raise RuntimeError("corrupted PDF outline tree")

        def __getitem__(self, idx: int):
            return self._pages[idx]

        def close(self) -> None:
            pass

    monkeypatch.setattr(pdf_parser.pymupdf, "open", lambda **_kwargs: FakeDoc())
    parsed = pdf_parser.parse_pdf_bytes(b"%PDF-1.7 dummy content", "math.pdf")

    assert parsed.title == "Math & Formulas"
    assert parsed.page_count == 3
    assert parsed.toc_json == []
    assert len(parsed.chunks) == 3

    # Page 1 parsed cleanly
    assert parsed.chunks[0].page_number == 1
    assert "eigenvalues" in parsed.chunks[0].content
    assert parsed.chunks[0].has_visual is False

    # Page 2 (get_text raised) recorded empty string + has_visual=True without crashing
    assert parsed.chunks[1].page_number == 2
    assert parsed.chunks[1].content == ""
    assert parsed.chunks[1].has_visual is True

    # Page 3 (get_images raised) recorded empty string + has_visual=True without crashing
    assert parsed.chunks[2].page_number == 3
    assert parsed.chunks[2].content == ""
    assert parsed.chunks[2].has_visual is True

    # 2 of 3 pages failed (low_text_pages incremented) and total_tokens < 300 -> scanned_like True
    assert parsed.is_scanned_like is True


def test_insights_lifecycle_caching_force_and_page_summary(insights_env) -> None:
    client, _, backend, owner, _ = insights_env
    doc = backend.seed_document(user_id=owner.id)
    doc_id = doc["id"]

    # 1. GET insights before anything is generated (0 AI calls)
    initial = client.get(f"/api/documents/{doc_id}/insights")
    assert initial.status_code == 200
    assert initial.json() == {
        "toc": None,
        "summary_md": None,
        "mindmap": None,
        "updated_at": None,
        "migrated": True,
    }

    # 2. POST /toc (no body -> defaults force=False), caches result
    toc_1 = client.post(f"/api/documents/{doc_id}/toc")
    assert toc_1.status_code == 200
    toc_body_1 = toc_1.json()
    assert toc_body_1["cached"] is False
    assert isinstance(toc_body_1["toc"], list) and len(toc_body_1["toc"]) == 3
    for node in toc_body_1["toc"]:
        assert {"title", "page", "children"} <= set(node.keys())
        assert 1 <= node["page"] <= 3

    # Second call returns cached=True
    toc_2 = client.post(f"/api/documents/{doc_id}/toc", json={"force": False})
    assert toc_2.status_code == 200
    assert toc_2.json()["cached"] is True
    assert toc_2.json()["toc"] == toc_body_1["toc"]

    # force=True regenerates
    toc_3 = client.post(f"/api/documents/{doc_id}/toc", json={"force": True})
    assert toc_3.status_code == 200
    assert toc_3.json()["cached"] is False

    # 3. POST /summary (scope="document") caches, then returns cached=True, force=True regenerates
    sum_1 = client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"})
    assert sum_1.status_code == 200
    sum_data_1 = sum_1.json()
    assert sum_data_1["scope"] == "document"
    assert sum_data_1["page"] is None
    assert sum_data_1["cached"] is False
    assert "Document Summary" in sum_data_1["summary_md"]

    sum_2 = client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"})
    assert sum_2.status_code == 200
    assert sum_2.json()["cached"] is True
    assert sum_2.json()["summary_md"] == sum_data_1["summary_md"]

    # Page-scoped summary validates page bounds and does NOT overwrite document cache
    assert client.post(f"/api/documents/{doc_id}/summary", json={"scope": "page"}).status_code == 400
    assert client.post(f"/api/documents/{doc_id}/summary", json={"scope": "page", "page": 0}).status_code == 400
    assert client.post(f"/api/documents/{doc_id}/summary", json={"scope": "page", "page": 4}).status_code == 400

    page_sum = client.post(
        f"/api/documents/{doc_id}/summary",
        json={"scope": "page", "page": 2},
        headers={"Accept-Language": "vi"},
    )
    assert page_sum.status_code == 200
    page_data = page_sum.json()
    assert page_data["scope"] == "page"
    assert page_data["page"] == 2
    assert page_data["cached"] is False
    assert "Trang 2" in page_data["summary_md"]

    # Document summary cache remains intact after page-scoped summary
    sum_after_page = client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"})
    assert sum_after_page.status_code == 200
    assert sum_after_page.json()["cached"] is True
    assert sum_after_page.json()["summary_md"] == sum_data_1["summary_md"]

    # force=True regenerates document summary (in Vietnamese now)
    sum_forced = client.post(
        f"/api/documents/{doc_id}/summary",
        json={"scope": "document", "force": True},
        headers={"Accept-Language": "vi"},
    )
    assert sum_forced.status_code == 200
    assert sum_forced.json()["cached"] is False
    assert "Tóm tắt tài liệu" in sum_forced.json()["summary_md"]

    # 4. POST /mindmap caches and supports force=True
    mm_1 = client.post(f"/api/documents/{doc_id}/mindmap")
    assert mm_1.status_code == 200
    mm_data_1 = mm_1.json()
    assert mm_data_1["cached"] is False
    assert mm_data_1["mindmap"]["label"] == doc["title"]
    assert len(mm_data_1["mindmap"]["children"]) >= 1

    mm_2 = client.post(f"/api/documents/{doc_id}/mindmap", json={"force": False})
    assert mm_2.status_code == 200
    assert mm_2.json()["cached"] is True
    assert mm_2.json()["mindmap"] == mm_data_1["mindmap"]

    mm_3 = client.post(f"/api/documents/{doc_id}/mindmap", json={"force": True})
    assert mm_3.status_code == 200
    assert mm_3.json()["cached"] is False

    # 5. GET /insights now returns all 3 persisted insights together
    hydrated = client.get(f"/api/documents/{doc_id}/insights")
    assert hydrated.status_code == 200
    payload = hydrated.json()
    assert payload["migrated"] is True
    assert payload["toc"] == toc_3.json()["toc"]
    assert payload["summary_md"] == sum_forced.json()["summary_md"]
    assert payload["mindmap"] == mm_3.json()["mindmap"]
    assert isinstance(payload["updated_at"], str) and payload["updated_at"]


def test_insights_gemini_byok_clamps_pages_and_handles_invalid_json(insights_env, monkeypatch) -> None:
    client, _, backend, owner, _ = insights_env
    doc = backend.seed_document(user_id=owner.id)
    doc_id = doc["id"]

    seen_keys: list[str] = []
    seen_models: list[str] = []
    responses = iter(
        [
            # TOC response with out-of-range pages (0 and 99) -> must be clamped to [1, 3]
            json.dumps(
                [
                    {
                        "title": "Intro",
                        "page": 0,
                        "children": [{"title": "Deep Dive", "page": 99, "children": []}],
                    }
                ]
            ),
            # Mindmap response with out-of-range pages -> must be clamped to [1, 3]
            json.dumps(
                {
                    "label": "Optimization",
                    "page": None,
                    "children": [
                        {"label": "Step Size", "page": 50, "children": []},
                        {"label": "Convergence", "page": -3, "children": []},
                    ],
                }
            ),
            # Corrupted JSON on forced TOC -> must fall back cleanly to deterministic builder
            "not valid json {{{",
        ]
    )

    class FakeModels:
        def generate_content(self, *, model: str, contents: str, config=None):
            seen_models.append(model)
            return SimpleNamespace(text=next(responses))

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            seen_keys.append(api_key)
            self.models = FakeModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    headers = {"X-Gemini-Api-Key": "byok-test-key-123"}

    toc_resp = client.post(f"/api/documents/{doc_id}/toc", headers=headers)
    assert toc_resp.status_code == 200
    toc_nodes = toc_resp.json()["toc"]
    assert toc_nodes[0]["page"] == 1
    assert toc_nodes[0]["children"][0]["page"] == 3

    mm_resp = client.post(f"/api/documents/{doc_id}/mindmap", headers=headers)
    assert mm_resp.status_code == 200
    mm = mm_resp.json()["mindmap"]
    assert mm["page"] is None
    assert mm["children"][0]["page"] == 3
    assert mm["children"][1]["page"] == 1

    # Invalid JSON gracefully falls back without failing the request
    fallback_toc = client.post(f"/api/documents/{doc_id}/toc", json={"force": True}, headers=headers)
    assert fallback_toc.status_code == 200
    assert len(fallback_toc.json()["toc"]) == 3

    assert seen_keys == ["byok-test-key-123"] * 3
    assert len(seen_models) == 3


def test_insights_auth_and_ownership_checks(insights_env) -> None:
    client, signed_app, backend, owner, other = insights_env
    doc = backend.seed_document(user_id=owner.id)
    doc_id = doc["id"]

    # Another user cannot read or generate insights for owner's document
    signed_app.dependency_overrides[optional_account] = lambda: other
    assert client.get(f"/api/documents/{doc_id}/insights").status_code == 404
    assert client.post(f"/api/documents/{doc_id}/toc").status_code == 404
    assert client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"}).status_code == 404
    assert client.post(f"/api/documents/{doc_id}/mindmap").status_code == 404

    # Anonymous requests are rejected with 401
    signed_app.dependency_overrides[optional_account] = lambda: None
    assert client.get(f"/api/documents/{doc_id}/insights").status_code == 401
    assert client.post(f"/api/documents/{doc_id}/toc").status_code == 401
    assert client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"}).status_code == 401
    assert client.post(f"/api/documents/{doc_id}/mindmap").status_code == 401


@pytest.mark.parametrize(
    "error_payload",
    [
        {"code": "PGRST205", "message": "Could not find the table 'public.document_insights' in the schema cache"},
        {"code": "42P01", "message": 'relation "public.document_insights" does not exist'},
    ],
)
def test_insights_graceful_fallback_when_table_not_migrated(insights_env, error_payload) -> None:
    client, _, backend, owner, _ = insights_env
    doc = backend.seed_document(user_id=owner.id)
    doc_id = doc["id"]
    backend.insights_table_error = (404, error_payload)

    # GET insights returns migrated=False without crashing
    get_res = client.get(f"/api/documents/{doc_id}/insights")
    assert get_res.status_code == 200
    assert get_res.json() == {
        "toc": None,
        "summary_md": None,
        "mindmap": None,
        "updated_at": None,
        "migrated": False,
    }

    # POST endpoints still generate and return results cleanly (not persisted, cached=False)
    toc_res = client.post(f"/api/documents/{doc_id}/toc")
    assert toc_res.status_code == 200
    assert toc_res.json()["cached"] is False
    assert len(toc_res.json()["toc"]) >= 1

    sum_res = client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"})
    assert sum_res.status_code == 200
    assert sum_res.json()["cached"] is False
    assert sum_res.json()["summary_md"]

    mm_res = client.post(f"/api/documents/{doc_id}/mindmap")
    assert mm_res.status_code == 200
    assert mm_res.json()["cached"] is False
    assert mm_res.json()["mindmap"]["label"] == doc["title"]


def test_free_tier_tpm_excerpt_caps() -> None:
    """Verify TOC <= 25,000 chars and Summary/Mindmap <= 32,000 chars even on 150-page dense PDFs."""
    chunks = [
        {
            "page_number": i,
            "chunk_index": 0,
            "content": f"Heading {i}\n" + ("Detailed academic content about linear optimization. " * 40),
            "vision_summary": "",
            "vision_status": "none",
            "search_text": "",
            "token_count": 500,
            "has_visual": False,
        }
        for i in range(1, 151)
    ]
    big_doc = StoredDocument(
        id=str(uuid4()),
        sha256="abc",
        title="Large Textbook",
        page_count=150,
        token_estimate=75000,
        toc_json=[],
        storage_path="u/d.pdf",
        is_scanned_like=False,
        is_sample=False,
        status="ready",
        chunks=chunks,
        created_at=_now_iso(),
        last_accessed_at=_now_iso(),
    )
    toc_excerpt = insights_service.build_toc_excerpt(big_doc)
    doc_excerpt = insights_service.build_document_excerpt(big_doc)

    assert 0 < len(toc_excerpt) <= 25_000
    assert 0 < len(doc_excerpt) <= 32_000
    assert "[Page 1]" in toc_excerpt
    assert "[Page 150]" in toc_excerpt
    assert "[Page 1]" in doc_excerpt
    assert "[Page 150]" in doc_excerpt


def test_insights_force_rate_limit_and_byok_bypass(insights_env) -> None:
    client, signed_app, backend, owner, _ = insights_env
    signed_app.state.settings.rate_limit_insights_per_hour = 1
    doc = backend.seed_document(user_id=owner.id)
    doc_id = doc["id"]

    # First uncached call consumes the 1 allowed server-key insight slot
    assert client.post(f"/api/documents/{doc_id}/toc").status_code == 200
    # Cached read does NOT trigger rate limit
    cached = client.post(f"/api/documents/{doc_id}/toc")
    assert cached.status_code == 200
    assert cached.json()["cached"] is True

    # Forced regeneration without BYOK hits 429 rate_limited
    blocked = client.post(f"/api/documents/{doc_id}/toc", json={"force": True})
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "rate_limited"

    # Forced regeneration WITH BYOK bypasses rate limit
    byok = client.post(
        f"/api/documents/{doc_id}/toc",
        json={"force": True},
        headers={"X-Gemini-Api-Key": "user-own-key"},
    )
    assert byok.status_code == 200
    assert byok.json()["cached"] is False
