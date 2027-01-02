from __future__ import annotations

import json
import logging
import re
from types import SimpleNamespace
from urllib.parse import parse_qs
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from supabase import ClientOptions, create_client

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.parser.lru_cache import PdfLruCache
from app.services import insights as insights_service
from app.storage import cloud as cloud_mod
from app.storage.cloud import CloudRepository, cloud_for, generate_invite_code
from tests.test_groups import FakeGroupsSupabaseBackend


class FakeFullSupabaseBackend(FakeGroupsSupabaseBackend):
    """Extends FakeGroupsSupabaseBackend with usage_counters and 006-unmigrated simulation."""

    def __init__(self) -> None:
        super().__init__()
        self.usage_counters: dict[str, dict] = {}
        self.simulate_006_missing: bool = False
        self.usage_counters_unavailable: bool = False

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = parse_qs(request.url.query.decode("utf-8"))

        # Simulate missing 006 columns when requested
        if self.simulate_006_missing:
            select_cols = ",".join(params.get("select", []))
            if path.endswith("/rest/v1/study_group_documents") and "share_owner_notes" in select_cols:
                return httpx.Response(
                    400,
                    json={
                        "code": "42703",
                        "message": 'column study_group_documents.share_owner_notes does not exist',
                    },
                )
            if path.endswith("/rest/v1/study_group_documents") and request.method in {"POST", "PATCH"}:
                body = json.loads(request.content.decode("utf-8"))
                if "share_owner_notes" in body:
                    return httpx.Response(
                        400,
                        json={
                            "code": "PGRST204",
                            "message": "Could not find the 'share_owner_notes' column of 'study_group_documents'",
                        },
                    )
            if path.endswith("/rest/v1/slide_notes"):
                if "selected_text" in select_cols or "rects_json" in select_cols:
                    return httpx.Response(
                        400,
                        json={
                            "code": "42703",
                            "message": 'column slide_notes.selected_text does not exist',
                        },
                    )
                if request.method == "POST":
                    body = json.loads(request.content.decode("utf-8"))
                    if "selected_text" in body or "rects_json" in body:
                        return httpx.Response(
                            400,
                            json={
                                "code": "PGRST204",
                                "message": "Could not find the 'selected_text' column of 'slide_notes'",
                            },
                        )

        # Persistent usage_counters table
        if path.endswith("/rest/v1/usage_counters"):
            if self.usage_counters_unavailable:
                return httpx.Response(
                    404,
                    json={"code": "PGRST205", "message": "Could not find the table 'public.usage_counters'"},
                )
            if request.method == "GET":
                rows = list(self.usage_counters.values())
                matched = [dict(r) for r in rows if self._matches(r, params)]
                if "limit" in params:
                    matched = matched[: int(params["limit"][0])]
                return httpx.Response(200, json=matched)
            if request.method == "POST":
                payload = json.loads(request.content.decode("utf-8"))
                row = {
                    "bucket_key": payload["bucket_key"],
                    "count": int(payload.get("count", 1)),
                    "expires_at": payload["expires_at"],
                }
                self.usage_counters[row["bucket_key"]] = row
                return httpx.Response(201, json=[dict(row)])
            if request.method == "PATCH":
                updates = json.loads(request.content.decode("utf-8"))
                updated = []
                for row in self.usage_counters.values():
                    if self._matches(row, params):
                        row.update(updates)
                        updated.append(dict(row))
                return httpx.Response(200, json=updated)

        return super().handle(request)


@pytest.fixture
def env(monkeypatch, tmp_path):
    backend = FakeFullSupabaseBackend()
    owner = Account(str(uuid4()), "alice@university.edu", "tok-alice", "Alice Tran")
    member = Account(str(uuid4()), "bob@university.edu", "tok-bob", "Bob Nguyen")
    member2 = Account(str(uuid4()), "carol@university.edu", "tok-carol", "Carol Pham")
    outsider = Account(str(uuid4()), "dave@university.edu", "tok-dave", "Dave Le")

    for acc in (owner, member, member2, outsider):
        backend.seed_profile(acc.id, acc.display_name)

    http = httpx.Client(transport=httpx.MockTransport(backend.handle))
    supa = create_client("https://example.test", "service-role-key", options=ClientOptions(httpx_client=http))
    repo = CloudRepository(supa, "syllokite-pdfs", PdfLruCache(str(tmp_path)))

    signed_app = api.create_app(
        Settings(
            _env_file=None,
            supabase_url="https://example.test",
            supabase_service_role_key="service-role-key",
            pdf_ticket_secret="a-test-secret-that-is-more-than-32-characters",
            gemini_api_key="server-gemini-secret-key",
        )
    )
    current = {"account": owner}
    signed_app.dependency_overrides[optional_account] = lambda: current["account"]
    signed_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)

    def as_user(acc: Account | None) -> None:
        current["account"] = acc

    with TestClient(signed_app) as test_client:
        yield test_client, as_user, backend, owner, member, member2, outsider, signed_app

    http.close()


def test_four_digit_invite_code_leading_zeros_collision_retry_and_join_rate_limit(env, monkeypatch) -> None:
    client, as_user, backend, owner, member, _, _, _ = env

    # Leading zeros preserved
    monkeypatch.setattr(cloud_mod.secrets, "randbelow", lambda _n: 7)
    assert generate_invite_code() == "0007"
    monkeypatch.setattr(cloud_mod.secrets, "randbelow", lambda _n: 0)
    assert generate_invite_code() == "0000"

    # First group gets "0042"; second group collides 3 times on "0042" then succeeds with "0099"
    seq = iter([42, 42, 42, 42, 99])
    monkeypatch.setattr(cloud_mod.secrets, "randbelow", lambda _n: next(seq))

    g1 = client.post("/api/groups", json={"name": "Group One"})
    assert g1.status_code == 201
    assert g1.json()["invite_code"] == "0042"
    assert g1.json()["max_members"] == 8

    g2 = client.post("/api/groups", json={"name": "Group Two"})
    assert g2.status_code == 201
    assert g2.json()["invite_code"] == "0099"

    # Join brute-force rate limit: 8 attempts allowed within 60s, 9th returns 429 join_rate_limited
    as_user(member)
    for attempt in range(8):
        guess = f"{1000 + attempt:04d}"
        res = client.post("/api/groups/join", json={"invite_code": guess})
        assert res.status_code == 404
        assert res.json()["code"] == "group_not_found"

    blocked = client.post("/api/groups/join", json={"invite_code": "0042"})
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "join_rate_limited"
    assert int(blocked.headers["retry-after"]) >= 1

    # Verify the rate-limit bucket was persisted in usage_counters
    assert any(k.startswith(f"group:join:u:{member.id}:") for k in backend.usage_counters)


def test_share_owner_notes_toggle_permissions_and_visibility(env) -> None:
    client, as_user, backend, owner, member, member2, outsider, _ = env

    # Owner creates group; member and member2 join
    group = client.post("/api/groups", json={"name": "ML Seminar", "max_members": 8}).json()
    group_id = group["id"]
    as_user(member)
    assert client.post("/api/groups/join", json={"invite_code": group["invite_code"]}).status_code == 200
    as_user(member2)
    assert client.post("/api/groups/join", json={"invite_code": group["invite_code"]}).status_code == 200

    # Member shares THEIR own document into owner's group to test document-owner vs group-owner distinction
    as_user(member)
    member_doc = backend.seed_document(user_id=member.id, title="Member Lecture Notes")
    doc_id = member_doc["id"]
    share_res = client.post(
        f"/api/groups/{group_id}/documents",
        json={"document_id": doc_id, "share_owner_notes": False},
    )
    assert share_res.status_code == 200
    assert share_res.json()["share_owner_notes"] is False

    # Member (doc owner) creates a personal highlight note on page 1
    owner_personal = client.post(
        f"/api/documents/{doc_id}/notes",
        json={
            "page_number": 1,
            "content": "My private exam hint on page 1",
            "color": "blue",
            "selected_text": "Gradient descent updates parameters",
            "rects_json": [{"x": 0.1, "y": 0.2, "width": 0.45, "height": 0.03}],
        },
    )
    assert owner_personal.status_code == 201
    p_note = owner_personal.json()
    assert p_note["group_id"] is None
    assert p_note["source"] == "personal"
    assert p_note["color"] == "blue"
    assert p_note["selected_text"] == "Gradient descent updates parameters"
    assert len(p_note["rects_json"]) == 1

    # Member2 creates a personal note (should NEVER leak to group) and a group note
    as_user(member2)
    member2_personal = client.post(
        f"/api/documents/{doc_id}/notes",
        json={"page_number": 1, "content": "Carol private thought", "color": "pink"},
    )
    assert member2_personal.status_code == 201
    assert member2_personal.json()["source"] == "personal"

    group_note = client.post(
        f"/api/documents/{doc_id}/notes",
        json={
            "page_number": 1,
            "group_id": group_id,
            "content": "Group discussion note",
            "color": "mint",
            "selected_text": "loss gradient",
            "rects_json": [{"x": 0.2, "y": 0.3, "width": 0.2, "height": 0.025}],
        },
    )
    assert group_note.status_code == 201
    g_note = group_note.json()
    assert g_note["group_id"] == group_id
    assert g_note["source"] == "group"

    # With share_owner_notes=False, group notes view shows ONLY group note
    notes_off = client.get(f"/api/documents/{doc_id}/notes", params={"group_id": group_id})
    assert notes_off.status_code == 200
    assert [n["id"] for n in notes_off.json()] == [g_note["id"]]

    # Group owner (Alice) is NOT the document owner -> PATCH must be rejected with 403
    as_user(owner)
    forbidden_toggle = client.patch(
        f"/api/groups/{group_id}/documents/{doc_id}",
        json={"share_owner_notes": True},
    )
    assert forbidden_toggle.status_code == 403
    assert forbidden_toggle.json()["code"] == "not_document_owner"

    # Document owner (Bob) toggles share_owner_notes -> True
    as_user(member)
    toggle_on = client.patch(
        f"/api/groups/{group_id}/documents/{doc_id}",
        json={"share_owner_notes": True},
    )
    assert toggle_on.status_code == 200
    assert toggle_on.json() == {
        "group_id": group_id,
        "document_id": doc_id,
        "share_owner_notes": True,
    }

    # Group detail reflects owner_id and share_owner_notes=True
    detail = client.get(f"/api/groups/{group_id}").json()
    assert detail["documents"][0]["owner_id"] == member.id
    assert detail["documents"][0]["share_owner_notes"] is True

    # Now member2 sees group note + document owner's personal note (newest first), NOT Carol's personal note
    as_user(member2)
    notes_on = client.get(f"/api/documents/{doc_id}/notes", params={"group_id": group_id})
    assert notes_on.status_code == 200
    items = notes_on.json()
    assert [n["id"] for n in items] == [g_note["id"], p_note["id"]]
    assert [n["source"] for n in items] == ["group", "personal"]

    # Without group_id, member2 sees ONLY member2's own personal note
    my_personal = client.get(f"/api/documents/{doc_id}/notes")
    assert my_personal.status_code == 200
    assert [n["id"] for n in my_personal.json()] == [member2_personal.json()["id"]]

    # Outsider cannot read or create notes on the document
    as_user(outsider)
    assert client.get(f"/api/documents/{doc_id}/notes").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/notes", params={"group_id": group_id}).status_code == 404


def test_document_notes_validation_permissions_and_unmigrated_fallback(env) -> None:
    client, as_user, backend, owner, member, _, _, _ = env

    group = client.post("/api/groups", json={"name": "Notes Lab"}).json()
    group_id = group["id"]
    doc = backend.seed_document(user_id=owner.id, title="Linear Algebra")
    doc_id = doc["id"]
    client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id})

    as_user(member)
    client.post("/api/groups/join", json={"invite_code": group["invite_code"]})

    # Validation: >32 rects, invalid rect bounds, >500 selected_text -> 422
    too_many_rects = [{"x": 0.1, "y": 0.1, "width": 0.1, "height": 0.02} for _ in range(33)]
    assert (
        client.post(
            f"/api/documents/{doc_id}/notes",
            json={"page_number": 1, "content": "Too many rects", "rects_json": too_many_rects},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/documents/{doc_id}/notes",
            json={
                "page_number": 1,
                "content": "Zero width",
                "rects_json": [{"x": 0.1, "y": 0.1, "width": 0.0, "height": 0.02}],
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/documents/{doc_id}/notes",
            json={"page_number": 1, "content": "Long quote", "selected_text": "x" * 501},
        ).status_code
        == 422
    )

    # Member creates personal note & group note
    p_note = client.post(
        f"/api/documents/{doc_id}/notes",
        json={"page_number": 2, "content": "Bob personal note", "color": "pink"},
    ).json()
    g_note = client.post(
        f"/api/documents/{doc_id}/notes",
        json={"page_number": 2, "group_id": group_id, "content": "Bob group note", "color": "yellow"},
    ).json()

    # Group owner (Alice) CANNOT delete Bob's personal note (403), CAN delete Bob's group note (200)
    as_user(owner)
    assert client.delete(f"/api/documents/{doc_id}/notes/{p_note['id']}").status_code == 403
    del_group = client.delete(f"/api/documents/{doc_id}/notes/{g_note['id']}")
    assert del_group.status_code == 200
    assert del_group.json() == {"deleted": True}

    # Bob CAN delete his own personal note
    as_user(member)
    del_personal = client.delete(f"/api/documents/{doc_id}/notes/{p_note['id']}")
    assert del_personal.status_code == 200
    assert del_personal.json() == {"deleted": True}

    # Graceful fallback when migration 006 columns do not exist yet
    backend.simulate_006_missing = True
    assert client.get(f"/api/documents/{doc_id}/notes").json() == []
    assert client.get(f"/api/documents/{doc_id}/notes", params={"group_id": group_id}).json() == []
    detail = client.get(f"/api/groups/{group_id}").json()
    assert detail["documents"][0]["share_owner_notes"] is False

    # Graceful fallback when slide_notes / group tables do not exist yet
    backend.simulate_006_missing = False
    backend.groups_table_error = (
        404,
        {"code": "PGRST205", "message": "Could not find the table 'public.slide_notes' in the schema cache"},
    )
    as_user(owner)
    assert client.get(f"/api/documents/{doc_id}/notes").json() == []
    assert client.get(f"/api/documents/{doc_id}/notes", params={"group_id": group_id}).json() == []


def test_gemini_35_omits_temperature_and_429_auto_fallback(monkeypatch, caplog) -> None:
    calls: list[dict] = []

    class FakeModels:
        def generate_content(self, *, model, contents, config):
            calls.append({"model": model, "temperature": getattr(config, "temperature", None)})
            if model == "gemini-3.5-flash-lite":
                err = RuntimeError("429 RESOURCE_EXHAUSTED: Quota exceeded for gemini-3.5-flash-lite secret-k")
                err.status_code = 429  # type: ignore[attr-defined]
                raise err
            return SimpleNamespace(text='{"ok": true}')

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            self.models = FakeModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    api_calls = 0

    def count_call() -> None:
        nonlocal api_calls
        api_calls += 1

    with caplog.at_level(logging.WARNING):
        text, used_fallback = insights_service.call_gemini_text(
            "secret-k",
            "gemini-3.5-flash-lite",
            "Say ok",
            json_mode=True,
            temperature=0.25,
            fallback_model="gemini-3.1-flash-lite",
            on_api_call=count_call,
        )

    assert used_fallback is False
    assert text == '{"ok": true}'
    assert api_calls == 2
    assert calls == [
        {"model": "gemini-3.5-flash-lite", "temperature": None},
        {"model": "gemini-3.1-flash-lite", "temperature": 0.25},
    ]
    warn_text = "\n".join(rec.getMessage() for rec in caplog.records)
    assert "gemini-3.1-flash-lite" in warn_text
    assert "secret-k" not in warn_text


def test_ai_quota_endpoint_and_server_vs_byok_tracking(env, monkeypatch) -> None:
    client, as_user, backend, owner, _, _, _, _ = env
    doc = backend.seed_document(user_id=owner.id, title="Quota Tracking Slides")
    doc_id = doc["id"]

    # Requires authentication
    as_user(None)
    assert client.get("/api/ai/quota").status_code == 401

    as_user(owner)
    initial = client.get("/api/ai/quota")
    assert initial.status_code == 200
    assert initial.json() == {
        "model": "gemini-3.5-flash-lite",
        "fallback_model": "gemini-3.1-flash-lite",
        "rpd_used": 0,
        "rpd_limit": 500,
        "rpm_used": 0,
        "rpm_limit": 15,
        "is_byok": False,
    }

    # With BYOK header -> is_byok=True
    byok_quota = client.get("/api/ai/quota", headers={"X-Gemini-Api-Key": "my-own-key"})
    assert byok_quota.status_code == 200
    assert byok_quota.json()["is_byok"] is True

    class FakeModels:
        def generate_content(self, *, model, contents, config):
            if "PAGE PREVIEWS" in contents:
                return SimpleNamespace(text=json.dumps([{"title": "Intro", "page": 1, "children": []}]))
            return SimpleNamespace(
                text=json.dumps({"answer": "Gradient descent minimizes loss [p. 1].", "citations": []})
            )

    class FakeClient:
        def __init__(self, api_key: str) -> None:
            self.models = FakeModels()

    monkeypatch.setattr(insights_service.genai, "Client", FakeClient)

    # 1. Server-key TOC call increments RPD and RPM by 1
    toc_res = client.post(f"/api/documents/{doc_id}/toc")
    assert toc_res.status_code == 200
    assert toc_res.json()["ai_fallback"] is False

    # 2. Server-key Chat call increments RPD and RPM by 1 (total = 2)
    chat_res = client.post(
        "/api/chat",
        json={"document_id": doc_id, "question": "What does gradient descent do?"},
    )
    assert chat_res.status_code == 200
    assert chat_res.json()["ai_fallback"] is False

    # 3. BYOK Chat call does NOT increment server quota
    byok_chat = client.post(
        "/api/chat",
        json={"document_id": doc_id, "question": "BYOK question"},
        headers={"X-Gemini-Api-Key": "user-byok-key"},
    )
    assert byok_chat.status_code == 200

    after = client.get("/api/ai/quota").json()
    assert after["rpd_used"] == 2
    assert after["rpm_used"] == 2
    assert after["is_byok"] is False

    # Verify bucket keys follow Pacific RPD and minute RPM formats in usage_counters
    assert any(re.fullmatch(r"ai:rpd:\d{4}-\d{2}-\d{2}", k) for k in backend.usage_counters)
    assert any(re.fullmatch(r"ai:rpm:\d{12}", k) for k in backend.usage_counters)

    # Also verify memory fallback works cleanly if usage_counters table is unavailable
    backend.usage_counters_unavailable = True
    chat_mem = client.post(
        "/api/chat",
        json={"document_id": doc_id, "question": "Memory fallback check"},
    )
    assert chat_mem.status_code == 200
    mem_quota = client.get("/api/ai/quota").json()
    assert mem_quota["rpd_used"] == 1
    assert mem_quota["rpm_used"] == 1


def test_ai_responses_include_actual_fallback_model_and_skip_precall_errors(env, monkeypatch) -> None:
    client, as_user, backend, owner, _, _, _, _ = env
    doc = backend.seed_document(user_id=owner.id, title="Fallback Model Tracking")
    doc_id = doc["id"]
    as_user(owner)

    # 1. Pre-call client initialization error must NOT increment usage_counters
    class BrokenClient:
        def __init__(self, api_key: str) -> None:
            raise RuntimeError("Client init failed before reaching model")

    monkeypatch.setattr(insights_service.genai, "Client", BrokenClient)
    err_chat = client.post(
        "/api/chat",
        json={"document_id": doc_id, "question": "Does this count?"},
    )
    assert err_chat.status_code == 200
    assert err_chat.json()["ai_fallback"] is True
    assert err_chat.json()["model_used"] is None
    assert client.get("/api/ai/quota").json()["rpd_used"] == 0

    # 2. Primary 404 -> falls back to gemini-3.1-flash-lite: counts ONLY 1 call & reports actual model_used + usage
    class FallbackModels:
        def generate_content(self, *, model, contents, config):
            if model == "gemini-3.5-flash-lite":
                err = RuntimeError("404 NOT_FOUND: model not found")
                err.status_code = 404  # type: ignore[attr-defined]
                raise err
            return SimpleNamespace(
                text=json.dumps({"answer": "Gradient descent minimizes loss [1].", "citations": []}),
                usage_metadata=SimpleNamespace(
                    prompt_token_count=120,
                    candidates_token_count=45,
                    total_token_count=165,
                ),
            )

    class FallbackClient:
        def __init__(self, api_key: str) -> None:
            self.models = FallbackModels()

    monkeypatch.setattr(insights_service.genai, "Client", FallbackClient)
    ok_chat = client.post(
        "/api/chat",
        json={"document_id": doc_id, "question": "Explain gradient descent"},
    )
    assert ok_chat.status_code == 200
    body = ok_chat.json()
    assert body["ai_fallback"] is False
    assert body["model_used"] == "gemini-3.1-flash-lite"
    assert body["usage"] == {"prompt_tokens": 120, "output_tokens": 45, "total_tokens": 165}
    # 404 on primary must not increment quota; only the successful fallback call increments once
    assert client.get("/api/ai/quota").json()["rpd_used"] == 1

