from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone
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
from app.parser.lru_cache import PdfLruCache
from app.storage.cloud import (
    CloudRepository,
    GROUPS_NOT_MIGRATED_CODE,
    GROUPS_NOT_MIGRATED_DETAIL,
    cloud_for,
)


def _make_pdf_bytes(pages: list[str]) -> bytes:
    doc = pymupdf.open()
    for text in pages:
        page = doc.new_page(width=595, height=842)
        if text:
            page.insert_text((72, 90), text, fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


class FakeGroupsSupabaseBackend:
    """In-memory PostgREST + Storage simulator covering study groups, notes, docs, packs, insights, and chat."""

    def __init__(self) -> None:
        self._tick = 0
        self.profiles: dict[str, dict] = {}
        self.documents: list[dict] = []
        self.chunks: list[dict] = []
        self.insights: list[dict] = []
        self.study_packs: list[dict] = []
        self.chat_sessions: list[dict] = []
        self.chat_messages: list[dict] = []
        self.flashcard_progress: list[dict] = []
        self.quiz_attempts: list[dict] = []
        self.pdf_deletions: list[dict] = []
        self.pdf_blobs: dict[str, bytes] = {}

        self.study_groups: list[dict] = []
        self.study_group_members: list[dict] = []
        self.study_group_documents: list[dict] = []
        self.slide_notes: list[dict] = []

        self.groups_table_error: tuple[int, dict] | None = None

    def _next_iso(self) -> str:
        self._tick += 1
        base = datetime(2026, 12, 28, 12, 0, 0, tzinfo=timezone.utc)
        return (base + timedelta(seconds=self._tick)).isoformat()

    def seed_profile(self, user_id: str, display_name: str, *, is_demo: bool = False) -> dict:
        row = {
            "id": user_id,
            "display_name": display_name,
            "is_demo": is_demo,
            "preferred_locale": "en",
            "preferred_theme": "light",
        }
        self.profiles[user_id] = row
        return row

    def seed_document(
        self,
        *,
        user_id: str,
        title: str = "CS229 Lecture 1",
        pages: list[str] | None = None,
    ) -> dict:
        doc_id = str(uuid4())
        now = self._next_iso()
        page_texts = pages or [
            "Gradient descent updates parameters opposite to the loss gradient.",
            "Learning rate controls convergence stability across convex valleys.",
            "Regularization prevents overfitting on limited training datasets.",
        ]
        pdf_bytes = _make_pdf_bytes(page_texts)
        storage_path = f"{user_id}/{doc_id}.pdf"
        self.pdf_blobs[storage_path] = pdf_bytes
        row = {
            "id": doc_id,
            "user_id": user_id,
            "sha256": hashlib.sha256(pdf_bytes).hexdigest(),
            "title": title,
            "page_count": len(page_texts),
            "token_estimate": 150,
            "toc_json": [],
            "storage_path": storage_path,
            "is_scanned_like": False,
            "is_sample": False,
            "status": "ready",
            "created_at": now,
            "last_accessed_at": now,
            "is_seed_protected": False,
            "folder_id": None,
        }
        self.documents.append(row)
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
        return row

    def seed_pack(
        self,
        *,
        user_id: str,
        document_id: str,
        title: str = "Owner Study Pack",
        is_public: bool = False,
    ) -> dict:
        now = self._next_iso()
        row = {
            "id": str(uuid4()),
            "user_id": user_id,
            "document_id": document_id,
            "title": title,
            "start_page": 1,
            "end_page": 3,
            "summary_md": "## Key Points\n- Gradient descent minimizes loss.",
            "flashcards": [
                {"q": "What does gradient descent update?", "a": "Model parameters.", "page": 1},
                {"q": "What does learning rate control?", "a": "Step size.", "page": 2},
            ],
            "quizzes": [
                {
                    "question": "Which direction does gradient descent move?",
                    "options": ["Opposite to gradient", "Along gradient", "Randomly", "Nowhere"],
                    "answer_idx": 0,
                    "explanation": "Steepest descent is the negative gradient.",
                    "page": 1,
                }
            ],
            "is_public": is_public,
            "edit_token": str(uuid4()),
            "view_count": 0,
            "created_at": now,
            "locale": "en",
        }
        self.study_packs.append(row)
        return row

    def _matches(self, row: dict, params: dict[str, list[str]]) -> bool:
        for key, values in params.items():
            if key in {"select", "order", "limit", "offset"}:
                continue
            if key == "or":
                expr = values[0].strip("()")
                clauses = [c.strip() for c in expr.split(",") if c.strip()]
                matched_any = False
                for clause in clauses:
                    col, op, expected = clause.split(".", 2)
                    if op == "eq":
                        actual = row.get(col)
                        if expected in {"true", "false"}:
                            if bool(actual) == (expected == "true"):
                                matched_any = True
                        elif str(actual) == expected:
                            matched_any = True
                if not matched_any:
                    return False
                continue
            for expr in values:
                if expr == "is.null":
                    if row.get(key) is not None:
                        return False
                elif expr.startswith("eq."):
                    expected = expr[3:]
                    actual = row.get(key)
                    if expected in {"true", "false"}:
                        if bool(actual) != (expected == "true"):
                            return False
                    elif str(actual) != expected:
                        return False
                elif expr.startswith("in.(") and expr.endswith(")"):
                    raw_items = expr[4:-1]
                    allowed = {item.strip().strip('"') for item in raw_items.split(",") if item.strip()}
                    if str(row.get(key)) not in allowed:
                        return False
        return True

    def _apply_order_and_limit(self, rows: list[dict], params: dict[str, list[str]]) -> list[dict]:
        result = list(rows)
        if "order" in params:
            for order_spec in reversed(params["order"]):
                parts = order_spec.split(".")
                col = parts[0]
                desc = len(parts) > 1 and parts[1] == "desc"
                result.sort(key=lambda r: (r.get(col) or ""), reverse=desc)
        if "limit" in params:
            result = result[: int(params["limit"][0])]
        return result

    def _crud_table(
        self,
        table_name: str,
        rows: list[dict],
        request: httpx.Request,
        params: dict[str, list[str]],
        *,
        on_insert=None,
        on_delete=None,
    ) -> httpx.Response:
        if request.method == "GET":
            matched = [dict(r) for r in rows if self._matches(r, params)]
            matched = self._apply_order_and_limit(matched, params)
            return httpx.Response(200, json=matched)

        if request.method == "POST":
            payload = json.loads(request.content.decode("utf-8"))
            if on_insert is not None:
                return on_insert(payload)
            row = dict(payload)
            row.setdefault("id", str(uuid4()))
            row.setdefault("created_at", self._next_iso())
            rows.append(row)
            return httpx.Response(201, json=[dict(row)])

        if request.method == "PATCH":
            updates = json.loads(request.content.decode("utf-8"))
            updated = []
            for row in rows:
                if self._matches(row, params):
                    if (
                        table_name == "study_groups"
                        and "invite_code" in updates
                        and any(
                            g["id"] != row["id"] and g["invite_code"] == updates["invite_code"]
                            for g in self.study_groups
                        )
                    ):
                        return httpx.Response(
                            409,
                            json={"code": "23505", "message": "duplicate key value violates unique constraint"},
                        )
                    row.update(updates)
                    updated.append(dict(row))
            return httpx.Response(200, json=updated)

        if request.method == "DELETE":
            kept = []
            deleted = []
            for row in rows:
                if self._matches(row, params):
                    deleted.append(dict(row))
                else:
                    kept.append(row)
            rows[:] = kept
            if on_delete is not None:
                on_delete(deleted)
            return httpx.Response(200, json=deleted)

        return httpx.Response(405, json={"message": "Method not allowed"})

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = parse_qs(request.url.query.decode("utf-8"))

        # Storage download
        if "/storage/v1/object/" in path and request.method == "GET":
            suffix = path.split("/storage/v1/object/", 1)[1]
            # Format: <bucket>/<user_id>/<doc_id>.pdf
            parts = suffix.split("/", 1)
            blob_key = parts[1] if len(parts) == 2 else suffix
            if blob_key in self.pdf_blobs:
                return httpx.Response(200, content=self.pdf_blobs[blob_key], headers={"content-type": "application/pdf"})
            return httpx.Response(404, json={"message": "Object not found"})

        # RPCs
        if path.endswith("/rest/v1/rpc/syllokite_record_turn"):
            body = json.loads(request.content.decode("utf-8"))
            user_id = body["p_user"]
            doc_id = body["p_document"]
            session = next(
                (s for s in self.chat_sessions if s["user_id"] == user_id and s["document_id"] == doc_id),
                None,
            )
            if not session:
                session = {
                    "id": str(uuid4()),
                    "user_id": user_id,
                    "document_id": doc_id,
                    "title": body["p_title"],
                    "updated_at": self._next_iso(),
                }
                self.chat_sessions.append(session)
            self.chat_messages.append(
                {
                    "id": str(uuid4()),
                    "session_id": session["id"],
                    "user_id": user_id,
                    "role": "user",
                    "mode": body["p_mode"],
                    "content": body["p_question"],
                    "citations": [],
                    "created_at": self._next_iso(),
                }
            )
            self.chat_messages.append(
                {
                    "id": str(uuid4()),
                    "session_id": session["id"],
                    "user_id": user_id,
                    "role": "assistant",
                    "mode": body["p_mode"],
                    "content": body["p_reply"],
                    "citations": body["p_citations"],
                    "created_at": self._next_iso(),
                }
            )
            return httpx.Response(200, json=None)

        if path.endswith("/rest/v1/rpc/syllokite_mark_card"):
            body = json.loads(request.content.decode("utf-8"))
            row = next(
                (
                    r
                    for r in self.flashcard_progress
                    if r["user_id"] == body["p_user"]
                    and r["pack_id"] == body["p_pack"]
                    and r["card_index"] == body["p_index"]
                ),
                None,
            )
            now = self._next_iso()
            if row:
                if row["status"] != body["p_status"]:
                    row["review_count"] += 1
                    row["last_reviewed_at"] = now
                row["status"] = body["p_status"]
            else:
                row = {
                    "user_id": body["p_user"],
                    "pack_id": body["p_pack"],
                    "card_index": body["p_index"],
                    "status": body["p_status"],
                    "review_count": 1,
                    "last_reviewed_at": now,
                }
                self.flashcard_progress.append(row)
            return httpx.Response(200, json=[dict(row)])

        # Group tables (subject to unmigrated error simulation)
        for group_table in ("study_groups", "study_group_members", "study_group_documents", "slide_notes"):
            if path.endswith(f"/rest/v1/{group_table}"):
                if self.groups_table_error is not None:
                    status, err = self.groups_table_error
                    return httpx.Response(status, json=err)

                if group_table == "study_groups":
                    def insert_group(payload: dict) -> httpx.Response:
                        if any(g["invite_code"] == payload["invite_code"] for g in self.study_groups):
                            return httpx.Response(
                                409,
                                json={"code": "23505", "message": "duplicate invite_code"},
                            )
                        row = {
                            "id": payload.get("id") or str(uuid4()),
                            "name": payload["name"],
                            "subject": payload.get("subject"),
                            "invite_code": payload["invite_code"],
                            "max_members": payload.get("max_members", 8),
                            "owner_id": payload["owner_id"],
                            "created_at": self._next_iso(),
                        }
                        self.study_groups.append(row)
                        return httpx.Response(201, json=[dict(row)])

                    def cascade_delete_group(deleted: list[dict]) -> None:
                        deleted_ids = {g["id"] for g in deleted}
                        self.study_group_members[:] = [
                            m for m in self.study_group_members if m["group_id"] not in deleted_ids
                        ]
                        self.study_group_documents[:] = [
                            d for d in self.study_group_documents if d["group_id"] not in deleted_ids
                        ]
                        self.slide_notes[:] = [
                            n for n in self.slide_notes if n["group_id"] not in deleted_ids
                        ]

                    return self._crud_table(
                        group_table,
                        self.study_groups,
                        request,
                        params,
                        on_insert=insert_group,
                        on_delete=cascade_delete_group,
                    )

                if group_table == "study_group_members":
                    def insert_member(payload: dict) -> httpx.Response:
                        if any(
                            m["group_id"] == payload["group_id"] and m["user_id"] == payload["user_id"]
                            for m in self.study_group_members
                        ):
                            return httpx.Response(409, json={"code": "23505", "message": "duplicate member"})
                        row = {
                            "group_id": payload["group_id"],
                            "user_id": payload["user_id"],
                            "role": payload.get("role", "member"),
                            "joined_at": self._next_iso(),
                        }
                        self.study_group_members.append(row)
                        return httpx.Response(201, json=[dict(row)])

                    return self._crud_table(
                        group_table,
                        self.study_group_members,
                        request,
                        params,
                        on_insert=insert_member,
                    )

                if group_table == "study_group_documents":
                    def insert_shared_doc(payload: dict) -> httpx.Response:
                        if any(
                            d["group_id"] == payload["group_id"] and d["document_id"] == payload["document_id"]
                            for d in self.study_group_documents
                        ):
                            return httpx.Response(409, json={"code": "23505", "message": "duplicate doc"})
                        row = {
                            "group_id": payload["group_id"],
                            "document_id": payload["document_id"],
                            "shared_by": payload["shared_by"],
                            "shared_at": self._next_iso(),
                            "share_owner_notes": bool(payload.get("share_owner_notes", False)),
                        }
                        self.study_group_documents.append(row)
                        return httpx.Response(201, json=[dict(row)])

                    return self._crud_table(
                        group_table,
                        self.study_group_documents,
                        request,
                        params,
                        on_insert=insert_shared_doc,
                    )

                if group_table == "slide_notes":
                    def insert_note(payload: dict) -> httpx.Response:
                        row = {
                            "id": str(uuid4()),
                            "group_id": payload.get("group_id"),
                            "document_id": payload["document_id"],
                            "page_number": payload["page_number"],
                            "author_id": payload["author_id"],
                            "author_name": payload["author_name"],
                            "content": payload["content"],
                            "color": payload.get("color", "yellow"),
                            "selected_text": payload.get("selected_text"),
                            "rects_json": payload.get("rects_json"),
                            "created_at": self._next_iso(),
                        }
                        self.slide_notes.append(row)
                        return httpx.Response(201, json=[dict(row)])

                    return self._crud_table(
                        group_table,
                        self.slide_notes,
                        request,
                        params,
                        on_insert=insert_note,
                    )

        # Core tables
        if path.endswith("/rest/v1/profiles"):
            return self._crud_table("profiles", list(self.profiles.values()), request, params)

        if path.endswith("/rest/v1/documents"):
            return self._crud_table("documents", self.documents, request, params)

        if path.endswith("/rest/v1/document_chunks") and request.method == "GET":
            matched = [dict(r) for r in self.chunks if self._matches(r, params)]
            matched.sort(key=lambda r: (r["page_number"], r["chunk_index"]))
            range_hdr = request.headers.get("range")
            if range_hdr and "-" in range_hdr:
                start_s, end_s = range_hdr.split("-", 1)
                matched = matched[int(start_s) : int(end_s) + 1]
            return httpx.Response(200, json=matched)

        if path.endswith("/rest/v1/document_insights"):
            def insert_insight(payload: dict) -> httpx.Response:
                if any(r["document_id"] == payload["document_id"] for r in self.insights):
                    return httpx.Response(409, json={"code": "23505", "message": "duplicate document_id"})
                row = {
                    "id": str(uuid4()),
                    "document_id": payload["document_id"],
                    "user_id": payload["user_id"],
                    "toc_json": payload.get("toc_json"),
                    "summary_md": payload.get("summary_md"),
                    "mindmap_json": payload.get("mindmap_json"),
                    "updated_at": payload.get("updated_at") or self._next_iso(),
                }
                self.insights.append(row)
                return httpx.Response(201, json=[dict(row)])

            return self._crud_table(
                "document_insights", self.insights, request, params, on_insert=insert_insight
            )

        if path.endswith("/rest/v1/study_packs"):
            return self._crud_table("study_packs", self.study_packs, request, params)

        if path.endswith("/rest/v1/chat_sessions"):
            return self._crud_table("chat_sessions", self.chat_sessions, request, params)

        if path.endswith("/rest/v1/chat_messages"):
            return self._crud_table("chat_messages", self.chat_messages, request, params)

        if path.endswith("/rest/v1/flashcard_progress"):
            return self._crud_table("flashcard_progress", self.flashcard_progress, request, params)

        if path.endswith("/rest/v1/quiz_attempts"):
            def insert_attempt(payload: dict) -> httpx.Response:
                row = {
                    "id": str(uuid4()),
                    **payload,
                    "completed_at": self._next_iso(),
                }
                self.quiz_attempts.append(row)
                return httpx.Response(201, json=[dict(row)])

            return self._crud_table(
                "quiz_attempts", self.quiz_attempts, request, params, on_insert=insert_attempt
            )

        if path.endswith("/rest/v1/pdf_deletions"):
            return self._crud_table("pdf_deletions", self.pdf_deletions, request, params)

        return httpx.Response(404, json={"message": f"Unhandled mock route: {request.method} {path}"})


@pytest.fixture
def groups_env(monkeypatch, tmp_path):
    backend = FakeGroupsSupabaseBackend()
    owner = Account(str(uuid4()), "alice@university.edu", "tok-alice", "Alice Tran")
    member = Account(str(uuid4()), "bob@university.edu", "tok-bob", "Bob Nguyen")
    member2 = Account(str(uuid4()), "carol@university.edu", "tok-carol", "")
    outsider = Account(str(uuid4()), "dave@university.edu", "tok-dave", "Dave Le")

    backend.seed_profile(owner.id, "Alice Tran")
    backend.seed_profile(member.id, "Bob Nguyen")
    backend.seed_profile(member2.id, "Student")
    backend.seed_profile(outsider.id, "Dave Le")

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
    current = {"account": owner}
    signed_app.dependency_overrides[optional_account] = lambda: current["account"]
    signed_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)

    def as_user(acc: Account | None) -> None:
        current["account"] = acc

    with TestClient(signed_app) as test_client:
        yield test_client, as_user, backend, owner, member, member2, outsider

    http.close()


def test_group_lifecycle_join_limit_regenerate_leave_kick_delete(groups_env) -> None:
    client, as_user, backend, owner, member, member2, outsider = groups_env

    # Validation errors
    assert client.post("/api/groups", json={"name": "   "}).status_code == 422
    assert client.post("/api/groups", json={"name": "x" * 81}).status_code == 422
    assert client.post("/api/groups", json={"name": "Valid", "max_members": 1}).status_code == 422
    assert client.post("/api/groups", json={"name": "Valid", "max_members": 9}).status_code == 422

    # Default group size is 8 when omitted
    default_res = client.post("/api/groups", json={"name": "Default Cap Group"})
    assert default_res.status_code == 201
    default_group = default_res.json()
    assert default_group["max_members"] == 8
    assert client.delete(f"/api/groups/{default_group['id']}").status_code == 200

    # Create group (max_members = 2 to test full-limit easily)
    create_res = client.post(
        "/api/groups",
        json={"name": "  CS229 Study Squad  ", "subject": " Machine Learning ", "max_members": 2},
    )
    assert create_res.status_code == 201
    group = create_res.json()
    assert group["name"] == "CS229 Study Squad"
    assert group["subject"] == "Machine Learning"
    assert group["max_members"] == 2
    assert group["owner_id"] == owner.id
    assert group["role"] == "owner"
    assert group["member_count"] == 1
    assert group["document_count"] == 0
    assert re.fullmatch(r"\d{4}", group["invite_code"])
    group_id = group["id"]
    invite_code = group["invite_code"]

    # Owner lists groups
    listed = client.get("/api/groups")
    assert listed.status_code == 200
    assert len(listed.json()) == 1
    assert listed.json()[0]["id"] == group_id

    # Member joins with invalid format (422), nonexistent 4-digit code (404), and padded valid code (200)
    as_user(member)
    assert client.post("/api/groups/join", json={"invite_code": "KITE-ZZZZ"}).status_code == 422
    wrong_code = f"{(int(invite_code) + 1) % 10000:04d}"
    join_bad = client.post("/api/groups/join", json={"invite_code": wrong_code})
    assert join_bad.status_code == 404
    assert join_bad.json()["code"] == "group_not_found"

    join_res = client.post("/api/groups/join", json={"invite_code": f"  {invite_code}  "})
    assert join_res.status_code == 200
    joined = join_res.json()
    assert joined["id"] == group_id
    assert joined["role"] == "member"
    assert joined["member_count"] == 2

    # Re-joining is idempotent even when group is now at max_members
    rejoin_res = client.post("/api/groups/join", json={"invite_code": invite_code})
    assert rejoin_res.status_code == 200
    assert rejoin_res.json()["member_count"] == 2

    # Third user hits group_full (409)
    as_user(member2)
    full_res = client.post("/api/groups/join", json={"invite_code": invite_code})
    assert full_res.status_code == 409
    assert full_res.json()["code"] == "group_full"

    # Outsider cannot view group detail
    as_user(outsider)
    assert client.get(f"/api/groups/{group_id}").status_code == 404

    # Member cannot regenerate invite code or delete group or kick owner
    as_user(member)
    assert client.post(f"/api/groups/{group_id}/regenerate-code").status_code == 403
    assert client.delete(f"/api/groups/{group_id}").status_code == 403
    assert client.delete(f"/api/groups/{group_id}/leave", params={"user_id": owner.id}).status_code == 403

    # Group detail shows both members with display names
    detail_res = client.get(f"/api/groups/{group_id}")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["role"] == "member"
    assert [m["display_name"] for m in detail["members"]] == ["Alice Tran", "Bob Nguyen"]

    # Owner regenerates invite code
    as_user(owner)
    regen_res = client.post(f"/api/groups/{group_id}/regenerate-code")
    assert regen_res.status_code == 200
    new_code = regen_res.json()["invite_code"]
    assert new_code != invite_code
    assert re.fullmatch(r"\d{4}", new_code)

    # Owner cannot leave own group (400 owner_cannot_leave)
    owner_leave = client.delete(f"/api/groups/{group_id}/leave")
    assert owner_leave.status_code == 400
    assert owner_leave.json()["code"] == "owner_cannot_leave"

    # Member leaves self
    as_user(member)
    leave_res = client.delete(f"/api/groups/{group_id}/leave")
    assert leave_res.status_code == 200
    assert leave_res.json() == {"removed": True, "user_id": member.id}
    assert client.get("/api/groups").json() == []

    # Old invite code no longer works; new code works for member2
    as_user(member2)
    assert client.post("/api/groups/join", json={"invite_code": invite_code}).status_code == 404
    assert client.post("/api/groups/join", json={"invite_code": new_code}).status_code == 200

    # Owner kicks member2
    as_user(owner)
    kick_res = client.delete(f"/api/groups/{group_id}/leave", params={"user_id": member2.id})
    assert kick_res.status_code == 200
    assert kick_res.json() == {"removed": True, "user_id": member2.id}

    # Owner shares a document, then deletes the group -> document must STILL exist!
    doc = backend.seed_document(user_id=owner.id, title="Keep Me Safe")
    assert client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc["id"]}).status_code == 200
    del_res = client.delete(f"/api/groups/{group_id}")
    assert del_res.status_code == 200
    assert del_res.json() == {"deleted": True}
    assert client.get("/api/groups").json() == []
    assert any(d["id"] == doc["id"] for d in backend.documents)


def test_share_unshare_documents_and_shared_readonly_access(groups_env) -> None:
    client, as_user, backend, owner, member, member2, outsider = groups_env

    # Create group & join member + member2
    group = client.post("/api/groups", json={"name": "Algorithms Lab", "max_members": 4}).json()
    group_id = group["id"]
    as_user(member)
    client.post("/api/groups/join", json={"invite_code": group["invite_code"]})
    as_user(member2)
    client.post("/api/groups/join", json={"invite_code": group["invite_code"]})

    # Owner seeds a document + study pack + cached insights
    as_user(owner)
    doc = backend.seed_document(user_id=owner.id, title="Dynamic Programming Notes")
    doc_id = doc["id"]
    pack = backend.seed_pack(user_id=owner.id, document_id=doc_id, title="DP Core Pack", is_public=False)

    # Owner generates cached TOC & summary first
    toc_owner = client.post(f"/api/documents/{doc_id}/toc")
    assert toc_owner.status_code == 200
    assert toc_owner.json()["cached"] is False
    sum_owner = client.post(f"/api/documents/{doc_id}/summary", json={"scope": "document"})
    assert sum_owner.status_code == 200

    # Outsider cannot share to group; member cannot share owner's doc
    as_user(outsider)
    assert client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id}).status_code == 403
    as_user(member)
    assert client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id}).status_code == 404

    # Owner shares document (idempotent)
    as_user(owner)
    share_1 = client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id})
    assert share_1.status_code == 200
    share_data = share_1.json()
    assert share_data["group_id"] == group_id
    assert share_data["document_id"] == doc_id
    assert share_data["shared_by"] == owner.id
    assert share_data["share_owner_notes"] is False
    share_2 = client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id})
    assert share_2.status_code == 200
    assert share_2.json()["shared_at"] == share_data["shared_at"]

    # Group detail shows document metadata + study_pack_count + owner_id + share_owner_notes
    detail = client.get(f"/api/groups/{group_id}").json()
    assert len(detail["documents"]) == 1
    assert detail["documents"][0]["title"] == "Dynamic Programming Notes"
    assert detail["documents"][0]["owner_id"] == owner.id
    assert detail["documents"][0]["shared_by_name"] == "Alice Tran"
    assert detail["documents"][0]["study_pack_count"] == 1
    assert detail["documents"][0]["share_owner_notes"] is False

    # Owner sees is_owner=True on GET /api/documents/{id} and auto-detects shared group
    owner_meta = client.get(f"/api/documents/{doc_id}")
    assert owner_meta.status_code == 200
    assert owner_meta.json()["is_owner"] is True

    owner_doc_groups = client.get(f"/api/documents/{doc_id}/groups")
    assert owner_doc_groups.status_code == 200
    assert [g["id"] for g in owner_doc_groups.json()] == [group_id]

    # Group member CAN read document metadata (is_owner=False), auto-detected groups, PDF ticket, PDF bytes
    as_user(member)
    member_doc_groups = client.get(f"/api/documents/{doc_id}/groups")
    assert member_doc_groups.status_code == 200
    assert [g["id"] for g in member_doc_groups.json()] == [group_id]
    assert member_doc_groups.json()[0]["role"] == "member"

    member_meta = client.get(f"/api/documents/{doc_id}")
    assert member_meta.status_code == 200
    assert member_meta.json()["is_owner"] is False

    ticket_res = client.post(f"/api/documents/{doc_id}/pdf-ticket")
    assert ticket_res.status_code == 200
    ticket = ticket_res.json()["ticket"]

    pdf_direct = client.get(f"/api/documents/{doc_id}/pdf")
    assert pdf_direct.status_code == 200
    assert pdf_direct.content.startswith(b"%PDF")

    as_user(None)
    pdf_ticket = client.get(f"/api/documents/{doc_id}/pdf", params={"ticket": ticket})
    assert pdf_ticket.status_code == 200
    assert pdf_ticket.content.startswith(b"%PDF")

    # Group member CAN read cached insights at 0 tokens, and generate missing mindmap stored under owner_id
    as_user(member)
    ins_get = client.get(f"/api/documents/{doc_id}/insights")
    assert ins_get.status_code == 200
    assert ins_get.json()["toc"] == toc_owner.json()["toc"]
    assert ins_get.json()["summary_md"] == sum_owner.json()["summary_md"]

    toc_member = client.post(f"/api/documents/{doc_id}/toc")
    assert toc_member.status_code == 200
    assert toc_member.json()["cached"] is True

    mm_member = client.post(f"/api/documents/{doc_id}/mindmap")
    assert mm_member.status_code == 200
    assert mm_member.json()["cached"] is False
    # Verify single insights row remains owned by doc owner
    assert len(backend.insights) == 1
    assert backend.insights[0]["user_id"] == owner.id

    # Group member CAN chat on shared doc, and chat stays isolated under member's account.id
    chat_res = client.post(
        "/api/chat",
        json={"document_id": doc_id, "question": "What does gradient descent update?"},
    )
    assert chat_res.status_code == 200
    member_chat = client.get(f"/api/documents/{doc_id}/chat")
    assert member_chat.status_code == 200
    assert len(member_chat.json()) == 2

    as_user(owner)
    assert client.get(f"/api/documents/{doc_id}/chat").json() == []

    # Group member CAN read owner's latest pack & practice flashcards + submit quiz attempts
    as_user(member)
    latest = client.get(f"/api/documents/{doc_id}/latest-pack")
    assert latest.status_code == 200
    assert latest.json()["id"] == pack["id"]
    assert "edit_token" not in latest.json()

    mark_res = client.put(f"/api/packs/{pack['id']}/flashcards/0/progress", json={"status": "mastered"})
    assert mark_res.status_code == 200
    prog_res = client.get(f"/api/packs/{pack['id']}/progress")
    assert prog_res.status_code == 200
    assert len(prog_res.json()) == 1

    quiz_res = client.post(f"/api/packs/{pack['id']}/quiz-attempts", json={"answers": [0]})
    assert quiz_res.status_code == 201
    assert quiz_res.json()["score"] == 1

    # Group member CANNOT rename/delete owner's doc or change visibility/delete owner's pack or re-share it
    assert client.patch(f"/api/documents/{doc_id}", json={"title": "Hacked Title"}).status_code == 404
    assert client.delete(f"/api/documents/{doc_id}").status_code == 404
    assert client.put(f"/api/packs/{pack['id']}/visibility", json={"is_public": True}).status_code == 404
    assert client.delete(f"/api/study-packs/{pack['id']}").status_code == 404
    assert client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id}).status_code == 403

    # Outsider STILL blocked from everything
    as_user(outsider)
    assert client.get(f"/api/documents/{doc_id}").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/pdf").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/insights").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/latest-pack").json() is None
    assert client.post(f"/api/packs/{pack['id']}/quiz-attempts", json={"answers": [0]}).status_code == 404

    # Another member (not owner, not sharer) CANNOT unshare owner's document
    as_user(member2)
    assert client.delete(f"/api/groups/{group_id}/documents/{doc_id}").status_code == 403

    # Owner unshares document -> reference removed, document STILL exists, member loses read access
    as_user(owner)
    unshare = client.delete(f"/api/groups/{group_id}/documents/{doc_id}")
    assert unshare.status_code == 200
    assert unshare.json() == {"removed": True}
    assert any(d["id"] == doc_id for d in backend.documents)

    as_user(member)
    assert client.get(f"/api/documents/{doc_id}").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/insights").status_code == 404


def test_slide_notes_crud_filtering_and_permissions(groups_env) -> None:
    client, as_user, backend, owner, member, member2, outsider = groups_env

    group = client.post("/api/groups", json={"name": "Calculus Notes"}).json()
    group_id = group["id"]
    doc = backend.seed_document(user_id=owner.id, title="Calculus Lecture 3")
    unshared_doc = backend.seed_document(user_id=owner.id, title="Private Draft")
    doc_id = doc["id"]

    as_user(member)
    client.post("/api/groups/join", json={"invite_code": group["invite_code"]})
    as_user(member2)
    client.post("/api/groups/join", json={"invite_code": group["invite_code"]})

    # Share doc
    as_user(owner)
    client.post(f"/api/groups/{group_id}/documents", json={"document_id": doc_id})

    # Cannot create note on unshared document
    assert (
        client.post(
            f"/api/groups/{group_id}/documents/{unshared_doc['id']}/notes",
            json={"page_number": 1, "content": "Should fail"},
        ).status_code
        == 404
    )

    # Validation checks
    assert (
        client.post(
            f"/api/groups/{group_id}/documents/{doc_id}/notes",
            json={"page_number": 0, "content": "Bad page"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/groups/{group_id}/documents/{doc_id}/notes",
            json={"page_number": 1, "content": "   "},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/groups/{group_id}/documents/{doc_id}/notes",
            json={"page_number": 1, "content": "ok", "color": "purple"},
        ).status_code
        == 422
    )

    # Member creates note on page 1 (profile display_name = Bob Nguyen)
    as_user(member)
    n1_res = client.post(
        f"/api/groups/{group_id}/documents/{doc_id}/notes",
        json={"page_number": 1, "content": "  Remember chain rule here!  ", "color": "mint"},
    )
    assert n1_res.status_code == 201
    n1 = n1_res.json()
    assert n1["author_id"] == member.id
    assert n1["author_name"] == "Bob Nguyen"
    assert n1["content"] == "Remember chain rule here!"
    assert n1["color"] == "mint"
    assert n1["page_number"] == 1
    assert n1["source"] == "group"
    assert n1["selected_text"] is None
    assert n1["rects_json"] is None

    # Member2 (profile display_name="Student", no metadata) falls back to email prefix "carol"
    as_user(member2)
    n2_res = client.post(
        f"/api/groups/{group_id}/documents/{doc_id}/notes",
        json={"page_number": 2, "content": "Exam question likely from page 2.", "color": "sky"},
    )
    assert n2_res.status_code == 201
    n2 = n2_res.json()
    assert n2["author_name"] == "carol"

    # List all notes -> newest first (n2 before n1)
    all_notes = client.get(f"/api/groups/{group_id}/documents/{doc_id}/notes")
    assert all_notes.status_code == 200
    assert [n["id"] for n in all_notes.json()] == [n2["id"], n1["id"]]

    # Filter by ?page=1
    page1_notes = client.get(f"/api/groups/{group_id}/documents/{doc_id}/notes", params={"page": 1})
    assert page1_notes.status_code == 200
    assert [n["id"] for n in page1_notes.json()] == [n1["id"]]

    # Outsider cannot list or create notes
    as_user(outsider)
    assert client.get(f"/api/groups/{group_id}/documents/{doc_id}/notes").status_code == 404
    assert (
        client.post(
            f"/api/groups/{group_id}/documents/{doc_id}/notes",
            json={"page_number": 1, "content": "Sneak"},
        ).status_code
        == 404
    )

    # Member2 cannot delete member's note (403)
    as_user(member2)
    assert client.delete(f"/api/groups/{group_id}/notes/{n1['id']}").status_code == 403

    # Author (member2) CAN delete own note
    del_own = client.delete(f"/api/groups/{group_id}/notes/{n2['id']}")
    assert del_own.status_code == 200
    assert del_own.json() == {"deleted": True}

    # Group owner CAN delete another member's note
    as_user(owner)
    del_by_owner = client.delete(f"/api/groups/{group_id}/notes/{n1['id']}")
    assert del_by_owner.status_code == 200
    assert del_by_owner.json() == {"deleted": True}

    assert client.get(f"/api/groups/{group_id}/documents/{doc_id}/notes").json() == []


@pytest.mark.parametrize(
    "error_payload",
    [
        {"code": "PGRST205", "message": "Could not find the table 'public.study_groups' in the schema cache"},
        {"code": "42P01", "message": 'relation "public.study_groups" does not exist'},
    ],
)
def test_groups_unmigrated_returns_503_and_document_fallback_stays_safe(groups_env, error_payload) -> None:
    client, as_user, backend, owner, member, _, _ = groups_env
    doc = backend.seed_document(user_id=owner.id, title="Owner Doc")
    backend.groups_table_error = (404, error_payload)

    for method, url, kwargs in [
        ("GET", "/api/groups", {}),
        ("POST", "/api/groups", {"json": {"name": "Study Squad"}}),
        ("POST", "/api/groups/join", {"json": {"invite_code": "1234"}}),
        ("GET", f"/api/groups/{uuid4()}", {}),
        ("DELETE", f"/api/groups/{uuid4()}", {}),
    ]:
        resp = client.request(method, url, **kwargs)
        assert resp.status_code == 503
        assert resp.json() == {
            "detail": GROUPS_NOT_MIGRATED_DETAIL,
            "code": GROUPS_NOT_MIGRATED_CODE,
        }

    # Owner still reads their own document normally even if 005 isn't migrated yet
    assert client.get(f"/api/documents/{doc['id']}").status_code == 200
    assert client.get(f"/api/documents/{doc['id']}/groups").status_code == 200
    assert client.get(f"/api/documents/{doc['id']}/groups").json() == []

    # Non-owner gets 404 (not 503) because is_document_shared_with_user gracefully returns False
    as_user(member)
    assert client.get(f"/api/documents/{doc['id']}").status_code == 404


def test_groups_require_authentication(groups_env) -> None:
    client, as_user, _, _, _, _, _ = groups_env
    as_user(None)

    assert client.get("/api/groups").status_code == 401
    assert client.post("/api/groups", json={"name": "Anon Group"}).status_code == 401
    assert client.post("/api/groups/join", json={"invite_code": "1234"}).status_code == 401
    assert client.get(f"/api/groups/{uuid4()}").status_code == 401
    assert client.delete(f"/api/groups/{uuid4()}").status_code == 401
