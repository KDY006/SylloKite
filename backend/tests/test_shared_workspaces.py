from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from supabase import ClientOptions, create_client

from app import main as api
from app.core.auth import Account, optional_account
from app.core.config import Settings
from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import normalize_search_text
from app.storage.cloud import CloudRepository, WORKSPACES_007_NOT_MIGRATED_CODE, cloud_for


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class FakeSharedWorkspaceSupabase:
    """In-memory PostgREST simulator covering folders, groups, study_group_folders, folder_insights, notes & usage_counters."""

    def __init__(self, *, migrate_007: bool = True) -> None:
        self.migrate_007 = migrate_007
        self.profiles: dict[str, dict] = {}
        self.folders: list[dict] = []
        self.documents: list[dict] = []
        self.chunks: list[dict] = []
        self.study_groups: list[dict] = []
        self.study_group_members: list[dict] = []
        self.study_group_documents: list[dict] = []
        self.study_group_folders: list[dict] = []
        self.folder_insights: dict[str, dict] = {}
        self.slide_notes: list[dict] = []
        self.study_packs: list[dict] = []
        self.quiz_attempts: list[dict] = []
        self.usage_counters: dict[str, dict] = {}

    def seed_profile(self, user_id: str, display_name: str) -> None:
        self.profiles[user_id] = {
            "id": user_id,
            "display_name": display_name,
            "is_demo": False,
            "preferred_locale": "vi",
            "preferred_theme": "light",
        }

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
            if key in {"select", "order", "limit", "offset", "on_conflict"}:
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
                elif expr.startswith("is."):
                    expected = expr[3:]
                    if expected == "null" and row.get(key) is not None:
                        return False
                elif expr.startswith("lt."):
                    threshold = expr[3:]
                    val = str(row.get(key) or "")
                    if not (val < threshold):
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

    def _table_missing(self, name: str) -> httpx.Response:
        return httpx.Response(
            404,
            json={
                "code": "PGRST205",
                "message": f"Could not find the table 'public.{name}' in the schema cache",
            },
        )

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = parse_qs(request.url.query.decode("utf-8"))
        range_header = request.headers.get("range")
        table = path.rsplit("/rest/v1/", 1)[-1]

        if not self.migrate_007 and table in {"study_group_folders", "folder_insights"}:
            return self._table_missing(table)

        if table == "profiles" and request.method == "GET":
            rows = [r for r in self.profiles.values() if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if table == "folders" and request.method == "GET":
            rows = [r for r in self.folders if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if table == "documents" and request.method == "GET":
            rows = [r for r in self.documents if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if table == "document_chunks" and request.method == "GET":
            rows = [r for r in self.chunks if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if table == "study_groups":
            if request.method == "GET":
                rows = [r for r in self.study_groups if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {"id": str(uuid4()), "created_at": _now_iso(), **item}
                    self.study_groups.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)

        if table == "study_group_members":
            if request.method == "GET":
                rows = [r for r in self.study_group_members if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {"joined_at": _now_iso(), **item}
                    self.study_group_members.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)

        if table == "study_group_documents" and request.method == "GET":
            rows = [r for r in self.study_group_documents if self._matches(r, params)]
            return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))

        if table == "study_group_folders":
            if request.method == "GET":
                rows = [r for r in self.study_group_folders if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {
                        "shared_at": _now_iso(),
                        "share_owner_notes": False,
                        **item,
                    }
                    self.study_group_folders.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)
            if request.method == "PATCH":
                body = json.loads(request.content.decode("utf-8"))
                updated = []
                for r in self.study_group_folders:
                    if self._matches(r, params):
                        r.update(body)
                        updated.append(r)
                return httpx.Response(200, json=updated)
            if request.method == "DELETE":
                kept = []
                removed = []
                for r in self.study_group_folders:
                    if self._matches(r, params):
                        removed.append(r)
                    else:
                        kept.append(r)
                self.study_group_folders = kept
                return httpx.Response(200, json=removed)

        if table == "folder_insights":
            if request.method == "GET":
                rows = [r for r in self.folder_insights.values() if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                saved = []
                for item in items:
                    fid = item["folder_id"]
                    self.folder_insights[fid] = {**item}
                    saved.append(self.folder_insights[fid])
                return httpx.Response(201, json=saved)

        if table == "slide_notes":
            if request.method == "GET":
                rows = [r for r in self.slide_notes if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {"id": str(uuid4()), "created_at": _now_iso(), **item}
                    self.slide_notes.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)

        if table == "study_packs":
            if request.method == "GET":
                rows = [r for r in self.study_packs if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
            if request.method == "POST":
                body = json.loads(request.content.decode("utf-8"))
                items = body if isinstance(body, list) else [body]
                created = []
                for item in items:
                    row = {"id": str(uuid4()), "created_at": _now_iso(), "view_count": 0, **item}
                    self.study_packs.append(row)
                    created.append(row)
                return httpx.Response(201, json=created)

        if table == "quiz_attempts" and request.method == "POST":
            body = json.loads(request.content.decode("utf-8"))
            items = body if isinstance(body, list) else [body]
            created = []
            for item in items:
                row = {"id": str(uuid4()), "completed_at": _now_iso(), **item}
                self.quiz_attempts.append(row)
                created.append(row)
            return httpx.Response(201, json=created)

        if table == "usage_counters":
            if request.method == "GET":
                rows = [r for r in self.usage_counters.values() if self._matches(r, params)]
                return httpx.Response(200, json=self._apply_order_and_range(rows, params, range_header))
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
            if request.method == "DELETE":
                removed = []
                for bk in list(self.usage_counters.keys()):
                    row = self.usage_counters[bk]
                    if self._matches(row, params):
                        removed.append(self.usage_counters.pop(bk))
                return httpx.Response(200, json=removed)

        return httpx.Response(404, json={"message": f"Unhandled mock route: {request.method} {path}"})


def _make_shared_workspace_app(tmp_path, *, migrate_007: bool = True):
    backend = FakeSharedWorkspaceSupabase(migrate_007=migrate_007)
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
        gemini_api_key="",
    )
    test_app = api.create_app(cfg)
    owner = Account(str(uuid4()), "owner@example.test", "sess-owner", "Minh Owner")
    member = Account(str(uuid4()), "member@example.test", "sess-member", "An Member")
    outsider = Account(str(uuid4()), "outsider@example.test", "sess-outsider", "Stranger")
    backend.seed_profile(owner.id, "Minh Owner")
    backend.seed_profile(member.id, "An Member")
    backend.seed_profile(outsider.id, "Stranger")

    current_user: list[Account | None] = [owner]
    test_app.state.cloud_repository = repo
    test_app.dependency_overrides[optional_account] = lambda: current_user[0]
    test_app.dependency_overrides[cloud_for] = lambda: repo
    return test_app, backend, repo, owner, member, outsider, current_user


def test_shared_workspace_lifecycle_insights_notes_and_member_isolation(tmp_path) -> None:
    test_app, backend, repo, owner, member, outsider, current_user = _make_shared_workspace_app(tmp_path)
    folder = backend.seed_folder(user_id=owner.id, name="Giải tích II", color="mint")
    doc1 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Chuong 1 - Tich phan boi.pdf",
        pages=["Double integrals compute volume under a multivariable surface over region D."],
    )
    doc2 = backend.seed_document(
        user_id=owner.id,
        folder_id=folder["id"],
        title="Chuong 2 - Chuoi so.pdf",
        pages=["Power series converge inside their radius of convergence R around center a."],
    )

    with TestClient(test_app) as client:
        test_app.state.cloud_repository = repo
        # 1. Owner creates group & member joins via 4-digit code
        grp = client.post("/api/groups", json={"name": "Nhóm Ôn Giải Tích"}).json()
        group_id = grp["id"]
        current_user[0] = member
        assert client.post("/api/groups/join", json={"invite_code": grp["invite_code"]}).status_code == 200

        # Member cannot share a workspace they don't own -> 404
        assert (
            client.post(
                f"/api/groups/{group_id}/folders",
                json={"folder_id": folder["id"]},
            ).status_code
            == 404
        )

        # 2. Owner shares workspace with share_owner_notes=True
        current_user[0] = owner
        shared = client.post(
            f"/api/groups/{group_id}/folders",
            json={"folder_id": folder["id"], "share_owner_notes": True},
        )
        assert shared.status_code == 200
        assert shared.json()["share_owner_notes"] is True

        # Owner creates a personal highlight note on doc1
        pnote = client.post(
            f"/api/documents/{doc1['id']}/notes",
            json={"page_number": 1, "content": "Nhớ đổi biến tọa độ cực!", "color": "yellow"},
        )
        assert pnote.status_code == 201

        # Owner generates synthesized summary & mindmap -> upserted into single folder_insights row
        s_owner = client.post(
            f"/api/folders/{folder['id']}/summary",
            json={"document_ids": [doc1["id"], doc2["id"]]},
            headers={"Accept-Language": "vi"},
        )
        assert s_owner.status_code == 200
        m_owner = client.post(
            f"/api/folders/{folder['id']}/mindmap",
            json={"document_ids": [doc1["id"], doc2["id"]]},
            headers={"Accept-Language": "vi"},
        )
        assert m_owner.status_code == 200
        assert len(backend.folder_insights) == 1
        canonical_summary = backend.folder_insights[folder["id"]]["summary_json"]["summary_md"]

        # 3. Member opens group detail -> sees shared workspace in `folders`
        current_user[0] = member
        detail = client.get(f"/api/groups/{group_id}")
        assert detail.status_code == 200
        folders_in_group = detail.json()["folders"]
        assert len(folders_in_group) == 1
        assert folders_in_group[0]["folder_id"] == folder["id"]
        assert folders_in_group[0]["document_count"] == 2
        assert folders_in_group[0]["share_owner_notes"] is True

        # Member fetches workspace detail -> is_owner=False + sees both PDFs
        ws = client.get(f"/api/folders/{folder['id']}")
        assert ws.status_code == 200
        assert ws.json()["is_owner"] is False
        assert len(ws.json()["documents"]) == 2

        # Member reads owner's cached folder_insights (0 AI calls!)
        ins = client.get(f"/api/folders/{folder['id']}/insights")
        assert ins.status_code == 200
        assert ins.json()["migrated"] is True
        assert ins.json()["summary"]["summary_md"] == canonical_summary
        assert ins.json()["mindmap"]["root"]["label"] == "Giải tích II"

        # Member runs custom synthesis in English -> succeeds, does NOT overwrite owner's Vietnamese canonical cache!
        s_member = client.post(
            f"/api/folders/{folder['id']}/summary",
            json={"document_ids": [doc1["id"], doc2["id"]]},
            headers={"Accept-Language": "en"},
        )
        assert s_member.status_code == 200
        assert backend.folder_insights[folder["id"]]["summary_json"]["summary_md"] == canonical_summary

        # Member can run folder chat & record folder exam attempt
        chat_res = client.post(
            f"/api/folders/{folder['id']}/chat",
            json={"message": "What is radius of convergence?", "document_ids": [doc1["id"], doc2["id"]]},
        )
        assert chat_res.status_code == 200
        exam_res = client.post(
            f"/api/folders/{folder['id']}/exam-attempts",
            json={
                "document_ids": [doc1["id"], doc2["id"]],
                "mode": "flashcards_exam",
                "score": 4,
                "total_questions": 5,
            },
        )
        assert exam_res.status_code == 201

        # Member sees owner's personal note when share_owner_notes=True and can pin a group note
        notes_on = client.get(f"/api/documents/{doc1['id']}/notes?group_id={group_id}")
        assert notes_on.status_code == 200
        assert any(n["content"] == "Nhớ đổi biến tọa độ cực!" for n in notes_on.json())

        gnote = client.post(
            f"/api/documents/{doc1['id']}/notes",
            json={
                "group_id": group_id,
                "page_number": 1,
                "content": "Câu này hay ra đề cuối kỳ",
                "color": "mint",
            },
        )
        assert gnote.status_code == 201

        # Member cannot toggle share_owner_notes -> 403
        assert (
            client.patch(
                f"/api/groups/{group_id}/folders/{folder['id']}",
                json={"share_owner_notes": False},
            ).status_code
            == 403
        )

        # Outsider has zero access -> 404
        current_user[0] = outsider
        assert client.get(f"/api/folders/{folder['id']}").status_code == 404
        assert client.get(f"/api/folders/{folder['id']}/insights").status_code == 404

        # 4. Owner turns off share_owner_notes -> owner personal note disappears for member
        current_user[0] = owner
        patch_res = client.patch(
            f"/api/groups/{group_id}/folders/{folder['id']}",
            json={"share_owner_notes": False},
        )
        assert patch_res.status_code == 200
        assert patch_res.json()["share_owner_notes"] is False

        current_user[0] = member
        notes_off = client.get(f"/api/documents/{doc1['id']}/notes?group_id={group_id}")
        assert notes_off.status_code == 200
        assert not any(n["content"] == "Nhớ đổi biến tọa độ cực!" for n in notes_off.json())
        assert any(n["content"] == "Câu này hay ra đề cuối kỳ" for n in notes_off.json())

        # 5. Owner unshares workspace -> original folder & docs remain intact, member loses access
        current_user[0] = owner
        unshare = client.delete(f"/api/groups/{group_id}/folders/{folder['id']}")
        assert unshare.status_code == 200
        assert unshare.json() == {"removed": True}
        assert len(backend.folders) == 1
        assert len(backend.documents) == 2

        current_user[0] = member
        assert client.get(f"/api/folders/{folder['id']}").status_code == 404


def test_shared_workspaces_graceful_fallback_before_migration_007(tmp_path) -> None:
    test_app, backend, repo, owner, _member, _outsider, _current_user = _make_shared_workspace_app(
        tmp_path,
        migrate_007=False,
    )
    folder = backend.seed_folder(user_id=owner.id, name="Physics 101")

    with TestClient(test_app) as client:
        test_app.state.cloud_repository = repo
        grp = client.post("/api/groups", json={"name": "Physics Group"}).json()
        group_id = grp["id"]

        # GET /api/groups/{id} still succeeds with folders: []
        detail = client.get(f"/api/groups/{group_id}")
        assert detail.status_code == 200
        assert detail.json()["folders"] == []

        # GET /api/folders/{id}/insights degrades cleanly to migrated=False
        ins = client.get(f"/api/folders/{folder['id']}/insights")
        assert ins.status_code == 200
        assert ins.json()["migrated"] is False
        assert ins.json()["summary"] is None

        # POST /api/groups/{id}/folders returns 503 shared_workspaces_not_migrated
        res = client.post(
            f"/api/groups/{group_id}/folders",
            json={"folder_id": folder["id"]},
        )
        assert res.status_code == 503
        assert res.json()["code"] == WORKSPACES_007_NOT_MIGRATED_CODE


def test_usage_counters_prunes_expired_buckets_automatically(tmp_path) -> None:
    _test_app, backend, repo, _owner, _member, _outsider, _current_user = _make_shared_workspace_app(tmp_path)
    expired_iso = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    future_iso = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    backend.usage_counters["stale:bucket:1"] = {
        "bucket_key": "stale:bucket:1",
        "count": 7,
        "expires_at": expired_iso,
    }
    backend.usage_counters["active:bucket:1"] = {
        "bucket_key": "active:bucket:1",
        "count": 2,
        "expires_at": future_iso,
    }

    new_count = repo.increment_usage_counter("active:bucket:1", future_iso)
    assert new_count == 3
    assert "stale:bucket:1" not in backend.usage_counters
    assert "active:bucket:1" in backend.usage_counters
