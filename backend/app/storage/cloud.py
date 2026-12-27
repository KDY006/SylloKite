from __future__ import annotations

import asyncio
import logging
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


class ApiProblem(HTTPException):
    def __init__(self, status_code: int, detail: str, code: str) -> None:
        super().__init__(status_code, detail)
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

    def document(self, document_id: str, user_id: str | None, *, public_source: bool = False) -> StoredDocument | None:
        if user_id is None and not public_source:
            return None
        query = self.client.table("documents").select("*").eq("id", document_id).eq("status", "ready")
        if not public_source:
            query = query.eq("user_id", user_id)
        row = first(query.limit(1).execute().data)
        return StoredDocument(**row, chunks=[]) if row else None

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

    def pack(self, pack_id: str, user_id: str | None = None, *, public_only: bool = False) -> StoredStudyPack | None:
        query = self.client.table("study_packs").select("*").eq("id", pack_id)
        if public_only or user_id is None:
            query = query.eq("is_public", True)
        elif user_id:
            query = query.or_(f"is_public.eq.true,user_id.eq.{user_id}")
        row = first(query.limit(1).execute().data)
        return StoredStudyPack(**row) if row else None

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
        row = first(self.client.table("study_packs").select("*").eq("user_id", user_id).eq(
            "document_id", document_id
        ).order("created_at", desc=True).limit(1).execute().data)
        return StoredStudyPack(**row) if row else None

    def create_pack(self, user_id: str, **content) -> StoredStudyPack:
        row = self.client.table("study_packs").insert({
            **content, "user_id": user_id, "edit_token": str(uuid4()), "is_public": False,
        }).execute().data[0]
        return StoredStudyPack(**row)

    def publish_pack(self, pack_id: str, user_id: str, is_public: bool) -> bool:
        return bool(self.client.table("study_packs").update({"is_public": is_public}).eq(
            "id", pack_id
        ).eq("user_id", user_id).execute().data)

    def delete_pack(self, pack_id: str, user_id: str) -> bool:
        return bool(self.client.table("study_packs").delete().eq("id", pack_id).eq("user_id", user_id).execute().data)

    def record_turn(self, user_id: str, doc: StoredDocument, mode: str, question: str, answer: str, citations: list) -> None:
        self.client.rpc("syllokite_record_turn", {
            "p_user": user_id, "p_document": doc.id, "p_title": doc.title, "p_mode": mode,
            "p_question": question, "p_reply": answer, "p_citations": citations,
        }).execute()

    def chat(self, user_id: str, document_id: str) -> list[dict]:
        session = first(self.client.table("chat_sessions").select("id").eq(
            "user_id", user_id
        ).eq("document_id", document_id).limit(1).execute().data)
        if not session:
            return []
        messages = self.client.table("chat_messages").select(
            "id,role,mode,content,citations,created_at"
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

    def save_attempt(self, user_id: str, pack: StoredStudyPack, answers: list[int]) -> dict:
        score = sum(answer == quiz["answer_idx"] for answer, quiz in zip(answers, pack.quizzes, strict=True))
        return self.client.table("quiz_attempts").insert({
            "user_id": user_id, "pack_id": pack.id, "score": score,
            "total_questions": len(pack.quizzes), "answers_json": answers,
        }).execute().data[0]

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
            "id,document_id,title,is_public,created_at"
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
            "study_packs": pack_rows.data,
        }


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
