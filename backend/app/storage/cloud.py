from __future__ import annotations

import asyncio
import logging
import secrets
import time
from collections import Counter
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

import httpx
from fastapi import HTTPException, Request
from postgrest.exceptions import APIError
from starlette.concurrency import run_in_threadpool
from supabase import Client, ClientOptions, create_client

from app.core.config import Settings
from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import ParsedDocument
from app.storage.repository import StoredDocument, StoredStudyPack

logger = logging.getLogger(__name__)

FOLDERS_NOT_MIGRATED_DETAIL = "Folders migration 003_folders.sql has not been applied yet."
FOLDERS_NOT_MIGRATED_CODE = "folders_not_migrated"
FOLDER_COLUMNS = "id,name,color,parent_id,created_at,updated_at"
GROUPS_NOT_MIGRATED_DETAIL = "Study groups migration 005_study_groups.sql has not been applied yet."
GROUPS_NOT_MIGRATED_CODE = "groups_not_migrated"
NOTES_NOT_MIGRATED_DETAIL = "Highlight notes migration 006_highlight_notes_and_groups.sql has not been applied yet."
NOTES_NOT_MIGRATED_CODE = "notes_not_migrated"
WORKSPACES_007_NOT_MIGRATED_DETAIL = (
    "Shared workspaces migration 007_shared_workspaces.sql has not been applied yet."
)
WORKSPACES_007_NOT_MIGRATED_CODE = "shared_workspaces_not_migrated"
NOTE_COLUMNS_006 = "id,group_id,document_id,page_number,author_id,author_name,content,color,selected_text,rects_json,created_at"
NOTE_COLUMNS_005 = "id,group_id,document_id,page_number,author_id,author_name,content,color,created_at"
_UNSET = object()
USAGE_PRUNE_INTERVAL_SECONDS = 300.0


def generate_invite_code() -> str:
    return f"{secrets.randbelow(10000):04d}"


class ApiProblem(HTTPException):
    def __init__(
        self,
        status_code: int,
        detail: str,
        code: str,
        *,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(status_code, detail, headers=headers)
        self.code = code


def first(rows: list[dict]) -> dict | None:
    return rows[0] if rows else None


def _api_error_text(exc: APIError) -> tuple[str, str]:
    code = str(getattr(exc, "code", "") or "").upper()
    message = " ".join(
        str(part)
        for part in (getattr(exc, "message", ""), getattr(exc, "details", ""), getattr(exc, "hint", ""), str(exc))
        if part
    ).lower()
    return code, message


def is_folders_table_missing(exc: APIError) -> bool:
    code, text = _api_error_text(exc)
    if code in {"PGRST205", "42P01"}:
        return True
    return (
        ("folders" in text or "relation" in text)
        and ("does not exist" in text or "schema cache" in text or "could not find the table" in text)
    )


def is_folder_column_missing(exc: APIError) -> bool:
    code, text = _api_error_text(exc)
    if code in {"PGRST204", "42703"}:
        return "folder_id" in text or "column" in text or not text.strip()
    return (
        "folder_id" in text
        and ("does not exist" in text or "schema cache" in text or "could not find" in text)
    )


def is_insights_table_missing(exc: APIError) -> bool:
    code, text = _api_error_text(exc)
    if code in {"PGRST205", "42P01"}:
        return True
    return (
        ("document_insights" in text or "relation" in text)
        and ("does not exist" in text or "schema cache" in text or "could not find the table" in text)
    )


def is_groups_table_missing(exc: APIError) -> bool:
    code, text = _api_error_text(exc)
    if code in {"PGRST205", "42P01"}:
        return True
    return (
        any(
            tbl in text
            for tbl in (
                "study_groups",
                "study_group_members",
                "study_group_documents",
                "slide_notes",
                "relation",
            )
        )
        and ("does not exist" in text or "schema cache" in text or "could not find the table" in text)
    )


def is_notes_006_column_missing(exc: APIError) -> bool:
    code, text = _api_error_text(exc)
    if code in {"PGRST204", "42703"}:
        return any(
            col in text
            for col in ("share_owner_notes", "selected_text", "rects_json", "column")
        ) or not text.strip()
    return (
        any(col in text for col in ("share_owner_notes", "selected_text", "rects_json"))
        and ("does not exist" in text or "schema cache" in text or "could not find" in text)
    )


def is_shared_workspaces_table_missing(exc: APIError) -> bool:
    code, text = _api_error_text(exc)
    if code in {"PGRST205", "42P01"}:
        return True
    if "unhandled mock route" in text:
        return True
    return (
        any(tbl in text for tbl in ("study_group_folders", "folder_insights", "relation"))
        and ("does not exist" in text or "schema cache" in text or "could not find the table" in text)
    )


def _note_payload(row: dict, *, source: str | None = None) -> dict:
    group_id = row.get("group_id")
    resolved_source = source if source is not None else ("group" if group_id else "personal")
    return {
        "id": row["id"],
        "group_id": group_id,
        "document_id": row["document_id"],
        "page_number": row["page_number"],
        "author_id": row["author_id"],
        "author_name": row["author_name"],
        "content": row["content"],
        "color": row["color"],
        "selected_text": row.get("selected_text"),
        "rects_json": row.get("rects_json"),
        "source": resolved_source,
        "created_at": row["created_at"],
    }


def _folder_payload(row: dict) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "color": row["color"],
        "parent_id": row.get("parent_id"),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


class CloudRepository:
    """Service-role access. Every private query takes the verified account ID."""

    def __init__(self, client: Client, bucket: str, cache: PdfLruCache) -> None:
        self.client = client
        self.bucket = client.storage.from_(bucket)
        self.cache = cache
        self._last_usage_prune_ts = 0.0

    def profile(self, user_id: str) -> dict:
        profile = first(self.client.table("profiles").select("*").eq("id", user_id).limit(1).execute().data)
        if not profile:
            raise HTTPException(403, "No profile exists for this account.")
        return profile

    def update_profile(self, user_id: str, changes: dict) -> dict:
        self.profile(user_id)
        self.client.table("profiles").update(changes).eq("id", user_id).execute()
        return self.profile(user_id)

    def documents(self, user_id: str) -> list[dict]:
        try:
            rows = self.client.table("documents").select(
                "id,title,page_count,is_scanned_like,status,created_at,is_seed_protected,folder_id,study_packs(count)"
            ).eq("user_id", user_id).order("created_at", desc=True).execute().data
            return [{**row, "folder_id": row.get("folder_id")} for row in rows]
        except APIError as exc:
            if not is_folder_column_missing(exc):
                raise
            rows = self.client.table("documents").select(
                "id,title,page_count,is_scanned_like,status,created_at,is_seed_protected,study_packs(count)"
            ).eq("user_id", user_id).order("created_at", desc=True).execute().data
            return [{**row, "folder_id": None} for row in rows]

    def folders(self, user_id: str) -> list[dict]:
        try:
            rows = self.client.table("folders").select(FOLDER_COLUMNS).eq(
                "user_id", user_id
            ).order("name").execute().data
        except APIError as exc:
            if is_folders_table_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        return [_folder_payload(row) for row in rows]

    def folder(self, folder_id: str, user_id: str) -> dict | None:
        try:
            row = first(
                self.client.table("folders")
                .select(FOLDER_COLUMNS)
                .eq("id", folder_id)
                .eq("user_id", user_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            if is_folders_table_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        return _folder_payload(row) if row else None

    def create_folder(
        self,
        user_id: str,
        name: str,
        color: str = "yellow",
        parent_id: str | None = None,
    ) -> dict:
        if parent_id is not None and not self.folder(parent_id, user_id):
            raise ApiProblem(404, "Parent folder not found.", "folder_not_found")
        payload = {
            "user_id": user_id,
            "name": name,
            "color": color,
            "parent_id": parent_id,
        }
        try:
            row = first(self.client.table("folders").insert(payload).execute().data)
        except APIError as exc:
            if is_folders_table_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        if not row:
            raise HTTPException(503, "Folder could not be created.")
        return _folder_payload(row)

    def update_folder(self, folder_id: str, user_id: str, changes: dict) -> dict:
        existing = self.folder(folder_id, user_id)
        if not existing:
            raise ApiProblem(404, "Folder not found.", "folder_not_found")
        if "parent_id" in changes:
            new_parent = changes["parent_id"]
            if new_parent is not None:
                if new_parent == folder_id:
                    raise ApiProblem(400, "A folder cannot be its own parent.", "folder_cycle")
                all_folders = self.folders(user_id)
                parent_by_id = {row["id"]: row.get("parent_id") for row in all_folders}
                if new_parent not in parent_by_id:
                    raise ApiProblem(404, "Parent folder not found.", "folder_not_found")
                cursor: str | None = new_parent
                visited: set[str] = set()
                while cursor is not None:
                    if cursor == folder_id:
                        raise ApiProblem(
                            400, "Cannot move a folder into one of its descendants.", "folder_cycle"
                        )
                    if cursor in visited:
                        break
                    visited.add(cursor)
                    cursor = parent_by_id.get(cursor)
        if not changes:
            return existing
        update_payload = {**changes, "updated_at": datetime.now(timezone.utc).isoformat()}
        try:
            row = first(
                self.client.table("folders")
                .update(update_payload)
                .eq("id", folder_id)
                .eq("user_id", user_id)
                .execute()
                .data
            )
        except APIError as exc:
            if is_folders_table_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        if not row:
            raise ApiProblem(404, "Folder not found.", "folder_not_found")
        return _folder_payload(row)

    def delete_folder(self, folder_id: str, user_id: str) -> None:
        if not self.folder(folder_id, user_id):
            raise ApiProblem(404, "Folder not found.", "folder_not_found")
        now = datetime.now(timezone.utc).isoformat()
        try:
            self.client.table("folders").update(
                {"parent_id": None, "updated_at": now}
            ).eq("user_id", user_id).eq("parent_id", folder_id).execute()
        except APIError as exc:
            if is_folders_table_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        try:
            self.client.table("documents").update({"folder_id": None}).eq(
                "user_id", user_id
            ).eq("folder_id", folder_id).execute()
        except APIError as exc:
            if not is_folder_column_missing(exc):
                raise
        try:
            self.client.table("folders").delete().eq("id", folder_id).eq("user_id", user_id).execute()
        except APIError as exc:
            if is_folders_table_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise

    def update_document(self, document_id: str, user_id: str, changes: dict) -> dict:
        try:
            existing = first(
                self.client.table("documents")
                .select("id,title,is_seed_protected,folder_id")
                .eq("id", document_id)
                .eq("user_id", user_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            if not is_folder_column_missing(exc):
                raise
            existing = first(
                self.client.table("documents")
                .select("id,title,is_seed_protected")
                .eq("id", document_id)
                .eq("user_id", user_id)
                .limit(1)
                .execute()
                .data
            )
            if existing is not None:
                existing = {**existing, "folder_id": None}
        if not existing:
            raise ApiProblem(404, "Document not found.", "document_not_found")
        if "title" in changes and existing.get("is_seed_protected"):
            raise HTTPException(403, "This demo document is protected and cannot be renamed.")
        if "folder_id" in changes and changes["folder_id"] is not None:
            if not self.folder(changes["folder_id"], user_id):
                raise ApiProblem(404, "Folder not found.", "folder_not_found")
        if not changes:
            return {
                "id": existing["id"],
                "title": existing["title"],
                "folder_id": existing.get("folder_id"),
            }
        try:
            row = first(
                self.client.table("documents")
                .update(changes)
                .eq("id", document_id)
                .eq("user_id", user_id)
                .execute()
                .data
            )
        except APIError as exc:
            if is_folder_column_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        if not row:
            raise ApiProblem(404, "Document not found.", "document_not_found")
        return {
            "id": row["id"],
            "title": row["title"],
            "folder_id": row.get("folder_id"),
        }

    def is_folder_shared_with_user(self, folder_id: str, user_id: str) -> bool:
        try:
            shared_rows = (
                self.client.table("study_group_folders")
                .select("group_id")
                .eq("folder_id", folder_id)
                .execute()
                .data
            )
            if not shared_rows:
                return False
            group_ids = list({row["group_id"] for row in shared_rows if row.get("group_id")})
            if not group_ids:
                return False
            membership = first(
                self.client.table("study_group_members")
                .select("group_id")
                .eq("user_id", user_id)
                .in_("group_id", group_ids)
                .limit(1)
                .execute()
                .data
            )
            return membership is not None
        except APIError as exc:
            _, text = _api_error_text(exc)
            if (
                is_shared_workspaces_table_missing(exc)
                or is_groups_table_missing(exc)
                or "unhandled mock route" in text
            ):
                return False
            raise

    def readable_folder(self, folder_id: str, user_id: str) -> tuple[dict | None, bool]:
        """Return (folder_dict, is_owner) if owned by user or shared via a study group."""
        owned = self.folder(folder_id, user_id)
        if owned:
            return owned, True
        if self.is_folder_shared_with_user(folder_id, user_id):
            try:
                row = first(
                    self.client.table("folders")
                    .select(f"{FOLDER_COLUMNS},user_id")
                    .eq("id", folder_id)
                    .limit(1)
                    .execute()
                    .data
                )
            except APIError as exc:
                if is_folders_table_missing(exc):
                    return None, False
                raise
            if row:
                return {**_folder_payload(row), "owner_id": row.get("user_id")}, False
        return None, False

    def is_document_shared_with_user(self, document_id: str, user_id: str) -> bool:
        try:
            shared_rows = (
                self.client.table("study_group_documents")
                .select("group_id")
                .eq("document_id", document_id)
                .execute()
                .data
            )
            if shared_rows:
                group_ids = list({row["group_id"] for row in shared_rows if row.get("group_id")})
                if group_ids:
                    membership = first(
                        self.client.table("study_group_members")
                        .select("group_id")
                        .eq("user_id", user_id)
                        .in_("group_id", group_ids)
                        .limit(1)
                        .execute()
                        .data
                    )
                    if membership is not None:
                        return True
        except APIError as exc:
            _, text = _api_error_text(exc)
            if not (is_groups_table_missing(exc) or "unhandled mock route" in text):
                raise

        # Also check whether the document belongs to a Workspace shared via study_group_folders
        try:
            doc_row = first(
                self.client.table("documents")
                .select("folder_id")
                .eq("id", document_id)
                .limit(1)
                .execute()
                .data
            )
            folder_id = doc_row.get("folder_id") if doc_row else None
            if folder_id:
                return self.is_folder_shared_with_user(str(folder_id), user_id)
        except APIError as exc:
            _, text = _api_error_text(exc)
            if not (is_folder_column_missing(exc) or "unhandled mock route" in text):
                raise
        return False

    def document(
        self,
        document_id: str,
        user_id: str | None,
        *,
        public_source: bool = False,
        allow_group_shared: bool = False,
    ) -> StoredDocument | None:
        if user_id is None and not public_source:
            return None
        query = self.client.table("documents").select("*").eq("id", document_id).eq("status", "ready")
        if not public_source:
            query = query.eq("user_id", user_id)
        row = first(query.limit(1).execute().data)
        if row:
            return StoredDocument(**row, chunks=[])
        if allow_group_shared and not public_source and user_id:
            if self.is_document_shared_with_user(document_id, user_id):
                shared_row = first(
                    self.client.table("documents")
                    .select("*")
                    .eq("id", document_id)
                    .eq("status", "ready")
                    .limit(1)
                    .execute()
                    .data
                )
                return StoredDocument(**shared_row, chunks=[]) if shared_row else None
        return None

    def load_chunks(self, document_id: str) -> list[dict]:
        chunks = []
        for offset in range(0, 10000, 500):
            batch = self.client.table("document_chunks").select(
                "page_number,chunk_index,content,vision_summary,vision_status,search_text,token_count,has_visual"
            ).eq("document_id", document_id).order("page_number").order("chunk_index").range(offset, offset + 499).execute().data
            chunks.extend(batch)
            if len(batch) < 500:
                break
        return chunks

    def folder_documents(
        self,
        folder_id: str,
        user_id: str,
        document_ids: list[str] | None = None,
        *,
        allow_shared: bool = False,
    ) -> list[StoredDocument]:
        owner_id = user_id
        if allow_shared:
            folder_info, is_owner = self.readable_folder(folder_id, user_id)
            if not folder_info:
                return []
            if not is_owner and folder_info.get("owner_id"):
                owner_id = str(folder_info["owner_id"])

        try:
            query = (
                self.client.table("documents")
                .select("*")
                .eq("user_id", owner_id)
                .eq("folder_id", folder_id)
                .eq("status", "ready")
                .order("created_at", desc=False)
            )
            if document_ids is not None:
                if not document_ids:
                    return []
                query = query.in_("id", document_ids)
            rows = query.execute().data
        except APIError as exc:
            if is_folder_column_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise
        docs = [StoredDocument(**row, chunks=[]) for row in rows]
        if document_ids is not None:
            order_map = {doc_id: idx for idx, doc_id in enumerate(document_ids)}
            docs.sort(key=lambda d: order_map.get(d.id, len(order_map)))
        return docs

    def folder_workspace_detail(self, folder_id: str, user_id: str) -> dict | None:
        """Return Workspace metadata, PDF list, ownership flag, and shared groups (for owner or group member)."""
        folder_info, is_owner = self.readable_folder(folder_id, user_id)
        if not folder_info:
            return None
        owner_id = user_id if is_owner else str(folder_info.get("owner_id") or "")
        try:
            query = (
                self.client.table("documents")
                .select(
                    "id,title,page_count,is_scanned_like,status,created_at,is_seed_protected,folder_id,study_packs(count)"
                )
                .eq("folder_id", folder_id)
                .eq("status", "ready")
                .order("created_at", desc=False)
            )
            if owner_id:
                query = query.eq("user_id", owner_id)
            doc_rows = query.execute().data
        except APIError as exc:
            if is_folder_column_missing(exc):
                raise ApiProblem(503, FOLDERS_NOT_MIGRATED_DETAIL, FOLDERS_NOT_MIGRATED_CODE) from exc
            raise

        docs_payload = [
            {
                "id": row["id"],
                "title": row["title"],
                "page_count": row["page_count"],
                "created_at": row["created_at"],
                "status": row.get("status", "ready"),
                "is_scanned_like": bool(row.get("is_scanned_like", False)),
                "is_seed_protected": bool(row.get("is_seed_protected", False)),
                "folder_id": row.get("folder_id"),
                "study_packs": row.get("study_packs") or [],
            }
            for row in doc_rows
        ]
        shared_groups = self.list_groups_for_folder(folder_id, user_id)
        return {
            "folder": _folder_payload(folder_info),
            "documents": docs_payload,
            "is_owner": is_owner,
            "shared_groups": shared_groups,
        }

    def get_folder_insights(self, folder_id: str) -> tuple[dict | None, bool]:
        try:
            row = first(
                self.client.table("folder_insights")
                .select("folder_id,user_id,summary_json,mindmap_json,study_pack_json,updated_at")
                .eq("folder_id", folder_id)
                .limit(1)
                .execute()
                .data
            )
            return row, True
        except APIError as exc:
            if is_shared_workspaces_table_missing(exc):
                return None, False
            raise

    def upsert_folder_insights(
        self,
        folder_id: str,
        user_id: str,
        *,
        summary_json: object = _UNSET,
        mindmap_json: object = _UNSET,
        study_pack_json: object = _UNSET,
    ) -> bool:
        """Upsert 1 canonical insights row per Workspace (owner-only). Gracefully no-ops if 007 not applied."""
        existing, migrated = self.get_folder_insights(folder_id)
        if not migrated:
            return False
        now_iso = datetime.now(timezone.utc).isoformat()
        payload = {
            "folder_id": folder_id,
            "user_id": user_id,
            "summary_json": (existing.get("summary_json") if existing else None)
            if summary_json is _UNSET
            else summary_json,
            "mindmap_json": (existing.get("mindmap_json") if existing else None)
            if mindmap_json is _UNSET
            else mindmap_json,
            "study_pack_json": (existing.get("study_pack_json") if existing else None)
            if study_pack_json is _UNSET
            else study_pack_json,
            "updated_at": now_iso,
        }
        try:
            self.client.table("folder_insights").upsert(
                payload,
                on_conflict="folder_id",
            ).execute()
            return True
        except APIError as exc:
            if is_shared_workspaces_table_missing(exc):
                return False
            raise

    def load_chunks_for_documents(self, document_ids: list[str]) -> dict[str, list[dict]]:
        """Batch-load document_chunks for multiple documents without opening any PDF files."""
        unique_ids = list(dict.fromkeys(document_ids))
        if not unique_ids:
            return {}
        by_doc: dict[str, list[dict]] = {doc_id: [] for doc_id in unique_ids}
        for offset in range(0, 12000, 1000):
            batch = (
                self.client.table("document_chunks")
                .select(
                    "document_id,page_number,chunk_index,content,vision_summary,vision_status,search_text,token_count,has_visual"
                )
                .in_("document_id", unique_ids)
                .order("page_number")
                .order("chunk_index")
                .range(offset, offset + 999)
                .execute()
                .data
            )
            for row in batch:
                did = str(row.get("document_id") or "")
                if did in by_doc:
                    by_doc[did].append(row)
            if len(batch) < 1000:
                break
        for doc_chunks in by_doc.values():
            doc_chunks.sort(
                key=lambda c: (int(c.get("page_number") or 0), int(c.get("chunk_index") or 0))
            )
        return by_doc

    def get_document_insights(self, document_id: str, user_id: str | None = None) -> tuple[dict | None, bool]:
        try:
            query = (
                self.client.table("document_insights")
                .select("document_id,toc_json,summary_md,mindmap_json,updated_at")
                .eq("document_id", document_id)
            )
            if user_id is not None:
                query = query.eq("user_id", user_id)
            row = first(query.limit(1).execute().data)
            return row, True
        except APIError as exc:
            if is_insights_table_missing(exc):
                return None, False
            raise

    def upsert_document_insights(self, document_id: str, user_id: str, changes: dict) -> bool:
        allowed_keys = {"toc_json", "summary_md", "mindmap_json"}
        safe_changes = {k: v for k, v in changes.items() if k in allowed_keys}
        if not safe_changes:
            return True
        now = datetime.now(timezone.utc).isoformat()
        try:
            existing = first(
                self.client.table("document_insights")
                .select("id")
                .eq("document_id", document_id)
                .limit(1)
                .execute()
                .data
            )
            if existing:
                self.client.table("document_insights").update(
                    {**safe_changes, "updated_at": now}
                ).eq("document_id", document_id).execute()
            else:
                try:
                    self.client.table("document_insights").insert(
                        {
                            "document_id": document_id,
                            "user_id": user_id,
                            **safe_changes,
                            "updated_at": now,
                        }
                    ).execute()
                except APIError as insert_exc:
                    code, _ = _api_error_text(insert_exc)
                    if code == "23505":
                        self.client.table("document_insights").update(
                            {**safe_changes, "updated_at": now}
                        ).eq("document_id", document_id).execute()
                    else:
                        raise
            return True
        except APIError as exc:
            if is_insights_table_missing(exc):
                return False
            raise

    def get_pdf_path(self, document: StoredDocument) -> Path:
        cached = self.cache.get(document.sha256)
        if cached is not None:
            return cached
        return self.cache.put(document.sha256, self.bucket.download(document.storage_path))

    def save_upload(
        self,
        user_id: str,
        parsed: ParsedDocument,
        content: bytes,
        *,
        protected: bool = False,
        folder_id: str | None = None,
    ) -> tuple[StoredDocument, bool]:
        def find_existing() -> dict | None:
            return first(self.client.table("documents").select("*").eq(
                "user_id", user_id
            ).eq("sha256", parsed.sha256).limit(1).execute().data)

        existing = find_existing()
        if existing:
            return StoredDocument(**existing, chunks=[]), True

        document_id = str(uuid4())
        path = f"{user_id}/{document_id}.pdf"
        self.bucket.upload(path, content, {"content-type": "application/pdf"})
        payload = {
            "id": document_id, "user_id": user_id, "sha256": parsed.sha256,
            "title": parsed.title, "page_count": parsed.page_count, "token_estimate": parsed.token_estimate,
            "toc_json": parsed.toc_json, "storage_path": path, "is_scanned_like": parsed.is_scanned_like,
            "is_seed_protected": protected,
        }
        if folder_id is not None:
            payload["folder_id"] = folder_id
        chunks_payload = [asdict(chunk) for chunk in parsed.chunks]
        try:
            row = first(self.client.rpc("syllokite_store_document", {
                "p_doc": payload, "p_chunks": chunks_payload,
            }).execute().data)
        except APIError as exc:
            if folder_id is not None and is_folder_column_missing(exc):
                fallback_payload = {k: v for k, v in payload.items() if k != "folder_id"}
                try:
                    row = first(self.client.rpc("syllokite_store_document", {
                        "p_doc": fallback_payload, "p_chunks": chunks_payload,
                    }).execute().data)
                except Exception:
                    saved = find_existing()
                    if saved and saved["id"] == document_id:
                        return StoredDocument(**saved, chunks=[]), False
                    self.bucket.remove([path])
                    raise
            else:
                # A failed network response can follow a committed insert. Check before removing the object.
                saved = find_existing()
                if saved and saved["id"] == document_id:
                    return StoredDocument(**saved, chunks=[]), False
                self.bucket.remove([path])
                raise
        except Exception:
            # A failed network response can follow a committed insert. Check before removing the object.
            saved = find_existing()
            if saved and saved["id"] == document_id:
                return StoredDocument(**saved, chunks=[]), False
            self.bucket.remove([path])
            raise
        if row:
            if folder_id is not None and row.get("folder_id") != folder_id:
                try:
                    updated = first(
                        self.client.table("documents")
                        .update({"folder_id": folder_id})
                        .eq("id", row["id"])
                        .eq("user_id", user_id)
                        .execute()
                        .data
                    )
                    if updated:
                        row = updated
                except APIError as exc:
                    if not is_folder_column_missing(exc):
                        raise
            return StoredDocument(**row, chunks=[]), False
        self.bucket.remove([path])
        existing = find_existing()
        if not existing:
            raise HTTPException(409, "The document changed during upload. Please retry.")
        return StoredDocument(**existing, chunks=[]), True

    def delete_document(self, document_id: str, user_id: str) -> None:
        table = self.client.table("documents")
        document = first(table.select("is_seed_protected").eq("id", document_id).eq("user_id", user_id).limit(1).execute().data)
        if document and document["is_seed_protected"]:
            raise HTTPException(403, "This demo document is protected and cannot be deleted.")
        if document:
            self.client.table("documents").delete().eq("id", document_id).eq(
                "user_id", user_id
            ).eq("is_seed_protected", False).execute()
        if not self.clear_pdf_deletions(user_id, document_id) and not document:
            raise HTTPException(404, "Document not found.")

    def clear_pdf_deletions(self, user_id: str, document_id: str | None = None) -> bool:
        query = self.client.table("pdf_deletions").select("*").eq("user_id", user_id)
        if document_id:
            query = query.eq("document_id", document_id)
        rows = query.execute().data
        if not rows:
            return False
        try:
            self.bucket.remove([row["storage_path"] for row in rows])
            self.client.table("pdf_deletions").delete().eq("user_id", user_id).in_(
                "document_id", [row["document_id"] for row in rows]
            ).execute()
        except Exception:
            logger.warning("PDF deletion remains queued for retry.")
        return True

    def pack(
        self,
        pack_id: str,
        user_id: str | None = None,
        *,
        public_only: bool = False,
        allow_group_shared: bool = False,
    ) -> StoredStudyPack | None:
        query = self.client.table("study_packs").select("*").eq("id", pack_id)
        if public_only or user_id is None:
            query = query.eq("is_public", True)
        elif user_id and not allow_group_shared:
            query = query.or_(f"is_public.eq.true,user_id.eq.{user_id}")
        row = first(query.limit(1).execute().data)
        if not row:
            return None
        stored = StoredStudyPack(**row)
        if allow_group_shared and user_id and not public_only:
            if stored.is_public or stored.user_id == user_id:
                return stored
            if self.is_document_shared_with_user(stored.document_id, user_id):
                return stored
            return None
        return stored

    def read_shared_pack(self, pack_id: str) -> StoredStudyPack | None:
        row = first(self.client.rpc("syllokite_read_shared_pack", {"p_pack": pack_id}).execute().data)
        return StoredStudyPack(**row) if row else None

    def find_pack(self, user_id: str, document_id: str, start: int, end: int, locale: str) -> StoredStudyPack | None:
        row = first(self.client.table("study_packs").select("*").eq("user_id", user_id).eq(
            "document_id", document_id
        ).eq("start_page", start).eq("end_page", end).eq("locale", locale).order(
            "created_at", desc=True
        ).limit(1).execute().data)
        return StoredStudyPack(**row) if row else None

    def latest_pack(self, user_id: str, document_id: str) -> StoredStudyPack | None:
        rows = self.client.table("study_packs").select("*").eq("user_id", user_id).eq(
            "document_id", document_id
        ).order("created_at", desc=True).limit(10).execute().data
        for row in rows:
            if int(row.get("start_page") or 0) > 0:
                return StoredStudyPack(**row)
        return None

    def create_pack(self, user_id: str, **content) -> StoredStudyPack:
        row = self.client.table("study_packs").insert({
            **content, "user_id": user_id, "edit_token": str(uuid4()), "is_public": False,
        }).execute().data[0]
        return StoredStudyPack(**row)

    def update_pack(self, pack_id: str, user_id: str, changes: dict) -> StoredStudyPack | None:
        if not changes:
            return self.pack(pack_id, user_id)
        row = first(
            self.client.table("study_packs")
            .update(changes)
            .eq("id", pack_id)
            .eq("user_id", user_id)
            .execute()
            .data
        )
        return StoredStudyPack(**row) if row else None

    def publish_pack(self, pack_id: str, user_id: str, is_public: bool) -> bool:
        return bool(self.client.table("study_packs").update({"is_public": is_public}).eq(
            "id", pack_id
        ).eq("user_id", user_id).execute().data)

    def delete_pack(self, pack_id: str, user_id: str) -> bool:
        return bool(self.client.table("study_packs").delete().eq("id", pack_id).eq("user_id", user_id).execute().data)

    def record_turn(self, user_id: str, doc: StoredDocument, question: str, answer: str, citations: list) -> None:
        self.client.rpc("syllokite_record_turn", {
            "p_user": user_id, "p_document": doc.id, "p_title": doc.title, "p_mode": "direct",
            "p_question": question, "p_reply": answer, "p_citations": citations,
        }).execute()

    def chat(self, user_id: str, document_id: str) -> list[dict]:
        session = first(self.client.table("chat_sessions").select("id").eq(
            "user_id", user_id
        ).eq("document_id", document_id).limit(1).execute().data)
        if not session:
            return []
        messages = self.client.table("chat_messages").select(
            "id,role,content,citations,created_at"
        ).eq("user_id", user_id).eq("session_id", session["id"]).order(
            "created_at", desc=True
        ).limit(100).execute().data
        return list(reversed(messages))

    def mark_card(self, user_id: str, pack_id: str, index: int, status: str) -> dict:
        return self.client.rpc("syllokite_mark_card", {
            "p_user": user_id, "p_pack": pack_id, "p_index": index, "p_status": status,
        }).execute().data[0]

    def pack_progress(self, user_id: str, pack_id: str) -> list[dict]:
        return self.client.table("flashcard_progress").select(
            "card_index,status,review_count,last_reviewed_at"
        ).eq("user_id", user_id).eq("pack_id", pack_id).execute().data

    def save_attempt(self, user_id: str, pack: StoredStudyPack, answers: list) -> dict:
        from app.services.study_ai import grade_quiz_question

        score = sum(
            1 for answer, quiz in zip(answers, pack.quizzes, strict=True) if grade_quiz_question(quiz, answer)
        )
        return self.client.table("quiz_attempts").insert({
            "user_id": user_id, "pack_id": pack.id, "score": score,
            "total_questions": len(pack.quizzes), "answers_json": answers,
        }).execute().data[0]

    def save_exam_attempt(
        self,
        user_id: str,
        pack_id: str,
        *,
        score: int,
        total_questions: int,
        answers_payload: list,
    ) -> dict:
        return self.client.table("quiz_attempts").insert({
            "user_id": user_id,
            "pack_id": pack_id,
            "score": score,
            "total_questions": total_questions,
            "answers_json": answers_payload,
        }).execute().data[0]

    def record_folder_exam_attempt(
        self,
        user_id: str,
        *,
        anchor_document_id: str,
        folder_name: str,
        mode: str,
        score: int,
        total_questions: int,
        document_ids: list[str],
        locale: str = "en",
    ) -> dict:
        """
        Persist a multi-document exam score into existing `quiz_attempts` (0 new SQL tables).
        Reuses at most 1 lightweight anchor row (`start_page=0, end_page=0`) per folder/title.
        """
        prefix = "Tổng hợp" if locale == "vi" else "Workspace"
        anchor_title = f"{prefix} · {folder_name}"[:140]
        existing = first(
            self.client.table("study_packs")
            .select("*")
            .eq("user_id", user_id)
            .eq("document_id", anchor_document_id)
            .eq("start_page", 0)
            .eq("end_page", 0)
            .limit(1)
            .execute()
            .data
        )
        if existing:
            pack_id = existing["id"]
            if existing.get("title") != anchor_title:
                self.client.table("study_packs").update({"title": anchor_title}).eq(
                    "id", pack_id
                ).eq("user_id", user_id).execute()
        else:
            created = self.create_pack(
                user_id,
                document_id=anchor_document_id,
                title=anchor_title,
                start_page=0,
                end_page=0,
                summary_md="",
                flashcards=[],
                quizzes=[],
                locale="vi" if locale == "vi" else "en",
            )
            pack_id = created.id

        attempt = self.save_exam_attempt(
            user_id,
            pack_id,
            score=score,
            total_questions=total_questions,
            answers_payload=[
                {
                    "mode": mode,
                    "scope": "folder",
                    "document_ids": document_ids,
                    "score": score,
                    "total": total_questions,
                }
            ],
        )
        return {**attempt, "study_packs": {"title": anchor_title}}

    async def history(self, user_id: str) -> dict:
        chats = self.client.table("chat_sessions").select(
            "id,document_id,title,updated_at"
        ).eq("user_id", user_id).order("updated_at", desc=True).limit(100)
        attempts = self.client.table("quiz_attempts").select(
            "id,pack_id,score,total_questions,completed_at,study_packs(title)"
        ).eq("user_id", user_id).order("completed_at", desc=True).limit(100)
        reviews = self.client.table("flashcard_progress").select(
            "pack_id,card_index,study_packs!inner(document_id,title,user_id,is_public,flashcards)"
        ).eq("user_id", user_id).eq("status", "review").order("last_reviewed_at", desc=True).limit(50)
        packs = self.client.table("study_packs").select(
            "id,document_id,title,start_page,is_public,created_at"
        ).eq("user_id", user_id).order("created_at", desc=True).limit(100)
        counts = {
            status: self.client.table("flashcard_progress").select(
                "pack_id", count="exact", head=True
            ).eq("user_id", user_id).eq("status", status)
            for status in ("mastered", "review")
        }

        chat_rows, attempt_rows, review_rows, pack_rows, *totals = await asyncio.gather(
            run_in_threadpool(chats.execute),
            run_in_threadpool(attempts.execute),
            run_in_threadpool(reviews.execute),
            run_in_threadpool(packs.execute),
            *(run_in_threadpool(query.execute) for query in counts.values()),
        )
        cards_to_review = []
        for review in review_rows.data:
            pack = review["study_packs"]
            owned = pack["user_id"] == user_id
            index = review["card_index"]
            if (owned or pack["is_public"]) and index < len(pack["flashcards"]):
                cards_to_review.append({
                    "pack_id": review["pack_id"], "document_id": pack["document_id"], "card_index": index,
                    "pack_title": pack["title"], "question": pack["flashcards"][index]["q"], "owned": owned,
                })
        return {
            "chat_sessions": chat_rows.data,
            "quiz_attempts": attempt_rows.data,
            "flashcard_summary": {
                status: result.count or 0 for status, result in zip(counts, totals, strict=True)
            },
            "flashcards_to_review": cards_to_review,
            "study_packs": [
                {k: v for k, v in row.items() if k != "start_page"}
                for row in pack_rows.data
                if int(row.get("start_page") or 1) > 0
            ],
        }

    # --- Study Groups & Slide Notes ---

    def _raise_if_groups_unmigrated(self, exc: APIError) -> None:
        if is_groups_table_missing(exc):
            raise ApiProblem(503, GROUPS_NOT_MIGRATED_DETAIL, GROUPS_NOT_MIGRATED_CODE) from exc
        raise exc

    def _group_summary_payload(
        self,
        group: dict,
        *,
        role: str,
        member_count: int,
        document_count: int,
    ) -> dict:
        return {
            "id": group["id"],
            "name": group["name"],
            "subject": group.get("subject"),
            "invite_code": group["invite_code"],
            "max_members": group["max_members"],
            "owner_id": group["owner_id"],
            "role": role,
            "member_count": member_count,
            "document_count": document_count,
            "created_at": group["created_at"],
        }

    def _get_group_row(self, group_id: str) -> dict | None:
        try:
            return first(
                self.client.table("study_groups")
                .select("id,name,subject,invite_code,max_members,owner_id,created_at")
                .eq("id", group_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            return None

    def _get_membership_row(self, group_id: str, user_id: str) -> dict | None:
        try:
            return first(
                self.client.table("study_group_members")
                .select("group_id,user_id,role,joined_at")
                .eq("group_id", group_id)
                .eq("user_id", user_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            return None

    def list_groups(self, user_id: str) -> list[dict]:
        try:
            memberships = (
                self.client.table("study_group_members")
                .select("group_id,role")
                .eq("user_id", user_id)
                .execute()
                .data
            )
            if not memberships:
                return []
            role_by_group = {row["group_id"]: row["role"] for row in memberships}
            group_ids = list(role_by_group.keys())
            groups = (
                self.client.table("study_groups")
                .select("id,name,subject,invite_code,max_members,owner_id,created_at")
                .in_("id", group_ids)
                .order("created_at", desc=True)
                .execute()
                .data
            )
            all_members = (
                self.client.table("study_group_members")
                .select("group_id")
                .in_("group_id", group_ids)
                .execute()
                .data
            )
            all_docs = (
                self.client.table("study_group_documents")
                .select("group_id")
                .in_("group_id", group_ids)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            return []

        member_counts = Counter(row["group_id"] for row in all_members)
        doc_counts = Counter(row["group_id"] for row in all_docs)
        return [
            self._group_summary_payload(
                group,
                role=role_by_group.get(group["id"], "member"),
                member_count=member_counts.get(group["id"], 0),
                document_count=doc_counts.get(group["id"], 0),
            )
            for group in groups
        ]

    def create_group(
        self,
        user_id: str,
        *,
        name: str,
        subject: str | None = None,
        max_members: int = 8,
    ) -> dict:
        group: dict | None = None
        for _ in range(10):
            code = generate_invite_code()
            payload = {
                "name": name,
                "subject": subject,
                "invite_code": code,
                "max_members": max_members,
                "owner_id": user_id,
            }
            try:
                group = first(self.client.table("study_groups").insert(payload).execute().data)
                break
            except APIError as exc:
                if is_groups_table_missing(exc):
                    raise ApiProblem(503, GROUPS_NOT_MIGRATED_DETAIL, GROUPS_NOT_MIGRATED_CODE) from exc
                err_code, _ = _api_error_text(exc)
                if err_code == "23505":
                    continue
                raise
        if not group:
            raise HTTPException(503, "Study group could not be created.")
        try:
            self.client.table("study_group_members").insert(
                {
                    "group_id": group["id"],
                    "user_id": user_id,
                    "role": "owner",
                }
            ).execute()
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
        return self._group_summary_payload(
            group,
            role="owner",
            member_count=1,
            document_count=0,
        )

    def join_group(self, user_id: str, invite_code: str) -> dict:
        normalized = invite_code.strip()
        try:
            group = first(
                self.client.table("study_groups")
                .select("id,name,subject,invite_code,max_members,owner_id,created_at")
                .eq("invite_code", normalized)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            group = None

        if not group:
            raise ApiProblem(404, "Study group not found for this invite code.", "group_not_found")

        group_id = group["id"]
        try:
            members = (
                self.client.table("study_group_members")
                .select("user_id,role")
                .eq("group_id", group_id)
                .execute()
                .data
            )
            docs = (
                self.client.table("study_group_documents")
                .select("document_id")
                .eq("group_id", group_id)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            members, docs = [], []

        existing = next((m for m in members if m["user_id"] == user_id), None)
        if existing:
            return self._group_summary_payload(
                group,
                role=existing["role"],
                member_count=len(members),
                document_count=len(docs),
            )

        if len(members) >= int(group["max_members"]):
            raise ApiProblem(409, "This study group has reached its maximum member limit.", "group_full")

        try:
            self.client.table("study_group_members").insert(
                {
                    "group_id": group_id,
                    "user_id": user_id,
                    "role": "member",
                }
            ).execute()
            member_count = len(members) + 1
        except APIError as exc:
            if is_groups_table_missing(exc):
                raise ApiProblem(503, GROUPS_NOT_MIGRATED_DETAIL, GROUPS_NOT_MIGRATED_CODE) from exc
            err_code, _ = _api_error_text(exc)
            if err_code == "23505":
                member_count = len(members)
            else:
                raise

        return self._group_summary_payload(
            group,
            role="member",
            member_count=member_count,
            document_count=len(docs),
        )

    def get_group_detail(self, group_id: str, user_id: str) -> dict:
        membership = self._get_membership_row(group_id, user_id)
        if not membership:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")

        try:
            member_rows = (
                self.client.table("study_group_members")
                .select("user_id,role,joined_at")
                .eq("group_id", group_id)
                .order("joined_at")
                .execute()
                .data
            )
            try:
                shared_rows = (
                    self.client.table("study_group_documents")
                    .select("document_id,shared_by,shared_at,share_owner_notes")
                    .eq("group_id", group_id)
                    .order("shared_at", desc=True)
                    .execute()
                    .data
                )
            except APIError as col_exc:
                if not is_notes_006_column_missing(col_exc):
                    raise
                shared_rows = (
                    self.client.table("study_group_documents")
                    .select("document_id,shared_by,shared_at")
                    .eq("group_id", group_id)
                    .order("shared_at", desc=True)
                    .execute()
                    .data
                )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            member_rows, shared_rows = [], []

        try:
            shared_folder_rows = (
                self.client.table("study_group_folders")
                .select("folder_id,shared_by,shared_at,share_owner_notes")
                .eq("group_id", group_id)
                .order("shared_at", desc=True)
                .execute()
                .data
            )
        except APIError as sf_exc:
            if not (is_shared_workspaces_table_missing(sf_exc) or is_groups_table_missing(sf_exc)):
                raise
            shared_folder_rows = []

        profile_ids = list(
            {row["user_id"] for row in member_rows}
            | {row["shared_by"] for row in shared_rows}
            | {row["shared_by"] for row in shared_folder_rows}
        )
        display_names: dict[str, str] = {}
        if profile_ids:
            try:
                profile_rows = (
                    self.client.table("profiles")
                    .select("id,display_name")
                    .in_("id", profile_ids)
                    .execute()
                    .data
                )
                for p in profile_rows:
                    name = str(p.get("display_name") or "").strip()
                    if name:
                        display_names[p["id"]] = name
            except APIError:
                pass

        doc_ids = [row["document_id"] for row in shared_rows]
        docs_by_id: dict[str, dict] = {}
        pack_counts: Counter[str] = Counter()
        if doc_ids:
            doc_rows = (
                self.client.table("documents")
                .select("id,title,page_count,user_id")
                .in_("id", doc_ids)
                .execute()
                .data
            )
            docs_by_id = {row["id"]: row for row in doc_rows}
            pack_rows = (
                self.client.table("study_packs")
                .select("document_id")
                .in_("document_id", doc_ids)
                .execute()
                .data
            )
            pack_counts = Counter(row["document_id"] for row in pack_rows)

        members_payload = [
            {
                "user_id": row["user_id"],
                "display_name": display_names.get(row["user_id"], "Student"),
                "role": row["role"],
                "joined_at": row["joined_at"],
            }
            for row in member_rows
        ]

        documents_payload = []
        for row in shared_rows:
            doc_info = docs_by_id.get(row["document_id"])
            if not doc_info:
                continue
            documents_payload.append(
                {
                    "document_id": row["document_id"],
                    "title": doc_info["title"],
                    "page_count": doc_info["page_count"],
                    "owner_id": doc_info.get("user_id") or row["shared_by"],
                    "shared_by": row["shared_by"],
                    "shared_by_name": display_names.get(row["shared_by"], "Student"),
                    "shared_at": row["shared_at"],
                    "study_pack_count": pack_counts.get(row["document_id"], 0),
                    "share_owner_notes": bool(row.get("share_owner_notes", False)),
                }
            )

        folders_payload: list[dict] = []
        folder_ids = [row["folder_id"] for row in shared_folder_rows]
        if folder_ids:
            try:
                folder_rows = (
                    self.client.table("folders")
                    .select("id,name,color,user_id")
                    .in_("id", folder_ids)
                    .execute()
                    .data
                )
                folders_by_id = {row["id"]: row for row in folder_rows}
                folder_doc_rows = (
                    self.client.table("documents")
                    .select("folder_id")
                    .in_("folder_id", folder_ids)
                    .eq("status", "ready")
                    .execute()
                    .data
                )
                folder_doc_counts = Counter(
                    row["folder_id"] for row in folder_doc_rows if row.get("folder_id")
                )
                for row in shared_folder_rows:
                    f_info = folders_by_id.get(row["folder_id"])
                    if not f_info:
                        continue
                    folders_payload.append(
                        {
                            "folder_id": row["folder_id"],
                            "name": f_info["name"],
                            "color": f_info.get("color", "yellow"),
                            "owner_id": f_info.get("user_id") or row["shared_by"],
                            "shared_by": row["shared_by"],
                            "shared_by_name": display_names.get(row["shared_by"], "Student"),
                            "shared_at": row["shared_at"],
                            "document_count": folder_doc_counts.get(row["folder_id"], 0),
                            "share_owner_notes": bool(row.get("share_owner_notes", False)),
                        }
                    )
            except APIError as f_exc:
                if not (is_folders_table_missing(f_exc) or is_folder_column_missing(f_exc)):
                    raise

        return {
            "id": group["id"],
            "name": group["name"],
            "subject": group.get("subject"),
            "invite_code": group["invite_code"],
            "max_members": group["max_members"],
            "owner_id": group["owner_id"],
            "role": membership["role"],
            "created_at": group["created_at"],
            "members": members_payload,
            "documents": documents_payload,
            "folders": folders_payload,
        }

    def regenerate_group_code(self, group_id: str, user_id: str) -> dict:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        if group["owner_id"] != user_id:
            raise ApiProblem(403, "Only the group owner can regenerate the invite code.", "owner_required")

        current_code = group["invite_code"]
        for _ in range(10):
            new_code = generate_invite_code()
            if new_code == current_code:
                continue
            try:
                updated = first(
                    self.client.table("study_groups")
                    .update({"invite_code": new_code})
                    .eq("id", group_id)
                    .eq("owner_id", user_id)
                    .execute()
                    .data
                )
                if updated:
                    return {"invite_code": updated["invite_code"]}
            except APIError as exc:
                if is_groups_table_missing(exc):
                    raise ApiProblem(503, GROUPS_NOT_MIGRATED_DETAIL, GROUPS_NOT_MIGRATED_CODE) from exc
                err_code, _ = _api_error_text(exc)
                if err_code == "23505":
                    continue
                raise
        raise HTTPException(503, "Could not generate a unique invite code.")

    def delete_group(self, group_id: str, user_id: str) -> None:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        if group["owner_id"] != user_id:
            raise ApiProblem(403, "Only the group owner can delete this study group.", "owner_required")
        try:
            self.client.table("study_groups").delete().eq("id", group_id).eq("owner_id", user_id).execute()
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)

    def remove_group_member(
        self,
        group_id: str,
        actor_id: str,
        target_user_id: str | None = None,
    ) -> dict:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")

        target = target_user_id or actor_id
        if target == actor_id:
            membership = self._get_membership_row(group_id, actor_id)
            if not membership:
                raise ApiProblem(404, "You are not a member of this group.", "group_not_found")
            if group["owner_id"] == actor_id:
                raise ApiProblem(
                    400,
                    "Group owner cannot leave the group. Delete the group instead.",
                    "owner_cannot_leave",
                )
        else:
            if group["owner_id"] != actor_id:
                raise ApiProblem(403, "Only the group owner can remove other members.", "owner_required")
            if not self._get_membership_row(group_id, target):
                raise ApiProblem(404, "Member not found in this group.", "member_not_found")

        try:
            self.client.table("study_group_members").delete().eq("group_id", group_id).eq(
                "user_id", target
            ).execute()
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
        return {"removed": True, "user_id": target}

    def share_document_with_group(
        self,
        group_id: str,
        user_id: str,
        document_id: str,
        *,
        share_owner_notes: bool = False,
    ) -> dict:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        if not self._get_membership_row(group_id, user_id):
            raise ApiProblem(403, "Only group members can share documents to this group.", "not_a_member")

        owned_doc = self.document(document_id, user_id)
        if not owned_doc:
            if self.is_document_shared_with_user(document_id, user_id):
                raise ApiProblem(403, "You can only share documents you own.", "not_document_owner")
            raise ApiProblem(404, "Document not found.", "document_not_found")

        def _fetch_existing() -> dict | None:
            try:
                return first(
                    self.client.table("study_group_documents")
                    .select("group_id,document_id,shared_by,shared_at,share_owner_notes")
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                    .limit(1)
                    .execute()
                    .data
                )
            except APIError as col_exc:
                if not is_notes_006_column_missing(col_exc):
                    raise
                return first(
                    self.client.table("study_group_documents")
                    .select("group_id,document_id,shared_by,shared_at")
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                    .limit(1)
                    .execute()
                    .data
                )

        try:
            existing = _fetch_existing()
            if existing:
                current_flag = bool(existing.get("share_owner_notes", False))
                if bool(share_owner_notes) != current_flag:
                    try:
                        updated = first(
                            self.client.table("study_group_documents")
                            .update({"share_owner_notes": bool(share_owner_notes)})
                            .eq("group_id", group_id)
                            .eq("document_id", document_id)
                            .execute()
                            .data
                        )
                        if updated:
                            existing = updated
                    except APIError as col_exc:
                        if not is_notes_006_column_missing(col_exc):
                            raise
                return {
                    "group_id": existing["group_id"],
                    "document_id": existing["document_id"],
                    "shared_by": existing["shared_by"],
                    "shared_at": existing["shared_at"],
                    "share_owner_notes": bool(existing.get("share_owner_notes", False)),
                }

            insert_payload = {
                "group_id": group_id,
                "document_id": document_id,
                "shared_by": user_id,
                "share_owner_notes": bool(share_owner_notes),
            }
            try:
                inserted = first(
                    self.client.table("study_group_documents")
                    .insert(insert_payload)
                    .execute()
                    .data
                )
            except APIError as insert_exc:
                if is_groups_table_missing(insert_exc):
                    raise ApiProblem(503, GROUPS_NOT_MIGRATED_DETAIL, GROUPS_NOT_MIGRATED_CODE) from insert_exc
                if is_notes_006_column_missing(insert_exc):
                    inserted = first(
                        self.client.table("study_group_documents")
                        .insert(
                            {
                                "group_id": group_id,
                                "document_id": document_id,
                                "shared_by": user_id,
                            }
                        )
                        .execute()
                        .data
                    )
                else:
                    err_code, _ = _api_error_text(insert_exc)
                    if err_code == "23505":
                        inserted = _fetch_existing()
                    else:
                        raise
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            inserted = None

        if not inserted:
            raise HTTPException(503, "Document could not be shared.")
        return {
            "group_id": inserted["group_id"],
            "document_id": inserted["document_id"],
            "shared_by": inserted["shared_by"],
            "shared_at": inserted["shared_at"],
            "share_owner_notes": bool(inserted.get("share_owner_notes", False)),
        }

    def update_shared_document_settings(
        self,
        group_id: str,
        user_id: str,
        document_id: str,
        *,
        share_owner_notes: bool,
    ) -> dict:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            shared = first(
                self.client.table("study_group_documents")
                .select("group_id,document_id,shared_by")
                .eq("group_id", group_id)
                .eq("document_id", document_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            shared = None
        if not shared:
            raise ApiProblem(404, "Shared document not found in this group.", "shared_document_not_found")

        doc_row = first(
            self.client.table("documents")
            .select("id,user_id")
            .eq("id", document_id)
            .limit(1)
            .execute()
            .data
        )
        if not doc_row:
            raise ApiProblem(404, "Document not found.", "document_not_found")
        if doc_row.get("user_id") != user_id:
            raise ApiProblem(
                403,
                "Only the document owner can change note sharing settings.",
                "not_document_owner",
            )

        try:
            updated = first(
                self.client.table("study_group_documents")
                .update({"share_owner_notes": bool(share_owner_notes)})
                .eq("group_id", group_id)
                .eq("document_id", document_id)
                .execute()
                .data
            )
        except APIError as exc:
            if is_notes_006_column_missing(exc):
                raise ApiProblem(503, NOTES_NOT_MIGRATED_DETAIL, NOTES_NOT_MIGRATED_CODE) from exc
            self._raise_if_groups_unmigrated(exc)
            updated = None

        if not updated:
            raise ApiProblem(404, "Shared document not found in this group.", "shared_document_not_found")
        return {
            "group_id": group_id,
            "document_id": document_id,
            "share_owner_notes": bool(updated.get("share_owner_notes", share_owner_notes)),
        }

    def unshare_document_from_group(self, group_id: str, user_id: str, document_id: str) -> None:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            shared = first(
                self.client.table("study_group_documents")
                .select("group_id,document_id,shared_by")
                .eq("group_id", group_id)
                .eq("document_id", document_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            shared = None

        if not shared:
            raise ApiProblem(404, "Shared document not found in this group.", "shared_document_not_found")

        is_allowed = (
            group["owner_id"] == user_id
            or shared["shared_by"] == user_id
            or self.document(document_id, user_id) is not None
        )
        if not is_allowed:
            raise ApiProblem(403, "Not allowed to unshare this document.", "forbidden")

        try:
            self.client.table("study_group_documents").delete().eq("group_id", group_id).eq(
                "document_id", document_id
            ).execute()
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)

    def _raise_if_shared_workspaces_unmigrated(self, exc: APIError) -> None:
        if is_shared_workspaces_table_missing(exc):
            raise ApiProblem(
                503,
                WORKSPACES_007_NOT_MIGRATED_DETAIL,
                WORKSPACES_007_NOT_MIGRATED_CODE,
            ) from exc
        self._raise_if_groups_unmigrated(exc)

    def share_folder_with_group(
        self,
        group_id: str,
        user_id: str,
        folder_id: str,
        *,
        share_owner_notes: bool = False,
    ) -> dict:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        if not self._get_membership_row(group_id, user_id):
            raise ApiProblem(403, "Only group members can share workspaces to this group.", "not_a_member")

        owned_folder = self.folder(folder_id, user_id)
        if not owned_folder:
            if self.is_folder_shared_with_user(folder_id, user_id):
                raise ApiProblem(403, "You can only share workspaces you own.", "not_folder_owner")
            raise ApiProblem(404, "Workspace not found.", "folder_not_found")

        try:
            existing = first(
                self.client.table("study_group_folders")
                .select("group_id,folder_id,shared_by,shared_at,share_owner_notes")
                .eq("group_id", group_id)
                .eq("folder_id", folder_id)
                .limit(1)
                .execute()
                .data
            )
            if existing:
                if bool(existing.get("share_owner_notes", False)) != bool(share_owner_notes):
                    updated = first(
                        self.client.table("study_group_folders")
                        .update({"share_owner_notes": bool(share_owner_notes)})
                        .eq("group_id", group_id)
                        .eq("folder_id", folder_id)
                        .execute()
                        .data
                    )
                    if updated:
                        existing = updated
                return {
                    "group_id": existing["group_id"],
                    "folder_id": existing["folder_id"],
                    "shared_by": existing["shared_by"],
                    "shared_at": existing["shared_at"],
                    "share_owner_notes": bool(existing.get("share_owner_notes", False)),
                }

            inserted = first(
                self.client.table("study_group_folders")
                .insert(
                    {
                        "group_id": group_id,
                        "folder_id": folder_id,
                        "shared_by": user_id,
                        "share_owner_notes": bool(share_owner_notes),
                    }
                )
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_shared_workspaces_unmigrated(exc)
            inserted = None

        if not inserted:
            raise HTTPException(503, "Workspace could not be shared.")
        return {
            "group_id": inserted["group_id"],
            "folder_id": inserted["folder_id"],
            "shared_by": inserted["shared_by"],
            "shared_at": inserted["shared_at"],
            "share_owner_notes": bool(inserted.get("share_owner_notes", False)),
        }

    def update_shared_folder_settings(
        self,
        group_id: str,
        user_id: str,
        folder_id: str,
        *,
        share_owner_notes: bool,
    ) -> dict:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            shared = first(
                self.client.table("study_group_folders")
                .select("group_id,folder_id,shared_by")
                .eq("group_id", group_id)
                .eq("folder_id", folder_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_shared_workspaces_unmigrated(exc)
            shared = None
        if not shared:
            raise ApiProblem(404, "Shared workspace not found in this group.", "shared_folder_not_found")

        folder_row = first(
            self.client.table("folders")
            .select("id,user_id")
            .eq("id", folder_id)
            .limit(1)
            .execute()
            .data
        )
        if not folder_row:
            raise ApiProblem(404, "Workspace not found.", "folder_not_found")
        if folder_row.get("user_id") != user_id:
            raise ApiProblem(
                403,
                "Only the workspace owner can change note sharing settings.",
                "not_folder_owner",
            )

        try:
            updated = first(
                self.client.table("study_group_folders")
                .update({"share_owner_notes": bool(share_owner_notes)})
                .eq("group_id", group_id)
                .eq("folder_id", folder_id)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_shared_workspaces_unmigrated(exc)
            updated = None

        if not updated:
            raise ApiProblem(404, "Shared workspace not found in this group.", "shared_folder_not_found")
        return {
            "group_id": group_id,
            "folder_id": folder_id,
            "share_owner_notes": bool(updated.get("share_owner_notes", share_owner_notes)),
        }

    def unshare_folder_from_group(self, group_id: str, user_id: str, folder_id: str) -> None:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            shared = first(
                self.client.table("study_group_folders")
                .select("group_id,folder_id,shared_by")
                .eq("group_id", group_id)
                .eq("folder_id", folder_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_shared_workspaces_unmigrated(exc)
            shared = None
        if not shared:
            raise ApiProblem(404, "Shared workspace not found in this group.", "shared_folder_not_found")

        is_allowed = (
            group["owner_id"] == user_id
            or shared["shared_by"] == user_id
            or self.folder(folder_id, user_id) is not None
        )
        if not is_allowed:
            raise ApiProblem(403, "Not allowed to unshare this workspace.", "forbidden")

        try:
            self.client.table("study_group_folders").delete().eq("group_id", group_id).eq(
                "folder_id", folder_id
            ).execute()
        except APIError as exc:
            self._raise_if_shared_workspaces_unmigrated(exc)

    def _is_document_in_group(self, group_id: str, document_id: str) -> tuple[bool, bool]:
        """Return (is_shared_in_group, share_owner_notes_enabled) checking both direct doc & folder shares."""
        is_shared = False
        share_owner_notes = False
        try:
            shared_doc = first(
                self.client.table("study_group_documents")
                .select("document_id,share_owner_notes")
                .eq("group_id", group_id)
                .eq("document_id", document_id)
                .limit(1)
                .execute()
                .data
            )
            if shared_doc:
                is_shared = True
                share_owner_notes = bool(shared_doc.get("share_owner_notes", False))
        except APIError as exc:
            if is_notes_006_column_missing(exc):
                shared_doc = first(
                    self.client.table("study_group_documents")
                    .select("document_id")
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                    .limit(1)
                    .execute()
                    .data
                )
                if shared_doc:
                    is_shared = True
            elif not (is_groups_table_missing(exc) or "unhandled mock route" in _api_error_text(exc)[1]):
                raise

        if is_shared and share_owner_notes:
            return True, True

        try:
            doc_row = first(
                self.client.table("documents")
                .select("folder_id")
                .eq("id", document_id)
                .limit(1)
                .execute()
                .data
            )
            folder_id = doc_row.get("folder_id") if doc_row else None
            if folder_id:
                shared_folder = first(
                    self.client.table("study_group_folders")
                    .select("folder_id,share_owner_notes")
                    .eq("group_id", group_id)
                    .eq("folder_id", str(folder_id))
                    .limit(1)
                    .execute()
                    .data
                )
                if shared_folder:
                    is_shared = True
                    if bool(shared_folder.get("share_owner_notes", False)):
                        share_owner_notes = True
        except APIError as exc:
            if not (
                is_shared_workspaces_table_missing(exc)
                or is_folder_column_missing(exc)
                or is_groups_table_missing(exc)
            ):
                raise

        return is_shared, share_owner_notes

    def list_slide_notes(
        self,
        group_id: str,
        document_id: str,
        user_id: str,
        *,
        page: int | None = None,
    ) -> list[dict]:
        if not self._get_membership_row(group_id, user_id):
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            try:
                query = (
                    self.client.table("slide_notes")
                    .select(NOTE_COLUMNS_006)
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                )
                if page is not None:
                    query = query.eq("page_number", page)
                rows = query.order("created_at", desc=True).execute().data
            except APIError as col_exc:
                if not is_notes_006_column_missing(col_exc):
                    raise
                query = (
                    self.client.table("slide_notes")
                    .select(NOTE_COLUMNS_005)
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                )
                if page is not None:
                    query = query.eq("page_number", page)
                rows = query.order("created_at", desc=True).execute().data
            return [_note_payload(row, source="group") for row in rows]
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            return []

    def create_slide_note(
        self,
        group_id: str,
        document_id: str,
        user_id: str,
        author_name: str,
        *,
        page_number: int,
        content: str,
        color: str = "yellow",
        selected_text: str | None = None,
        rects_json: list[dict] | None = None,
    ) -> dict:
        if not self._get_membership_row(group_id, user_id):
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            is_in_group, _ = self._is_document_in_group(group_id, document_id)
            if not is_in_group:
                raise ApiProblem(404, "Document is not shared in this group.", "shared_document_not_found")
            payload = {
                "group_id": group_id,
                "document_id": document_id,
                "page_number": page_number,
                "author_id": user_id,
                "author_name": author_name,
                "content": content,
                "color": color,
                "selected_text": selected_text,
                "rects_json": rects_json,
            }
            try:
                row = first(self.client.table("slide_notes").insert(payload).execute().data)
            except APIError as col_exc:
                if not is_notes_006_column_missing(col_exc):
                    raise
                legacy_payload = {
                    "group_id": group_id,
                    "document_id": document_id,
                    "page_number": page_number,
                    "author_id": user_id,
                    "author_name": author_name,
                    "content": content,
                    "color": color,
                }
                row = first(self.client.table("slide_notes").insert(legacy_payload).execute().data)
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            row = None
        if not row:
            raise HTTPException(503, "Slide note could not be created.")
        return _note_payload(row, source="group")

    def list_document_notes(
        self,
        document_id: str,
        user_id: str,
        *,
        owner_id: str | None = None,
        group_id: str | None = None,
        page: int | None = None,
    ) -> list[dict]:
        """
        List personal notes (when group_id is None) or group notes + optional owner personal notes
        (when group_id is provided and study_group_documents.share_owner_notes is true).
        Gracefully returns [] if slide_notes table or 006 columns do not exist yet.
        """
        if group_id is None:
            try:
                query = (
                    self.client.table("slide_notes")
                    .select(NOTE_COLUMNS_006)
                    .eq("document_id", document_id)
                    .eq("author_id", user_id)
                    .is_("group_id", "null")
                )
                if page is not None:
                    query = query.eq("page_number", page)
                rows = query.order("created_at", desc=True).execute().data
                return [_note_payload(row, source="personal") for row in rows]
            except APIError as exc:
                if is_groups_table_missing(exc) or is_notes_006_column_missing(exc):
                    return []
                raise

        # Group-scoped view: verify membership first (gracefully [] if unmigrated)
        try:
            membership = self._get_membership_row(group_id, user_id)
        except ApiProblem as prob:
            if prob.code == GROUPS_NOT_MIGRATED_CODE:
                return []
            raise
        if not membership:
            raise ApiProblem(404, "Study group not found.", "group_not_found")

        group_notes: list[dict] = []
        try:
            try:
                query = (
                    self.client.table("slide_notes")
                    .select(NOTE_COLUMNS_006)
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                )
                if page is not None:
                    query = query.eq("page_number", page)
                rows = query.order("created_at", desc=True).execute().data
            except APIError as col_exc:
                if not is_notes_006_column_missing(col_exc):
                    raise
                query = (
                    self.client.table("slide_notes")
                    .select(NOTE_COLUMNS_005)
                    .eq("group_id", group_id)
                    .eq("document_id", document_id)
                )
                if page is not None:
                    query = query.eq("page_number", page)
                rows = query.order("created_at", desc=True).execute().data
            group_notes = [_note_payload(row, source="group") for row in rows]
        except APIError as exc:
            if is_groups_table_missing(exc) or is_notes_006_column_missing(exc):
                return []
            raise

        # Optionally include document owner's personal notes when share_owner_notes is enabled
        # (via either study_group_documents OR study_group_folders)
        owner_notes: list[dict] = []
        _, share_owner_notes = self._is_document_in_group(group_id, document_id)

        if share_owner_notes:
            doc_owner_id = owner_id
            if not doc_owner_id:
                doc_row = first(
                    self.client.table("documents")
                    .select("user_id")
                    .eq("id", document_id)
                    .limit(1)
                    .execute()
                    .data
                )
                doc_owner_id = doc_row.get("user_id") if doc_row else None
            if doc_owner_id:
                try:
                    owner_q = (
                        self.client.table("slide_notes")
                        .select(NOTE_COLUMNS_006)
                        .eq("document_id", document_id)
                        .eq("author_id", doc_owner_id)
                        .is_("group_id", "null")
                    )
                    if page is not None:
                        owner_q = owner_q.eq("page_number", page)
                    owner_rows = owner_q.order("created_at", desc=True).execute().data
                    owner_notes = [_note_payload(row, source="personal") for row in owner_rows]
                except APIError as exc:
                    if not (is_groups_table_missing(exc) or is_notes_006_column_missing(exc)):
                        raise

        seen: set[str] = set()
        merged: list[dict] = []
        for note in group_notes + owner_notes:
            if note["id"] in seen:
                continue
            seen.add(note["id"])
            merged.append(note)
        merged.sort(key=lambda item: item.get("created_at") or "", reverse=True)
        return merged

    def create_document_note(
        self,
        document_id: str,
        user_id: str,
        author_name: str,
        *,
        page_number: int,
        content: str,
        color: str = "yellow",
        group_id: str | None = None,
        selected_text: str | None = None,
        rects_json: list[dict] | None = None,
    ) -> dict:
        if group_id is not None:
            return self.create_slide_note(
                group_id,
                document_id,
                user_id,
                author_name,
                page_number=page_number,
                content=content,
                color=color,
                selected_text=selected_text,
                rects_json=rects_json,
            )

        payload = {
            "group_id": None,
            "document_id": document_id,
            "page_number": page_number,
            "author_id": user_id,
            "author_name": author_name,
            "content": content,
            "color": color,
            "selected_text": selected_text,
            "rects_json": rects_json,
        }
        try:
            row = first(self.client.table("slide_notes").insert(payload).execute().data)
        except APIError as exc:
            if is_groups_table_missing(exc):
                raise ApiProblem(503, GROUPS_NOT_MIGRATED_DETAIL, GROUPS_NOT_MIGRATED_CODE) from exc
            err_code, _ = _api_error_text(exc)
            if is_notes_006_column_missing(exc) or err_code == "23502":
                raise ApiProblem(503, NOTES_NOT_MIGRATED_DETAIL, NOTES_NOT_MIGRATED_CODE) from exc
            raise
        if not row:
            raise HTTPException(503, "Slide note could not be created.")
        return _note_payload(row, source="personal")

    def delete_document_note(self, document_id: str, note_id: str, user_id: str) -> None:
        try:
            note = first(
                self.client.table("slide_notes")
                .select("id,group_id,author_id")
                .eq("id", note_id)
                .eq("document_id", document_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            note = None
        if not note:
            raise ApiProblem(404, "Slide note not found.", "note_not_found")

        note_group_id = note.get("group_id")
        if note_group_id is None:
            if note["author_id"] != user_id:
                raise ApiProblem(403, "Only the note author can delete this note.", "forbidden")
        else:
            group = self._get_group_row(note_group_id)
            is_group_owner = bool(group and group["owner_id"] == user_id)
            if note["author_id"] != user_id and not is_group_owner:
                raise ApiProblem(
                    403,
                    "Only the note author or group owner can delete this note.",
                    "forbidden",
                )

        try:
            self.client.table("slide_notes").delete().eq("id", note_id).eq("document_id", document_id).execute()
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)

    def list_groups_for_folder(self, folder_id: str, user_id: str) -> list[dict]:
        """Return the caller's study groups in which `folder_id` is shared (gracefully [] if unmigrated)."""
        try:
            shared_rows = (
                self.client.table("study_group_folders")
                .select("group_id")
                .eq("folder_id", folder_id)
                .execute()
                .data
            )
            if not shared_rows:
                return []
            shared_group_ids = list({row["group_id"] for row in shared_rows})
            memberships = (
                self.client.table("study_group_members")
                .select("group_id,role")
                .eq("user_id", user_id)
                .in_("group_id", shared_group_ids)
                .execute()
                .data
            )
            if not memberships:
                return []
            role_by_group = {row["group_id"]: row["role"] for row in memberships}
            group_ids = list(role_by_group.keys())
            groups = (
                self.client.table("study_groups")
                .select("id,name,subject,invite_code,max_members,owner_id,created_at")
                .in_("id", group_ids)
                .order("created_at", desc=True)
                .execute()
                .data
            )
            all_members = (
                self.client.table("study_group_members")
                .select("group_id")
                .in_("group_id", group_ids)
                .execute()
                .data
            )
            all_docs = (
                self.client.table("study_group_documents")
                .select("group_id")
                .in_("group_id", group_ids)
                .execute()
                .data
            )
        except APIError as exc:
            if is_shared_workspaces_table_missing(exc) or is_groups_table_missing(exc):
                return []
            raise

        member_counts = Counter(row["group_id"] for row in all_members)
        doc_counts = Counter(row["group_id"] for row in all_docs)
        return [
            self._group_summary_payload(
                group,
                role=role_by_group.get(group["id"], "member"),
                member_count=member_counts.get(group["id"], 0),
                document_count=doc_counts.get(group["id"], 0),
            )
            for group in groups
        ]

    def list_groups_for_document(self, document_id: str, user_id: str) -> list[dict]:
        """Return caller's study groups where `document_id` (or its Workspace) is shared."""
        shared_group_ids_set: set[str] = set()
        try:
            shared_rows = (
                self.client.table("study_group_documents")
                .select("group_id")
                .eq("document_id", document_id)
                .execute()
                .data
            )
            shared_group_ids_set.update(row["group_id"] for row in shared_rows if row.get("group_id"))
        except APIError as exc:
            if is_groups_table_missing(exc):
                return []
            raise

        try:
            doc_row = first(
                self.client.table("documents")
                .select("folder_id")
                .eq("id", document_id)
                .limit(1)
                .execute()
                .data
            )
            folder_id = doc_row.get("folder_id") if doc_row else None
            if folder_id:
                sf_rows = (
                    self.client.table("study_group_folders")
                    .select("group_id")
                    .eq("folder_id", str(folder_id))
                    .execute()
                    .data
                )
                shared_group_ids_set.update(row["group_id"] for row in sf_rows if row.get("group_id"))
        except APIError as exc:
            if not (
                is_shared_workspaces_table_missing(exc)
                or is_folder_column_missing(exc)
                or is_groups_table_missing(exc)
            ):
                raise

        if not shared_group_ids_set:
            return []
        try:
            shared_group_ids = list(shared_group_ids_set)
            memberships = (
                self.client.table("study_group_members")
                .select("group_id,role")
                .eq("user_id", user_id)
                .in_("group_id", shared_group_ids)
                .execute()
                .data
            )
            if not memberships:
                return []
            role_by_group = {row["group_id"]: row["role"] for row in memberships}
            group_ids = list(role_by_group.keys())
            groups = (
                self.client.table("study_groups")
                .select("id,name,subject,invite_code,max_members,owner_id,created_at")
                .in_("id", group_ids)
                .order("created_at", desc=True)
                .execute()
                .data
            )
            all_members = (
                self.client.table("study_group_members")
                .select("group_id")
                .in_("group_id", group_ids)
                .execute()
                .data
            )
            all_docs = (
                self.client.table("study_group_documents")
                .select("group_id")
                .in_("group_id", group_ids)
                .execute()
                .data
            )
        except APIError as exc:
            if is_groups_table_missing(exc):
                return []
            raise

        member_counts = Counter(row["group_id"] for row in all_members)
        doc_counts = Counter(row["group_id"] for row in all_docs)
        return [
            self._group_summary_payload(
                group,
                role=role_by_group.get(group["id"], "member"),
                member_count=member_counts.get(group["id"], 0),
                document_count=doc_counts.get(group["id"], 0),
            )
            for group in groups
        ]

    def get_usage_counter(self, bucket_key: str) -> int | None:
        """
        Read current active count from `usage_counters`.
        Returns 0 if absent/expired, or None if the table is unavailable (caller falls back to memory).
        """
        now_utc = datetime.now(timezone.utc)
        try:
            row = first(
                self.client.table("usage_counters")
                .select("bucket_key,count,expires_at")
                .eq("bucket_key", bucket_key)
                .limit(1)
                .execute()
                .data
            )
            if not row:
                return 0
            exp_raw = str(row.get("expires_at") or "").replace("Z", "+00:00")
            try:
                exp_dt = datetime.fromisoformat(exp_raw)
                if exp_dt.tzinfo is None:
                    exp_dt = exp_dt.replace(tzinfo=timezone.utc)
            except ValueError:
                return 0
            if exp_dt <= now_utc:
                return 0
            return int(row.get("count") or 0)
        except Exception:
            return None

    def _maybe_prune_expired_usage_counters(self, now_utc: datetime) -> None:
        """Best-effort opportunistic cleanup of expired `usage_counters` rows (throttled every 5m)."""
        now_mono = time.monotonic()
        if (
            self._last_usage_prune_ts > 0.0
            and now_mono - self._last_usage_prune_ts < USAGE_PRUNE_INTERVAL_SECONDS
        ):
            return
        self._last_usage_prune_ts = now_mono
        try:
            self.client.table("usage_counters").delete().lt(
                "expires_at", now_utc.isoformat()
            ).execute()
        except Exception:
            # Never block or fail the main request on best-effort cleanup
            pass

    def increment_usage_counter(self, bucket_key: str, expires_at_iso: str) -> int | None:
        """
        Increment a persistent rate-limit counter in `usage_counters`.
        Returns the updated count, or None if the table is unavailable so the caller
        can fall back cleanly to in-memory limiting.
        """
        now_utc = datetime.now(timezone.utc)
        try:
            row = first(
                self.client.table("usage_counters")
                .select("bucket_key,count,expires_at")
                .eq("bucket_key", bucket_key)
                .limit(1)
                .execute()
                .data
            )
            if row:
                exp_raw = str(row.get("expires_at") or "").replace("Z", "+00:00")
                try:
                    exp_dt = datetime.fromisoformat(exp_raw)
                    if exp_dt.tzinfo is None:
                        exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                except ValueError:
                    exp_dt = now_utc
                if exp_dt > now_utc:
                    new_count = int(row.get("count") or 0) + 1
                    self.client.table("usage_counters").update(
                        {"count": new_count}
                    ).eq("bucket_key", bucket_key).execute()
                    self._maybe_prune_expired_usage_counters(now_utc)
                    return new_count
                self.client.table("usage_counters").update(
                    {"count": 1, "expires_at": expires_at_iso}
                ).eq("bucket_key", bucket_key).execute()
                self._maybe_prune_expired_usage_counters(now_utc)
                return 1

            self.client.table("usage_counters").upsert(
                {"bucket_key": bucket_key, "count": 1, "expires_at": expires_at_iso},
                on_conflict="bucket_key",
            ).execute()
            self._maybe_prune_expired_usage_counters(now_utc)
            return 1
        except Exception:
            return None

    def delete_slide_note(self, group_id: str, note_id: str, user_id: str) -> None:
        group = self._get_group_row(group_id)
        if not group:
            raise ApiProblem(404, "Study group not found.", "group_not_found")
        try:
            note = first(
                self.client.table("slide_notes")
                .select("id,author_id")
                .eq("id", note_id)
                .eq("group_id", group_id)
                .limit(1)
                .execute()
                .data
            )
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)
            note = None
        if not note:
            raise ApiProblem(404, "Slide note not found.", "note_not_found")
        if note["author_id"] != user_id and group["owner_id"] != user_id:
            raise ApiProblem(403, "Only the note author or group owner can delete this note.", "forbidden")
        try:
            self.client.table("slide_notes").delete().eq("id", note_id).eq("group_id", group_id).execute()
        except APIError as exc:
            self._raise_if_groups_unmigrated(exc)


def build_cloud(
    url: str, key: str, bucket: str, cache_dir: str, cache_mb: int, *, http_client: httpx.Client | None = None,
) -> CloudRepository:
    client = create_client(url, key, options=ClientOptions(
        auto_refresh_token=False, persist_session=False, httpx_client=http_client,
    ))
    if client.storage.get_bucket(bucket).public:
        raise HTTPException(503, "The PDF storage bucket must be private.")
    # Initialize the SDK's lazy PostgREST client before publishing the repository to other threads.
    _ = client.postgrest
    return CloudRepository(client, bucket, PdfLruCache(cache_dir or None, cache_mb))


def cloud_for(request: Request) -> CloudRepository:
    settings: Settings = request.app.state.settings
    if not (settings.supabase_url and settings.supabase_service_role_key):
        raise HTTPException(503, "Personal storage is not configured.")
    state = request.app.state
    with state.cloud_lock:
        if state.cloud_repository is None:
            state.cloud_repository = build_cloud(
                settings.supabase_url, settings.supabase_service_role_key, settings.supabase_storage_bucket,
                settings.pdf_cache_dir, settings.pdf_cache_max_mb, http_client=state.supabase_http,
            )
    return state.cloud_repository
