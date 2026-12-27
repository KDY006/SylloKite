from __future__ import annotations

import json
from datetime import datetime, timezone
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
    FOLDERS_NOT_MIGRATED_CODE,
    FOLDERS_NOT_MIGRATED_DETAIL,
    cloud_for,
)
from app.storage.repository import SAMPLE_DOC_ID


def _make_pdf_bytes(text: str = "Gradient descent minimizes convex loss functions.") -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 90), text, fontsize=12)
    data = doc.tobytes()
    doc.close()
    return data


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class FakeSupabaseBackend:
    """In-memory PostgREST + Storage simulator for real CloudRepository tests."""

    def __init__(self) -> None:
        self.folders: list[dict] = []
        self.documents: list[dict] = []
        self.uploaded_paths: set[str] = set()
        self.folders_table_error: tuple[int, dict] | None = None
        self.folder_column_error: tuple[int, dict] | None = None
        self.rpc_ignores_folder_id: bool = False
        self.rpc_errors_on_folder_id: bool = False

    def seed_document(
        self,
        *,
        user_id: str,
        title: str = "Lecture 1",
        folder_id: str | None = None,
        is_seed_protected: bool = False,
        sha256: str | None = None,
    ) -> dict:
        doc_id = str(uuid4())
        now = _now_iso()
        row = {
            "id": doc_id,
            "user_id": user_id,
            "sha256": sha256 or uuid4().hex,
            "title": title,
            "page_count": 3,
            "token_estimate": 120,
            "toc_json": [],
            "storage_path": f"{user_id}/{doc_id}.pdf",
            "is_scanned_like": False,
            "is_sample": False,
            "status": "ready",
            "created_at": now,
            "last_accessed_at": now,
            "is_seed_protected": is_seed_protected,
            "folder_id": folder_id,
        }
        self.documents.append(row)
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
        return True

    def _apply_order_and_limit(self, rows: list[dict], params: dict[str, list[str]]) -> list[dict]:
        result = list(rows)
        if "order" in params:
            order_spec = params["order"][0]
            parts = order_spec.split(".")
            col = parts[0]
            desc = len(parts) > 1 and parts[1] == "desc"
            result.sort(key=lambda r: (r.get(col) or ""), reverse=desc)
        if "limit" in params:
            result = result[: int(params["limit"][0])]
        return result

    def _project_document(self, row: dict, select_expr: str) -> dict:
        if select_expr == "*":
            if self.folder_column_error is not None:
                return {k: v for k, v in row.items() if k != "folder_id"}
            return dict(row)
        out: dict = {}
        for col in [c.strip() for c in select_expr.split(",")]:
            if col == "study_packs(count)":
                out["study_packs"] = [{"count": 0}]
            elif col in row:
                out[col] = row[col]
        return out

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        params = parse_qs(request.url.query.decode("utf-8"))

        # Storage endpoints
        if "/storage/v1/object/" in path:
            obj_path = path.split("/storage/v1/object/", 1)[1]
            if request.method in {"POST", "PUT"}:
                self.uploaded_paths.add(obj_path)
                return httpx.Response(200, json={"Key": obj_path})
            if request.method == "DELETE":
                self.uploaded_paths.discard(obj_path)
                return httpx.Response(200, json=[])

        # RPC endpoint: syllokite_store_document
        if path.endswith("/rest/v1/rpc/syllokite_store_document"):
            body = json.loads(request.content.decode("utf-8"))
            p_doc = body["p_doc"]
            if "folder_id" in p_doc and self.rpc_errors_on_folder_id:
                status, err = self.folder_column_error or (
                    400,
                    {"code": "42703", "message": 'column "folder_id" of relation "documents" does not exist'},
                )
                return httpx.Response(status, json=err)
            now = _now_iso()
            stored = {
                "id": p_doc["id"],
                "user_id": p_doc["user_id"],
                "sha256": p_doc["sha256"],
                "title": p_doc["title"],
                "page_count": p_doc["page_count"],
                "token_estimate": p_doc["token_estimate"],
                "toc_json": p_doc["toc_json"],
                "storage_path": p_doc["storage_path"],
                "is_scanned_like": p_doc["is_scanned_like"],
                "is_sample": False,
                "status": "ready",
                "created_at": now,
                "last_accessed_at": now,
                "is_seed_protected": p_doc.get("is_seed_protected", False),
                "folder_id": None if self.rpc_ignores_folder_id else p_doc.get("folder_id"),
            }
            self.documents.append(stored)
            if self.folder_column_error is not None:
                return httpx.Response(200, json=[{k: v for k, v in stored.items() if k != "folder_id"}])
            return httpx.Response(200, json=[stored])

        # Folders table
        if path.endswith("/rest/v1/folders"):
            if self.folders_table_error is not None:
                status, err = self.folders_table_error
                return httpx.Response(status, json=err)

            if request.method == "GET":
                matched = [r for r in self.folders if self._matches(r, params)]
                matched = self._apply_order_and_limit(matched, params)
                return httpx.Response(200, json=[dict(r) for r in matched])

            if request.method == "POST":
                payload = json.loads(request.content.decode("utf-8"))
                now = _now_iso()
                row = {
                    "id": payload.get("id") or str(uuid4()),
                    "user_id": payload["user_id"],
                    "name": payload["name"],
                    "color": payload.get("color", "yellow"),
                    "parent_id": payload.get("parent_id"),
                    "created_at": now,
                    "updated_at": now,
                }
                self.folders.append(row)
                return httpx.Response(201, json=[dict(row)])

            if request.method == "PATCH":
                updates = json.loads(request.content.decode("utf-8"))
                updated_rows = []
                for row in self.folders:
                    if self._matches(row, params):
                        row.update(updates)
                        updated_rows.append(dict(row))
                return httpx.Response(200, json=updated_rows)

            if request.method == "DELETE":
                kept = []
                deleted = []
                for row in self.folders:
                    if self._matches(row, params):
                        deleted.append(dict(row))
                    else:
                        kept.append(row)
                self.folders = kept
                return httpx.Response(200, json=deleted)

        # Documents table
        if path.endswith("/rest/v1/documents"):
            select_expr = params.get("select", ["*"])[0]
            if request.method == "GET":
                if self.folder_column_error is not None and "folder_id" in select_expr:
                    status, err = self.folder_column_error
                    return httpx.Response(status, json=err)
                matched = [r for r in self.documents if self._matches(r, params)]
                matched = self._apply_order_and_limit(matched, params)
                return httpx.Response(200, json=[self._project_document(r, select_expr) for r in matched])

            if request.method == "PATCH":
                updates = json.loads(request.content.decode("utf-8"))
                if self.folder_column_error is not None and "folder_id" in updates:
                    status, err = self.folder_column_error
                    return httpx.Response(status, json=err)
                updated_rows = []
                for row in self.documents:
                    if self._matches(row, params):
                        row.update(updates)
                        if self.folder_column_error is not None:
                            updated_rows.append({k: v for k, v in row.items() if k != "folder_id"})
                        else:
                            updated_rows.append(dict(row))
                return httpx.Response(200, json=updated_rows)

            if request.method == "DELETE":
                kept = []
                deleted = []
                for row in self.documents:
                    if self._matches(row, params):
                        deleted.append(dict(row))
                    else:
                        kept.append(row)
                self.documents = kept
                return httpx.Response(200, json=deleted)

        return httpx.Response(404, json={"message": f"Unhandled mock route: {request.method} {path}"})


@pytest.fixture
def folder_env(monkeypatch, tmp_path):
    backend = FakeSupabaseBackend()
    owner = Account(str(uuid4()), "student@example.test", "token-owner")
    other = Account(str(uuid4()), "other@example.test", "token-other")

    http = httpx.Client(transport=httpx.MockTransport(backend.handle))
    supa = create_client("https://example.test", "service-role-key", options=ClientOptions(httpx_client=http))
    repo = CloudRepository(supa, "syllokite-pdfs", PdfLruCache(str(tmp_path)))

    signed_app = api.create_app(Settings(
        supabase_url="https://example.test",
        supabase_service_role_key="service-role-key",
        pdf_ticket_secret="a-test-secret-that-is-more-than-32-characters",
    ))
    signed_app.dependency_overrides[optional_account] = lambda: owner
    signed_app.dependency_overrides[cloud_for] = lambda: repo
    monkeypatch.setattr(api, "cloud_for", lambda _request: repo)

    with TestClient(signed_app) as test_client:
        yield test_client, signed_app, backend, owner, other

    http.close()


def test_folder_crud_ordering_isolation_and_clear_parent(folder_env) -> None:
    client, signed_app, backend, owner, other = folder_env

    # Create folders (verify trimming, default color, custom color, 201 status, exact shape)
    res_b = client.post("/api/folders", json={"name": "  Calculus II  "})
    assert res_b.status_code == 201
    folder_b = res_b.json()
    assert set(folder_b.keys()) == {"id", "name", "color", "parent_id", "created_at", "updated_at"}
    assert folder_b["name"] == "Calculus II"
    assert folder_b["color"] == "yellow"
    assert folder_b["parent_id"] is None

    res_a = client.post("/api/folders", json={"name": "Algorithms", "color": "mint", "parent_id": folder_b["id"]})
    assert res_a.status_code == 201
    folder_a = res_a.json()
    assert folder_a["color"] == "mint"
    assert folder_a["parent_id"] == folder_b["id"]

    # Another user creates a folder -> should not appear in owner's list
    signed_app.dependency_overrides[optional_account] = lambda: other
    res_other = client.post("/api/folders", json={"name": "Other User Folder", "color": "pink"})
    assert res_other.status_code == 201
    other_folder_id = res_other.json()["id"]

    # Cannot create child under another user's folder
    signed_app.dependency_overrides[optional_account] = lambda: owner
    cross_parent = client.post("/api/folders", json={"name": "Sneaky", "parent_id": other_folder_id})
    assert cross_parent.status_code == 404

    # GET /api/folders ordered by name asc, isolated to owner
    listed = client.get("/api/folders")
    assert listed.status_code == 200
    assert [f["name"] for f in listed.json()] == ["Algorithms", "Calculus II"]

    # PATCH name & color without touching parent_id
    patch_color = client.patch(f"/api/folders/{folder_a['id']}", json={"name": "  Algorithms 101 ", "color": "sky"})
    assert patch_color.status_code == 200
    updated_a = patch_color.json()
    assert updated_a["name"] == "Algorithms 101"
    assert updated_a["color"] == "sky"
    assert updated_a["parent_id"] == folder_b["id"]

    # PATCH explicitly clearing parent_id to null (model_fields_set)
    clear_parent = client.patch(f"/api/folders/{folder_a['id']}", json={"parent_id": None})
    assert clear_parent.status_code == 200
    assert clear_parent.json()["parent_id"] is None

    # Validation checks
    assert client.post("/api/folders", json={"name": "   "}).status_code == 422
    assert client.post("/api/folders", json={"name": "a" * 81}).status_code == 422
    assert client.post("/api/folders", json={"name": "Valid", "color": "purple"}).status_code == 422
    assert client.patch(f"/api/folders/{folder_a['id']}", json={"name": None}).status_code == 422
    assert client.patch(f"/api/folders/{folder_a['id']}", json={"color": None}).status_code == 422
    assert client.patch(f"/api/folders/{other_folder_id}", json={"name": "Hijack"}).status_code == 404
    assert client.delete(f"/api/folders/{other_folder_id}").status_code == 404
    assert client.delete(f"/api/folders/{uuid4()}").status_code == 404


def test_folder_cycle_prevention(folder_env) -> None:
    client, _, _, _, _ = folder_env

    f_a = client.post("/api/folders", json={"name": "Root A"}).json()
    f_b = client.post("/api/folders", json={"name": "Child B", "parent_id": f_a["id"]}).json()
    f_c = client.post("/api/folders", json={"name": "Grandchild C", "parent_id": f_b["id"]}).json()

    # Self-parent prevented
    self_res = client.patch(f"/api/folders/{f_a['id']}", json={"parent_id": f_a["id"]})
    assert self_res.status_code == 400
    assert self_res.json()["code"] == "folder_cycle"

    # Direct descendant cycle prevented (A -> B -> A)
    direct_res = client.patch(f"/api/folders/{f_a['id']}", json={"parent_id": f_b["id"]})
    assert direct_res.status_code == 400
    assert direct_res.json()["code"] == "folder_cycle"

    # Deep ancestor cycle prevented (A -> B -> C -> A)
    deep_res = client.patch(f"/api/folders/{f_a['id']}", json={"parent_id": f_c["id"]})
    assert deep_res.status_code == 400
    assert deep_res.json()["code"] == "folder_cycle"

    # Moving C directly under A (valid reparenting, not a cycle) succeeds
    valid_reparent = client.patch(f"/api/folders/{f_c['id']}", json={"parent_id": f_a["id"]})
    assert valid_reparent.status_code == 200
    assert valid_reparent.json()["parent_id"] == f_a["id"]


def test_delete_folder_unparents_children_and_preserves_seed_protected_docs(folder_env) -> None:
    client, _, backend, owner, _ = folder_env

    parent = client.post("/api/folders", json={"name": "Parent Subject"}).json()
    child = client.post("/api/folders", json={"name": "Child Topic", "parent_id": parent["id"]}).json()
    regular_doc = backend.seed_document(user_id=owner.id, title="Notes", folder_id=parent["id"], is_seed_protected=False)
    seed_doc = backend.seed_document(user_id=owner.id, title="Demo Lecture", folder_id=parent["id"], is_seed_protected=True)

    del_res = client.delete(f"/api/folders/{parent['id']}")
    assert del_res.status_code == 200
    assert del_res.json() == {"deleted": True}

    # Child folder still exists with parent_id = None
    remaining_folders = client.get("/api/folders").json()
    assert len(remaining_folders) == 1
    assert remaining_folders[0]["id"] == child["id"]
    assert remaining_folders[0]["parent_id"] is None

    # Both regular and seed-protected documents still exist and moved to root (folder_id = None)
    docs_by_id = {d["id"]: d for d in client.get("/api/documents").json()}
    assert regular_doc["id"] in docs_by_id
    assert docs_by_id[regular_doc["id"]]["folder_id"] is None
    assert seed_doc["id"] in docs_by_id
    assert docs_by_id[seed_doc["id"]]["folder_id"] is None
    assert docs_by_id[seed_doc["id"]]["is_seed_protected"] is True


@pytest.mark.parametrize(
    "error_payload",
    [
        {"code": "PGRST205", "message": "Could not find the table 'public.folders' in the schema cache"},
        {"code": "42P01", "message": 'relation "public.folders" does not exist'},
    ],
)
def test_unmigrated_folders_table_returns_503_with_exact_code(folder_env, error_payload) -> None:
    client, _, backend, _, _ = folder_env
    backend.folders_table_error = (404, error_payload)

    for method, url, kwargs in [
        ("GET", "/api/folders", {}),
        ("POST", "/api/folders", {"json": {"name": "Math"}}),
        ("PATCH", f"/api/folders/{uuid4()}", {"json": {"name": "Math"}}),
        ("DELETE", f"/api/folders/{uuid4()}", {}),
    ]:
        resp = client.request(method, url, **kwargs)
        assert resp.status_code == 503
        assert resp.json() == {
            "detail": FOLDERS_NOT_MIGRATED_DETAIL,
            "code": FOLDERS_NOT_MIGRATED_CODE,
        }


@pytest.mark.parametrize(
    "column_error",
    [
        {"code": "PGRST204", "message": "Could not find the 'folder_id' column of 'documents' in the schema cache"},
        {"code": "42703", "message": "column documents.folder_id does not exist"},
    ],
)
def test_unmigrated_documents_folder_column_graceful_fallback(folder_env, column_error) -> None:
    client, _, backend, owner, _ = folder_env
    doc = backend.seed_document(user_id=owner.id, title="Existing Lecture")
    backend.folder_column_error = (400, column_error)
    backend.folders_table_error = (
        404,
        {"code": "PGRST205", "message": "Could not find the table 'public.folders' in the schema cache"},
    )
    backend.rpc_errors_on_folder_id = True

    # GET /api/documents falls back without folder_id and returns folder_id: None
    docs_res = client.get("/api/documents")
    assert docs_res.status_code == 200
    rows = docs_res.json()
    assert len(rows) == 1
    assert rows[0]["id"] == doc["id"]
    assert rows[0]["folder_id"] is None

    # POST /api/documents/upload with folder_id gracefully falls back when unmigrated
    upload_res = client.post(
        "/api/documents/upload",
        files={"file": ("lecture.pdf", _make_pdf_bytes(), "application/pdf")},
        data={"folder_id": str(uuid4())},
    )
    assert upload_res.status_code == 200
    assert upload_res.json()["folder_id"] is None

    # PATCH /api/documents/{id} renaming title still succeeds on unmigrated DB
    rename_res = client.patch(f"/api/documents/{doc['id']}", json={"title": "Renamed Lecture"})
    assert rename_res.status_code == 200
    assert rename_res.json() == {"id": doc["id"], "title": "Renamed Lecture", "folder_id": None}

    # PATCH /api/documents/{id} changing folder_id to null returns 503 folders_not_migrated
    move_res = client.patch(f"/api/documents/{doc['id']}", json={"folder_id": None})
    assert move_res.status_code == 503
    assert move_res.json()["code"] == FOLDERS_NOT_MIGRATED_CODE


def test_upload_and_patch_documents_with_folder_id_and_seed_protection(folder_env) -> None:
    client, signed_app, backend, owner, other = folder_env

    folder_1 = client.post("/api/folders", json={"name": "Linear Algebra", "color": "pink"}).json()
    folder_2 = client.post("/api/folders", json={"name": "Deep Learning", "color": "sky"}).json()

    signed_app.dependency_overrides[optional_account] = lambda: other
    other_folder = client.post("/api/folders", json={"name": "Private Other"}).json()
    signed_app.dependency_overrides[optional_account] = lambda: owner

    # Upload into owned folder
    up_res = client.post(
        "/api/documents/upload",
        files={"file": ("linalg.pdf", _make_pdf_bytes("Eigenvalues and eigenvectors."), "application/pdf")},
        data={"folder_id": folder_1["id"]},
    )
    assert up_res.status_code == 200
    uploaded = up_res.json()
    assert uploaded["folder_id"] == folder_1["id"]
    doc_id = uploaded["document_id"]

    # Upload with empty string folder_id treated as None
    up_root = client.post(
        "/api/documents/upload",
        files={"file": ("root.pdf", _make_pdf_bytes("Root level lecture notes."), "application/pdf")},
        data={"folder_id": ""},
    )
    assert up_root.status_code == 200
    assert up_root.json()["folder_id"] is None

    # Upload with non-owned folder -> 404; invalid UUID -> 422
    assert client.post(
        "/api/documents/upload",
        files={"file": ("x.pdf", _make_pdf_bytes("Another PDF"), "application/pdf")},
        data={"folder_id": other_folder["id"]},
    ).status_code == 404
    assert client.post(
        "/api/documents/upload",
        files={"file": ("x.pdf", _make_pdf_bytes("Bad UUID"), "application/pdf")},
        data={"folder_id": "not-a-uuid"},
    ).status_code == 422

    # GET /api/documents exposes folder_id
    listed = {d["id"]: d for d in client.get("/api/documents").json()}
    assert listed[doc_id]["folder_id"] == folder_1["id"]

    # PATCH rename + move to folder_2
    patch_res = client.patch(
        f"/api/documents/{doc_id}",
        json={"title": "  Linear Algebra Ch. 1  ", "folder_id": folder_2["id"]},
    )
    assert patch_res.status_code == 200
    assert patch_res.json() == {"id": doc_id, "title": "Linear Algebra Ch. 1", "folder_id": folder_2["id"]}

    # PATCH move back to root (folder_id: null)
    root_res = client.patch(f"/api/documents/{doc_id}", json={"folder_id": None})
    assert root_res.status_code == 200
    assert root_res.json() == {"id": doc_id, "title": "Linear Algebra Ch. 1", "folder_id": None}

    # PATCH validation & ownership errors
    assert client.patch(f"/api/documents/{doc_id}", json={"title": "   "}).status_code == 422
    assert client.patch(f"/api/documents/{doc_id}", json={"title": "x" * 161}).status_code == 422
    assert client.patch(f"/api/documents/{doc_id}", json={"folder_id": other_folder["id"]}).status_code == 404
    assert client.patch(f"/api/documents/{uuid4()}", json={"title": "Ghost"}).status_code == 404
    assert client.patch(f"/api/documents/{SAMPLE_DOC_ID}", json={"title": "Hacked"}).status_code == 403

    # Seed-protected document: renaming title forbidden (403), moving folder allowed
    seed_doc = backend.seed_document(user_id=owner.id, title="Protected Demo", is_seed_protected=True)
    assert client.patch(f"/api/documents/{seed_doc['id']}", json={"title": "Renamed Demo"}).status_code == 403
    move_seed = client.patch(f"/api/documents/{seed_doc['id']}", json={"folder_id": folder_1["id"]})
    assert move_seed.status_code == 200
    assert move_seed.json() == {"id": seed_doc["id"], "title": "Protected Demo", "folder_id": folder_1["id"]}
    unfile_seed = client.patch(f"/api/documents/{seed_doc['id']}", json={"folder_id": None})
    assert unfile_seed.status_code == 200
    assert unfile_seed.json() == {"id": seed_doc["id"], "title": "Protected Demo", "folder_id": None}


def test_upload_with_folder_id_falls_back_when_rpc_ignores_or_column_missing(folder_env) -> None:
    client, _, backend, _, _ = folder_env
    folder = client.post("/api/folders", json={"name": "Physics"}).json()

    # Case 1: Old 002 RPC ignores folder_id, post-RPC update assigns it
    backend.rpc_ignores_folder_id = True
    res = client.post(
        "/api/documents/upload",
        files={"file": ("physics.pdf", _make_pdf_bytes("Newton laws of motion."), "application/pdf")},
        data={"folder_id": folder["id"]},
    )
    assert res.status_code == 200
    assert res.json()["folder_id"] == folder["id"]

    # Case 2: RPC raises missing folder_id column error, retries without folder_id
    backend.rpc_errors_on_folder_id = True
    backend.folder_column_error = (400, {"code": "42703", "message": 'column "folder_id" does not exist'})
    res2 = client.post(
        "/api/documents/upload",
        files={"file": ("physics2.pdf", _make_pdf_bytes("Thermodynamics chapter 2."), "application/pdf")},
        data={"folder_id": folder["id"]},
    )
    assert res2.status_code == 200
    assert res2.json()["folder_id"] is None


def test_folder_and_document_patch_require_authentication(folder_env) -> None:
    client, signed_app, _, _, _ = folder_env
    signed_app.dependency_overrides[optional_account] = lambda: None

    assert client.get("/api/folders").status_code == 401
    assert client.post("/api/folders", json={"name": "Math"}).status_code == 401
    assert client.patch(f"/api/folders/{uuid4()}", json={"name": "Math"}).status_code == 401
    assert client.delete(f"/api/folders/{uuid4()}").status_code == 401
    assert client.patch(f"/api/documents/{uuid4()}", json={"title": "Test"}).status_code == 401
