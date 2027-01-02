from __future__ import annotations

from contextlib import asynccontextmanager
from functools import lru_cache
from threading import Lock
from typing import Literal
from uuid import UUID

import httpx
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from postgrest.exceptions import APIError
from storage3.exceptions import StorageException

from app.core.auth import (
    CurrentAccount, OptionalAccount, PDF_TICKET_TTL, pdf_ticket_signer, signed_in_required,
    verify_pdf_ticket,
)
from app.core.config import Settings, get_settings
from app.core.deps import optional_repo_for, quota_recorder_for, resolve_gemini_api_key
from app.core.rate_limit import (
    enforce_ai_rate_limit,
    get_trusted_client_ip,
    has_byok_key,
)
from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import PdfValidationError, parse_pdf_bytes
from app.services.insights import start_ai_call_trace
from app.services.study_ai import generate_chat_reply, generate_study_pack_content
from app.storage.cloud import ApiProblem, FOLDERS_NOT_MIGRATED_CODE, cloud_for
from app.storage.repository import SAMPLE_DOC_ID, SAMPLE_PACK_ID, StoredStudyPack, WalkingSkeletonRepository
from app.study_tools.localization import study_language, vietnamese_sample_content
from app.library import router as library_router
from app.routers.folder_chat import router as folder_chat_router
from app.routers.folder_study import router as folder_study_router
from app.routers.groups import router as groups_router
from app.routers.insights import router as insights_router
from app.routers.notes import router as notes_router


def pack_content(pack: StoredStudyPack, locale: str) -> dict:
    content = {
        "title": pack.title,
        "summary_md": pack.summary_md,
        "flashcards": pack.flashcards,
        "quizzes": pack.quizzes,
    }
    if pack.id == SAMPLE_PACK_ID and locale == "vi":
        content = vietnamese_sample_content(pack.flashcards, pack.quizzes)
    return {
        **content,
        "id": pack.id,
        "document_id": pack.document_id,
        "start_page": pack.start_page,
        "end_page": pack.end_page,
        "is_public": pack.is_public,
        "is_sample": pack.document_id == SAMPLE_DOC_ID,
    }


@lru_cache
def get_repository() -> WalkingSkeletonRepository:
    settings = get_settings()
    cache = PdfLruCache(
        cache_dir=settings.pdf_cache_dir or None,
        max_mb=settings.pdf_cache_max_mb,
    )
    return WalkingSkeletonRepository(pdf_cache=cache)


class ChatRequest(BaseModel):
    document_id: UUID
    question: str = Field(min_length=1, max_length=2000)


class GenerateStudyPackRequest(BaseModel):
    document_id: UUID
    start_page: int = Field(default=1, ge=1)
    end_page: int = Field(default=30, ge=1)
    title: str | None = None
    regenerate: bool = False
    target: Literal["flashcards", "questions", "both"] = "both"
    flashcard_count: int = Field(default=10, ge=5, le=20)
    question_count: int = Field(default=10, ge=5, le=15)
    question_types: list[Literal["single", "multiple", "short"]] | None = None


class VisionRequest(BaseModel):
    mode: Literal["single", "batch"] = "single"
    pages: list[int] = Field(min_length=1, max_length=15)


def document_for(
    request: Request,
    document_id: str,
    user_id: str | None,
    *,
    with_chunks: bool = False,
    allow_group_shared: bool = False,
):
    if document_id == SAMPLE_DOC_ID:
        return get_repository().get_document(document_id)
    if user_id is None:
        raise signed_in_required()
    repo = cloud_for(request)
    if allow_group_shared and hasattr(repo, "is_document_shared_with_user"):
        document = repo.document(document_id, user_id, allow_group_shared=True)
    else:
        document = repo.document(document_id, user_id)
    if document and with_chunks:
        document.chunks = repo.load_chunks(document.id)
    return document


def pdf_path_for(request: Request, document):
    if document.is_sample and document.id == SAMPLE_DOC_ID:
        return get_repository().get_pdf_path(document.id)
    return cloud_for(request).get_pdf_path(document)


@asynccontextmanager
async def lifespan(app: FastAPI):
    with httpx.Client(
        http2=True, timeout=httpx.Timeout(30, connect=5),
        limits=httpx.Limits(max_connections=40, max_keepalive_connections=20, keepalive_expiry=60),
    ) as http:
        app.state.supabase_http = http
        app.state.cloud_lock = Lock()
        app.state.cloud_repository = None
        yield


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()
    app = FastAPI(title="SylloKite API", version="1.0.0", lifespan=lifespan)
    app.state.settings = cfg
    app.state.samples = get_repository
    app.state.rate_limit_lock = Lock()
    app.state.rate_limit_buckets = {}

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
        expose_headers=["Accept-Ranges", "Content-Range", "ETag"],
    )
    app.include_router(library_router)
    app.include_router(folder_chat_router)
    app.include_router(folder_study_router)
    app.include_router(insights_router)
    app.include_router(groups_router)
    app.include_router(notes_router)

    @app.middleware("http")
    async def set_response_cache_policy(request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers.setdefault("Cache-Control", "private, no-store")
        return response

    @app.exception_handler(APIError)
    @app.exception_handler(StorageException)
    async def handle_cloud_error(_request: Request, _error: Exception) -> JSONResponse:
        return JSONResponse(status_code=503, content={
            "detail": "Personal storage is temporarily unavailable.", "code": "storage_unavailable",
        })

    @app.exception_handler(ApiProblem)
    async def handle_api_problem(_request: Request, error: ApiProblem) -> JSONResponse:
        return JSONResponse(
            status_code=error.status_code,
            content={"detail": error.detail, "code": error.code},
            headers=error.headers,
        )

    @app.get("/health")
    def health() -> dict[str, str]:
        storage = "supabase" if cfg.supabase_url and cfg.supabase_service_role_key else "sample-only"
        return {"status": "ok", "service": "syllokite-api", "storage": storage}

    @app.get("/api/sample")
    def get_sample_ids() -> dict[str, str]:
        return {"document_id": SAMPLE_DOC_ID, "pack_id": SAMPLE_PACK_ID}

    @app.post("/api/documents/upload")
    def upload_document(
        request: Request,
        account: CurrentAccount,
        file: UploadFile = File(...),
        folder_id: str | None = Form(default=None),
    ) -> dict:
        parsed_folder_id: str | None = None
        if folder_id is not None and folder_id.strip():
            try:
                parsed_folder_id = str(UUID(folder_id.strip()))
            except ValueError as exc:
                raise HTTPException(422, "Invalid folder_id.") from exc

        raw = file.file.read(cfg.max_upload_bytes + 1)
        try:
            parsed = parse_pdf_bytes(
                raw,
                filename=file.filename or "lecture.pdf",
                max_bytes=cfg.max_upload_bytes,
                max_pages=cfg.max_pages,
            )
        except PdfValidationError as exc:
            raise ApiProblem(exc.status_code, exc.message, exc.code) from exc

        repo = cloud_for(request)
        if parsed_folder_id is not None:
            try:
                if not repo.folder(parsed_folder_id, account.id):
                    raise ApiProblem(404, "Folder not found.", "folder_not_found")
            except ApiProblem as exc:
                if exc.code == FOLDERS_NOT_MIGRATED_CODE:
                    parsed_folder_id = None
                else:
                    raise

        if parsed_folder_id is not None:
            doc, cached = repo.save_upload(account.id, parsed, raw, folder_id=parsed_folder_id)
        else:
            doc, cached = repo.save_upload(account.id, parsed, raw)
        return {
            "document_id": doc.id,
            "title": doc.title,
            "page_count": doc.page_count,
            "token_estimate": doc.token_estimate,
            "is_scanned_like": doc.is_scanned_like,
            "status": doc.status,
            "cached": cached,
            "folder_id": doc.folder_id,
        }

    @app.get("/api/documents/{document_id}")
    def get_document(document_id: UUID, request: Request, account: OptionalAccount) -> dict:
        doc = document_for(
            request,
            str(document_id),
            account.id if account else None,
            allow_group_shared=True,
        )
        if not doc:
            raise ApiProblem(404, "Document not found.", "document_not_found")
        return {
            "id": doc.id,
            "title": doc.title,
            "page_count": doc.page_count,
            "token_estimate": doc.token_estimate,
            "toc_json": doc.toc_json,
            "is_scanned_like": doc.is_scanned_like,
            "is_sample": doc.is_sample,
            "is_owner": bool(account is not None and doc.user_id == account.id),
            "status": doc.status,
            "created_at": doc.created_at,
            "folder_id": doc.folder_id,
        }

    @app.get("/api/documents/{document_id}/pdf")
    def get_document_pdf(
        document_id: UUID, request: Request, account: OptionalAccount,
        ticket: str | None = None, pack_id: UUID | None = None,
    ) -> FileResponse:
        doc_id = str(document_id)
        user_id = account.id if account else None
        if ticket is not None:
            user_id = verify_pdf_ticket(cfg, ticket, doc_id)
        if doc_id == SAMPLE_DOC_ID:
            doc = get_repository().get_document(doc_id)
        else:
            if user_id is None and pack_id is None:
                raise HTTPException(404, "PDF file not found.")
            repo = cloud_for(request)
            if hasattr(repo, "is_document_shared_with_user"):
                doc = repo.document(doc_id, user_id, allow_group_shared=True)
            else:
                doc = repo.document(doc_id, user_id)
            if not doc and pack_id:
                shared = repo.pack(str(pack_id), public_only=True)
                if shared and shared.document_id == doc_id:
                    doc = repo.document(doc_id, None, public_source=True)
        if not doc:
            raise HTTPException(status_code=404, detail="PDF file not found.")
        pdf_path = pdf_path_for(request, doc)
        if not pdf_path:
            raise HTTPException(status_code=404, detail="PDF file not found.")
        return FileResponse(
            path=pdf_path,
            media_type="application/pdf",
            headers={
                "Cache-Control": "public, max-age=86400, immutable" if doc_id == SAMPLE_DOC_ID else "private, no-store",
                "ETag": f'"{doc.sha256}"',
                "Content-Disposition": f'inline; filename="{doc.id}.pdf"',
                "Referrer-Policy": "no-referrer",
            },
        )

    @app.post("/api/documents/{document_id}/pdf-ticket")
    def issue_pdf_ticket(document_id: UUID, request: Request, account: CurrentAccount, response: Response) -> dict:
        doc_id = str(document_id)
        doc = document_for(request, doc_id, account.id, allow_group_shared=True)
        if not doc:
            raise ApiProblem(404, "Document not found.", "document_not_found")
        response.headers["Cache-Control"] = "private, no-store"
        return {
            "ticket": pdf_ticket_signer(cfg).dumps({"user_id": account.id, "document_id": doc_id}),
            "expires_in": PDF_TICKET_TTL,
        }

    @app.post("/api/documents/{document_id}/vision")
    def extract_vision(document_id: UUID, body: VisionRequest, request: Request, account: OptionalAccount) -> dict:
        doc = document_for(request, str(document_id), account.id if account else None, with_chunks=True)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        if body.mode == "single" and len(body.pages) != 1:
            raise HTTPException(status_code=400, detail="Single vision mode requires exactly 1 page.")
        if len(body.pages) > 15:
            raise HTTPException(status_code=400, detail="Batch vision supports up to 15 pages per request.")

        # Stage 1 walking skeleton returns cached visual summary or clear Gemini wiring status
        updated = []
        for p in body.pages:
            chunk = next((c for c in doc.chunks if c["page_number"] == p), None)
            if not chunk:
                continue
            if chunk["vision_status"] == "done":
                updated.append(
                    {
                        "page_number": p,
                        "vision_summary": chunk["vision_summary"],
                        "vision_status": "done",
                    }
                )
        if updated:
            return {"updated_pages": updated}

        _ = get_trusted_client_ip(request, cfg.trusted_proxy_count)
        _ = has_byok_key(request)
        raise HTTPException(
            status_code=503,
            detail="Lazy Gemini Vision extraction will be activated in Stage 2 (configure GEMINI_API_KEY or BYOK).",
        )

    @app.post("/api/chat")
    def chat_with_document(
        body: ChatRequest,
        request: Request,
        account: OptionalAccount,
        accept_language: str = Header(default="en"),
        x_gemini_api_key: str | None = Header(default=None),
    ) -> dict:
        doc = document_for(
            request,
            str(body.document_id),
            account.id if account else None,
            with_chunks=True,
            allow_group_shared=True,
        )
        pdf_path = pdf_path_for(request, doc) if doc else None
        if not doc or not pdf_path:
            raise ApiProblem(404, "Document not found.", "document_not_found")

        api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
        rate_repo = None
        # Keep anonymous sample chat deterministic (0 server AI quota spent); use Gemini for signed-in users or BYOK.
        if doc.id == SAMPLE_DOC_ID and account is None and not is_byok:
            api_key = ""
        else:
            rate_repo = optional_repo_for(request)
            enforce_ai_rate_limit(
                request,
                action="chat",
                account_id=account.id if account else None,
                repo=rate_repo,
            )

        language = study_language(accept_language)
        trace = start_ai_call_trace()
        answer, citations, ai_fallback, fallback_reason = generate_chat_reply(
            doc,
            question=body.question,
            language=language,
            pdf_path=pdf_path,
            api_key=api_key,
            model=cfg.gemini_model_fast,
            fallback_model=cfg.gemini_model_fallback,
            on_api_call=quota_recorder_for(request, rate_repo, is_byok=is_byok),
        )

        if account:
            cloud_for(request).record_turn(account.id, doc, body.question, answer, citations)
        return {
            "answer": answer,
            "citations": citations,
            "ai_fallback": ai_fallback,
            "fallback_reason": fallback_reason,
            "model_used": None if ai_fallback else trace.get("model_used"),
            "usage": trace.get("usage"),
        }

    @app.post("/api/study-packs/generate")
    def generate_study_pack(
        body: GenerateStudyPackRequest,
        request: Request,
        account: OptionalAccount,
        accept_language: str = Header(default="en"),
        x_gemini_api_key: str | None = Header(default=None),
    ) -> dict:
        language = study_language(accept_language)
        doc = document_for(request, str(body.document_id), account.id if account else None, with_chunks=True)
        pdf_path = pdf_path_for(request, doc) if doc else None
        if not doc or not pdf_path:
            raise ApiProblem(404, "Document not found.", "document_not_found")

        end_page = min(body.end_page, doc.page_count)
        if body.start_page > end_page:
            raise ApiProblem(400, "start_page cannot exceed end_page.", "invalid_page_range")
        if end_page - body.start_page + 1 > 40:
            raise ApiProblem(400, "Each Study Pack is limited to 40 pages max.", "pack_page_limit")

        if doc.id == SAMPLE_DOC_ID and account is None:
            sample = get_repository().get_study_pack(SAMPLE_PACK_ID, increment_view=False)
            if not sample or body.start_page != sample.start_page or end_page != sample.end_page:
                raise signed_in_required()
            return {
                **pack_content(sample, language.locale),
                "share_url": f"/pack/{sample.id}",
                "cached": True,
                "ai_fallback": False,
            }
        if account is None:
            raise signed_in_required()
        repo = cloud_for(request)
        existing_pack = repo.find_pack(account.id, doc.id, body.start_page, end_page, language.locale)
        if not body.regenerate and existing_pack:
            has_requested_content = (
                (body.target == "both" and (bool(existing_pack.flashcards) or bool(existing_pack.quizzes)))
                or (body.target == "flashcards" and bool(existing_pack.flashcards))
                or (body.target == "questions" and bool(existing_pack.quizzes))
            )
            if has_requested_content:
                return {
                    **pack_content(existing_pack, language.locale),
                    "share_url": f"/pack/{existing_pack.id}" if existing_pack.is_public else None,
                    "cached": True,
                    "ai_fallback": False,
                }

        enforce_ai_rate_limit(
            request,
            action="study_pack",
            account_id=account.id,
            repo=repo,
        )
        api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
        trace = start_ai_call_trace()
        summary_md, flashcards, quizzes, ai_fallback = generate_study_pack_content(
            doc,
            start_page=body.start_page,
            end_page=end_page,
            language=language,
            pdf_path=pdf_path,
            api_key=api_key,
            model=cfg.gemini_model_fast,
            fallback_model=cfg.gemini_model_fallback,
            on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
            target=body.target,
            flashcard_count=body.flashcard_count,
            question_count=body.question_count,
            question_types=body.question_types,
        )
        model_used = None if ai_fallback else trace.get("model_used")
        usage = trace.get("usage")

        # Update existing pack in-place when generating flashcards or questions independently (0 DB bloat)
        if existing_pack and hasattr(repo, "update_pack"):
            changes: dict = {}
            if body.target in ("flashcards", "both"):
                changes["flashcards"] = flashcards
            if body.target in ("questions", "both"):
                changes["quizzes"] = quizzes
            if summary_md and (body.target == "both" or not existing_pack.summary_md):
                changes["summary_md"] = summary_md
            updated = repo.update_pack(existing_pack.id, account.id, changes)
            if updated is not None:
                return {
                    **pack_content(updated, language.locale),
                    "share_url": f"/pack/{updated.id}" if updated.is_public else None,
                    "cached": False,
                    "ai_fallback": ai_fallback,
                    "model_used": model_used,
                    "usage": usage,
                }

        pack = repo.create_pack(
            account.id,
            document_id=doc.id,
            title=(body.title or f"{doc.title} ({language.citation_prefix} {body.start_page}–{end_page})"),
            start_page=body.start_page,
            end_page=end_page,
            summary_md=summary_md,
            flashcards=flashcards,
            quizzes=quizzes,
            locale=language.locale,
        )
        return {
            **pack_content(pack, language.locale),
            "share_url": None,
            "cached": False,
            "ai_fallback": ai_fallback,
            "model_used": model_used,
            "usage": usage,
        }

    @app.get("/api/study-packs/{pack_id}")
    def get_study_pack(
        pack_id: UUID, request: Request, response: Response, accept_language: str = Header(default="en")
    ) -> dict:
        pack = None
        if str(pack_id) == SAMPLE_PACK_ID:
            pack = get_repository().get_study_pack(SAMPLE_PACK_ID, increment_view=True)
        elif cfg.supabase_url and cfg.supabase_service_role_key:
            pack = cloud_for(request).read_shared_pack(str(pack_id))
        if not pack:
            raise ApiProblem(404, "Study pack not found.", "pack_not_found")
        response.headers["Vary"] = "Accept-Language"
        return {
            **pack_content(pack, study_language(accept_language).locale),
            "view_count": pack.view_count,
            "created_at": pack.created_at,
        }

    @app.delete("/api/study-packs/{pack_id}")
    def delete_study_pack(pack_id: UUID, request: Request, account: CurrentAccount) -> dict:
        if str(pack_id) == SAMPLE_PACK_ID:
            raise HTTPException(403, "The sample study pack is read-only.")
        if not cloud_for(request).delete_pack(str(pack_id), account.id):
            raise ApiProblem(404, "Study pack not found.", "pack_not_found")
        return {"deleted": True, "id": pack_id}

    return app


app = create_app()
