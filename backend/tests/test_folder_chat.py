from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs
from uuid import uuid4

import httpx
import pymupdf
from fastapi.testclient import TestClient
from supabase import ClientOptions, create_client

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import normalize_search_text
from app.services import insights as insights_service
from app.services.study_ai import MAX_FOLDER_CHAT_CHARS
from app.storage.cloud import CloudRepository, cloud_for


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class FakeFolderChatSupabase:
    """In-memory PostgREST simulator supporting folders, documents, document_chunks, and usage_counters."""

    def __init__(self) -> None:
        self.folders: list[dict] = []
        self.documents: list[dict] = []
        self.chunks: list[dict] = []
        self.usage_counters: dict[str, dict] = {}
        self.study_packs: list[dict] = []
        self.quiz_attempts: list[dict] = []

    def seed_folder(self, *, user_id: str, name: str, color: str = "sky") -> dict:
        now = _now_iso()
        row = {
            "id": str(uuid4()),
            "user_id": user_id,
            "name": name,
            "color": color,
            "parent_id": None,
            "created_at": now,
            "updated_at": now,
        }
        self.folders.append(row)
        return row

    def seed_document(
        self,
        *,
        user_id: str,
        folder_id: str | None,
        title: str,
        pages: list[str],
    ) -> dict:
        doc_id = str(uuid4())
        now = _now_iso()
        row = {
            "id": doc_id,
            "user_id": user_id,
            "sha256": uuid4().hex,
            "title": title,
            "page_count": len(pages),
            "token_estimate": sum(max(1, len(p.split())) for p in pages),
            "toc_json": [],
            "storage_path": f"{user_id}/{doc_id}.pdf",
            "is_scanned_like": False,
            "is_sample": False,
            "status": "ready",
            "created_at": now,
            "last_accessed_at": now,
            "is_seed_protected": False,
            "folder_id": folder_id,
        }
        self.documents.append(row)
        for idx, text in enumerate(pages, start=1):
            self.chunks.append(
                {
                    "document_id": doc_id,
                    "page_number": idx,
                    "chunk_index": 0,
                    "content": text,
                    "vision_summary": None,
                    "vision_status": "none",
                    "search_text": normalize_search_text(text),
                    "token_count": max(1, len(text.split())),
                    "has_visual": False,
                }
            )
        return row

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
                elif expr.startswith("in.(") and expr.endswith(")"):
                    allowed = {
                        item.strip().strip('"')
                        for item in expr[4:-1].split(",")
                        if item.strip()
                    }
                    if str(row.get(key)) not in allowed:
                        return False
        return True

    def _apply_order_and_range(
        self,
        rows: list[dict],
        params: dict[str, list[str]],
        range_header: str | None,
    ) -> list[dict]:
        result = list(rows)
        if "order" in params:
            for spec in reversed(params["order"]):
                parts = spec.split(".")
                col = parts[0]
                desc = len(parts) > 1 and parts[1] == "desc"
                result.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse=desc)
        if range_header and "-" in range_header:
            start_s, end_s = range_header.split("-", 1)
            result = result[int(start_s) : int(end_s) + 1]
        if "limit" in params:
            result = result[: int(params["limit"][0])]
        return result

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = parse_qs(request.url.query.decode("utf-8"))
        range_header = request.headers.get("range")

        if path.endswith("/rest/v1/folders") and request.method == "GET":
            rows = [r for r in self.folders if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if path.endswith("/rest/v1/documents") and request.method == "GET":
            rows = [r for r in self.documents if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if path.endswith("/rest/v1/document_chunks") and request.method == "GET":
            rows = [r for r in self.chunks if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if path.endswith("/rest/v1/usage_counters"):
            if request.method == "GET":
                rows = list(self.usage_counters.values())
                matched = [r for r in rows if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(matched, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                for item in items:
                    bk = item["bucket_key"]
                    self.usage_counters[bk] = {
                        "bucket_key": bk,
                        "count": int(item["count"]),
                        "expires_at": item["expires_at"],
                    }
                return httpx.Response(201, json=items)
            if request.method == "PATCH":
                body = json.loads(request.content.decode("utf-8"))
                bk = params["bucket_key"][0][3:]
                existing = self.usage_counters.get(bk, {"bucket_key": bk, "expires_at": _now_iso()})
                existing.update(body)
                self.usage_counters[bk] = existing
                return httpx.Response(200, json=[existing])

        if path.endswith("/rest/v1/study_packs"):
            if request.method == "GET":
                rows = [r for r in self.study_packs if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {
                        "id": item.get("id") or str(uuid4()),
                        "created_at": _now_iso(),
                        "view_count": 0,
                        **item,
                    }
                    self.study_packs.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)
            if request.method == "PATCH":
                body = json.loads(request.content.decode("utf-8"))
                updated = []
                for r in self.study_packs:
                    if self._matches(r, params):
                        r.update(body)
                        updated.append(r)
                return httpx.Response(200, json=updated)

        if path.endswith("/rest/v1/quiz_attempts"):
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {
                        "id": str(uuid4()),
                        "completed_at": _now_iso(),
                        **item,
                    }
                    self.quiz_attempts.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)

        return httpx.Response(404, json={"message": f"Unhandled mock route: {request.method} {path}"})


def _make_test_app(
    tmp_path,
    *,
    gemini_api_key: str = "test-server-key",
    rate_limit_chat_per_hour: int = 30,
):
    backend = FakeFolderChatSupabase()
    transport = httpx.MockTransport(backend.handle)
    mock_http = httpx.Client(transport=transport)
    sb = create_client(
        "https://mock.supabase.co",
        "service-role-key",
        options=ClientOptions(httpx_client=mock_http),
    )
    repo = CloudRepository(sb, "syllokite-pdfs", PdfLruCache(tmp_path / "cache", max_mb=50))
    cfg = Settings(
        supabase_url="https://mock.supabase.co",
        supabase_service_role_key="service-role-key",
        gemini_api_key=gemini_api_key,
        rate_limit_chat_per_hour=rate_limit_chat_per_hour,
    )
    test_app = api.create_app(cfg)
    owner = Account(str(uuid4()), "owner@example.test", "sess-owner")
    other = Account(str(uuid4()), "other@example.test", "sess-other")
    current_user: list[Account | None] = [owner]

    test_app.dependency_overrides[optional_account] = lambda: current_user[0]
    test_app.dependency_overrides[cloud_for] = lambda: repo
    return test_app, backend, owner, other, current_user


def test_folder_chat_ownership_validation_and_empty_folder(tmp_path) -> None:
    test_app, backend, owner, other, current_user = _make_test_app(tmp_path, gemini_api_key="")
    owner_folder = backend.seed_folder(user_id=owner.id, name="Web Dev")
    other_folder = backend.seed_folder(user_id=owner.id, name="Algorithms")
    other_doc = backend.seed_document(
        user_id=owner.id,
        folder_id=other_folder["id"],
        title="Sorting.pdf",
        pages=["Merge sort runs in O(n log n) time."],
    )

    with TestClient(test_app) as client:
        # Unauthenticated -> 401
        current_user[0] = None
        unauth = client.post(
            f"/api/folders/{owner_folder['id']}/chat",
            json={"message": "Summarize HTML"},
        )
        assert unauth.status_code == 401

        # Another user cannot access owner's folder -> 404
        current_user[0] = other
        forbidden = client.post(
            f"/api/folders/{owner_folder['id']}/chat",
            json={"message": "Summarize HTML"},
        )
        assert forbidden.status_code == 404
        assert forbidden.json()["code"] == "folder_not_found"

        # Empty folder -> 400
        current_user[0] = owner
        empty = client.post(
            f"/api/folders/{owner_folder['id']}/chat",
            json={"message": "Summarize HTML"},
        )
        assert empty.status_code == 400
        assert empty.json()["code"] == "empty_folder_chat"

        # Passing document_ids from a DIFFERENT folder -> filtered out -> 400
        cross_folder = client.post(
            f"/api/folders/{owner_folder['id']}/chat",
            json={"message": "Explain merge sort", "document_ids": [other_doc["id"]]},
        )
        assert cross_folder.status_code == 400
        assert cross_folder.json()["code"] == "empty_folder_chat"


def test_folder_chat_enforces_max_8_documents_limit(tmp_path) -> None:
    test_app, backend, owner, _, _ = _make_test_app(tmp_path, gemini_api_key="")
    folder = backend.seed_folder(user_id=owner.id, name="Machine Learning")
    docs = [
        backend.seed_document(
            user_id=owner.id,
            folder_id=folder["id"],
            title=f"Lecture {i}",
            pages=[f"Topic {i}: gradient descent optimization step {i}."],
        )
        for i in range(1, 11)
    ]

    with TestClient(test_app) as client:
        # Explicitly sending 9 document_ids -> 400 too_many_documents
        too_many = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={
                "message": "Compare gradient descent across lectures",
                "document_ids": [d["id"] for d in docs[:9]],
            },
        )
        assert too_many.status_code == 400
        assert too_many.json()["code"] == "too_many_documents"

        # Omitting document_ids auto-caps to first 8 documents
        auto_capped = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={"message": "Compare gradient descent across lectures"},
        )
        assert auto_capped.status_code == 200
        body = auto_capped.json()
        assert len(body["used_document_ids"]) == 8
        assert body["used_document_ids"] == [d["id"] for d in docs[:8]]


def test_folder_chat_multi_doc_synthesis_citations_context_cap_and_zero_pdf_open(
    tmp_path, monkeypatch
) -> None:
    def forbid_pdf_open(*_args, **_kwargs):
        raise AssertionError("pymupdf.open must NEVER be called by folder chat!")

    monkeypatch.setattr(pymupdf, "open", forbid_pdf_open)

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
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "answer": (
                            "**HTML ngữ nghĩa** mô tả ý nghĩa nội dung [1], còn **CSS Flexbox** "
                            "dùng để căn chỉnh bố cục 1 chiều trên trang [2]."
                        ),
                        "citations": [
                            {
                                "doc_index": 1,
                                "page": 1,
                                "quote": "Semantic HTML describes meaning rather than appearance",
                            },
                            {
                                "doc_index": 2,
                                "page": 2,
                                "quote": "CSS Flexbox aligns items along a single main axis",
                            },
                        ],
                    },
                    ensure_ascii=False,
                )
            )

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            captured.append({"api_key": api_key})
            self.models = FakeModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    test_app, backend, owner, _, _ = _make_test_app(tmp_path, gemini_api_key="server-key")
    folder = backend.seed_folder(user_id=owner.id, name="Web Platform")
    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lesson 1 HTML5",
        pages=[
            "Semantic HTML describes meaning rather than appearance. " + ("detail " * 800),
            "DOM tree parsing starts when bytes arrive from the server.",
        ],
    )
    doc2 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lesson 2 CSS3",
        pages=[
            "Box model consists of content, padding, border, and margin.",
            "CSS Flexbox aligns items along a single main axis. " + ("layout " * 800),
        ],
    )

    # Provide 8 history items; backend must cap to last 6 turns
    long_history = [
        {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turn number {i}"}
        for i in range(8)
    ]

    with TestClient(test_app) as client:
        res = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={
                "message": "So sánh vai trò của HTML ngữ nghĩa và CSS Flexbox",
                "document_ids": [doc1["id"], doc2["id"]],
                "history": long_history,
            },
            headers={"Accept-Language": "vi"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["ai_fallback"] is False
        assert body["fallback_reason"] is None
        assert body["used_document_ids"] == [doc1["id"], doc2["id"]]
        assert len(body["citations"]) == 2
        assert body["citations"][0]["index"] == 1
        assert body["citations"][0]["document_id"] == doc1["id"]
        assert body["citations"][0]["document_title"] == "Lesson 1 HTML5"
        assert body["citations"][0]["page"] == 1
        assert body["citations"][1]["index"] == 2
        assert body["citations"][1]["document_id"] == doc2["id"]
        assert body["citations"][1]["document_title"] == "Lesson 2 CSS3"
        assert body["citations"][1]["page"] == 2

    # Verify prompt structure, context <= 32,000 chars, history capped at 6, and Gemini 3.5 no temperature
    call = captured[1]
    assert call["model"] == "gemini-3.5-flash-lite"
    assert call["temperature"] is None
    assert "[DOC_1 | Lesson 1 HTML5 | tr." in call["contents"]
    assert "[DOC_2 | Lesson 2 CSS3 | tr." in call["contents"]
    assert "Turn number 0" not in call["contents"]
    assert "Turn number 1" not in call["contents"]
    assert "Turn number 2" in call["contents"]
    assert "Turn number 7" in call["contents"]
    # Extract DOCUMENT EXCERPTS section and verify <= 32,000 chars
    excerpts_match = re.search(
        r"DOCUMENT EXCERPTS:\n(.*?)\n\nRECENT CONVERSATION:",
        call["contents"],
        flags=re.DOTALL,
    )
    assert excerpts_match is not None
    assert len(excerpts_match.group(1)) <= MAX_FOLDER_CHAT_CHARS


def test_folder_chat_503_auto_fallback_and_offline_fallback(tmp_path, monkeypatch) -> None:
    seen_models: list[str] = []
    sleeps: list[float] = []
    monkeypatch.setattr(insights_service.time, "sleep", lambda sec: sleeps.append(sec))

    test_app, backend, owner, _, _ = _make_test_app(tmp_path, gemini_api_key="server-key")
    folder = backend.seed_folder(user_id=owner.id, name="Calculus")
    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lecture 1 Derivatives",
        pages=["The derivative measures instantaneous rate of change of a function."],
    )
    doc2 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lecture 2 Integrals",
        pages=["The definite integral accumulates the area under a rate of change curve."],
    )

    # 1. Primary 503 -> fallback gemini-3.1-flash-lite succeeds
    class FallbackModels:
        def generate_content(self, *, model, contents, config):
            seen_models.append(model)
            if model == "gemini-3.5-flash-lite":
                raise RuntimeError("503 UNAVAILABLE: overloaded")
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "answer": "Derivatives measure rate of change [1], while integrals accumulate it [2].",
                        "citations": [
                            {"doc_index": 1, "page": 1, "quote": "derivative measures instantaneous rate of change"},
                            {"doc_index": 2, "page": 1, "quote": "definite integral accumulates the area"},
                        ],
                    }
                )
            )

    class Client1:
        def __init__(self, api_key: str) -> None:
            self.models = FallbackModels()

    monkeypatch.setattr(insights_service.genai, "Client", Client1)

    with TestClient(test_app) as client:
        res1 = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={"message": "How do derivatives and integrals relate?"},
        )
        assert res1.status_code == 200
        body1 = res1.json()
        assert body1["ai_fallback"] is False
        assert seen_models == ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
        assert {c["document_id"] for c in body1["citations"]} == {doc1["id"], doc2["id"]}

        # 2. Both fail with 503 -> retries once after 1s -> deterministic multi-doc fallback
        seen_models.clear()

        class AlwaysFailModels:
            def generate_content(self, *, model, contents, config):
                seen_models.append(model)
                raise RuntimeError("503 UNAVAILABLE: still overloaded")

        class Client2:
            def __init__(self, api_key: str) -> None:
                self.models = AlwaysFailModels()

        monkeypatch.setattr(insights_service.genai, "Client", Client2)

        res2 = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={"message": "rate of change"},
            headers={"Accept-Language": "vi"},
        )
        assert res2.status_code == 200
        body2 = res2.json()
        assert body2["ai_fallback"] is True
        assert body2["fallback_reason"] and "503" in body2["fallback_reason"]
        assert len(body2["citations"]) == 2
        assert {c["document_id"] for c in body2["citations"]} == {doc1["id"], doc2["id"]}
        assert sleeps == [1.0]


def test_folder_chat_rate_limit_byok_and_quota_tracking(tmp_path, monkeypatch) -> None:
    class OkModels:
        def generate_content(self, *, model, contents, config):
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "answer": "Gradient descent minimizes convex loss [1].",
                        "citations": [{"doc_index": 1, "page": 1, "quote": "gradient descent minimizes convex loss"}],
                    }
                )
            )

    class OkClient:
        def __init__(self, api_key: str) -> None:
            self.models = OkModels()

    monkeypatch.setattr(insights_service.genai, "Client", OkClient)

    test_app, backend, owner, _, _ = _make_test_app(
        tmp_path,
        gemini_api_key="server-key",
        rate_limit_chat_per_hour=2,
    )
    folder = backend.seed_folder(user_id=owner.id, name="Optimization")
    backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Lecture 1",
        pages=["Gradient descent minimizes convex loss functions iteratively."],
    )

    with TestClient(test_app) as client:
        # 2 server-key calls succeed and increment quota
        for _ in range(2):
            ok = client.post(
                f"/api/folders/{folder['id']}/chat",
                json={"message": "What does gradient descent do?"},
            )
            assert ok.status_code == 200

        # 3rd server-key call hits 429 rate_limited
        limited = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={"message": "Third call blocked"},
        )
        assert limited.status_code == 429
        assert limited.json()["code"] == "rate_limited"

        # BYOK bypasses rate limit and does NOT increment server quota
        byok = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={"message": "BYOK question"},
            headers={"X-Gemini-Api-Key": "user-byok-key"},
        )
        assert byok.status_code == 200

        quota = client.get("/api/ai/quota").json()
        assert quota["rpd_used"] == 2
        assert quota["rpm_used"] == 2
        assert quota["is_byok"] is False
