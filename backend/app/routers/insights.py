from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel

from app.core.auth import CurrentAccount
from app.core.config import Settings
from app.core.rate_limit import enforce_ai_rate_limit, has_byok_key, record_ai_quota_usage
from app.services.insights import (
    generate_mindmap_with_status,
    generate_summary_with_status,
    generate_toc_with_status,
)
from app.storage.cloud import ApiProblem, CloudRepository, cloud_for
from app.storage.repository import StoredDocument
from app.study_tools.localization import study_language

router = APIRouter(prefix="/api")


class InsightsGenerateRequest(BaseModel):
    force: bool = False


class SummaryGenerateRequest(BaseModel):
    scope: Literal["document", "page", "range"] = "document"
    page: int | None = None
    start_page: int | None = None
    end_page: int | None = None
    force: bool = False


def _repo_for(request: Request) -> CloudRepository:
    override = request.app.dependency_overrides.get(cloud_for)
    if override is not None:
        return override()
    from app import main as app_main

    return app_main.cloud_for(request)


def _document_for_reader(request: Request, document_id: UUID, account: CurrentAccount) -> StoredDocument:
    from app import main as app_main

    doc = app_main.document_for(
        request,
        str(document_id),
        account.id,
        with_chunks=True,
        allow_group_shared=True,
    )
    if not doc:
        raise ApiProblem(404, "Document not found.", "document_not_found")
    return doc


def _resolve_api_key(request: Request, x_gemini_api_key: str | None) -> str:
    header_key = (x_gemini_api_key or "").strip()
    if header_key:
        return header_key
    settings: Settings = request.app.state.settings
    return (settings.gemini_api_key or "").strip()


@router.get("/documents/{document_id}/insights")
def get_document_insights(
    document_id: UUID,
    request: Request,
    account: CurrentAccount,
) -> dict:
    doc = _document_for_reader(request, document_id, account)
    if doc.is_sample:
        return {
            "toc": None,
            "summary_md": None,
            "mindmap": None,
            "updated_at": None,
            "migrated": True,
        }
    row, migrated = _repo_for(request).get_document_insights(doc.id)
    if not row:
        return {
            "toc": None,
            "summary_md": None,
            "mindmap": None,
            "updated_at": None,
            "migrated": migrated,
        }
    return {
        "toc": row.get("toc_json"),
        "summary_md": row.get("summary_md"),
        "mindmap": row.get("mindmap_json"),
        "updated_at": row.get("updated_at"),
        "migrated": migrated,
    }


@router.post("/documents/{document_id}/toc")
def create_document_toc(
    document_id: UUID,
    request: Request,
    account: CurrentAccount,
    body: InsightsGenerateRequest | None = None,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict:
    req = body or InsightsGenerateRequest()
    doc = _document_for_reader(request, document_id, account)
    repo = None if doc.is_sample else _repo_for(request)

    if not req.force and repo is not None:
        row, _ = repo.get_document_insights(doc.id)
        cached_toc = row.get("toc_json") if row else None
        if isinstance(cached_toc, list) and len(cached_toc) > 0:
            return {"toc": cached_toc, "cached": True, "ai_fallback": False}

    enforce_ai_rate_limit(
        request,
        action="insights",
        account_id=account.id,
        repo=repo,
    )
    settings: Settings = request.app.state.settings
    locale = study_language(accept_language).locale
    api_key = _resolve_api_key(request, x_gemini_api_key)
    on_api_call = None if has_byok_key(request) else (lambda: record_ai_quota_usage(request, repo=repo))
    toc, ai_fallback = generate_toc_with_status(
        doc,
        locale=locale,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=on_api_call,
    )

    if repo is not None:
        repo.upsert_document_insights(doc.id, doc.user_id or account.id, {"toc_json": toc})

    return {"toc": toc, "cached": False, "ai_fallback": ai_fallback}


@router.post("/documents/{document_id}/summary")
def create_document_summary(
    document_id: UUID,
    request: Request,
    account: CurrentAccount,
    body: SummaryGenerateRequest | None = None,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict:
    req = body or SummaryGenerateRequest()
    doc = _document_for_reader(request, document_id, account)
    settings: Settings = request.app.state.settings
    locale = study_language(accept_language).locale
    api_key = _resolve_api_key(request, x_gemini_api_key)

    if req.scope == "range":
        s_page = req.start_page
        e_page = req.end_page
        if (
            s_page is None
            or e_page is None
            or not (1 <= s_page <= doc.page_count)
            or not (1 <= e_page <= doc.page_count)
            or s_page > e_page
        ):
            raise ApiProblem(
                400,
                f"Page range must be within 1 and {doc.page_count} with start_page <= end_page.",
                "invalid_page_range",
            )
        range_repo = None if doc.is_sample else _repo_for(request)
        enforce_ai_rate_limit(
            request,
            action="insights",
            account_id=account.id,
            repo=range_repo,
        )
        range_on_api_call = (
            None if has_byok_key(request) else (lambda: record_ai_quota_usage(request, repo=range_repo))
        )
        summary_md, ai_fallback = generate_summary_with_status(
            doc,
            locale=locale,
            scope="range",
            page=None,
            start_page=s_page,
            end_page=e_page,
            api_key=api_key,
            model=settings.gemini_model_fast,
            fallback_model=settings.gemini_model_fallback,
            on_api_call=range_on_api_call,
        )
        return {
            "summary_md": summary_md,
            "scope": "range",
            "page": None,
            "start_page": s_page,
            "end_page": e_page,
            "cached": False,
            "ai_fallback": ai_fallback,
        }

    if req.scope == "page":
        if req.page is None or not (1 <= req.page <= doc.page_count):
            raise ApiProblem(
                400,
                f"Page must be between 1 and {doc.page_count}.",
                "invalid_page",
            )
        page_repo = None if doc.is_sample else _repo_for(request)
        enforce_ai_rate_limit(
            request,
            action="insights",
            account_id=account.id,
            repo=page_repo,
        )
        page_on_api_call = (
            None if has_byok_key(request) else (lambda: record_ai_quota_usage(request, repo=page_repo))
        )
        summary_md, ai_fallback = generate_summary_with_status(
            doc,
            locale=locale,
            scope="page",
            page=req.page,
            api_key=api_key,
            model=settings.gemini_model_fast,
            fallback_model=settings.gemini_model_fallback,
            on_api_call=page_on_api_call,
        )
        return {
            "summary_md": summary_md,
            "scope": "page",
            "page": req.page,
            "cached": False,
            "ai_fallback": ai_fallback,
        }

    repo = None if doc.is_sample else _repo_for(request)
    if not req.force and repo is not None:
        row, _ = repo.get_document_insights(doc.id)
        cached_summary = row.get("summary_md") if row else None
        if isinstance(cached_summary, str) and cached_summary.strip():
            return {
                "summary_md": cached_summary,
                "scope": "document",
                "page": None,
                "cached": True,
                "ai_fallback": False,
            }

    enforce_ai_rate_limit(
        request,
        action="insights",
        account_id=account.id,
        repo=repo,
    )
    doc_on_api_call = None if has_byok_key(request) else (lambda: record_ai_quota_usage(request, repo=repo))
    summary_md, ai_fallback = generate_summary_with_status(
        doc,
        locale=locale,
        scope="document",
        page=None,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=doc_on_api_call,
    )
    if repo is not None:
        repo.upsert_document_insights(doc.id, doc.user_id or account.id, {"summary_md": summary_md})

    return {
        "summary_md": summary_md,
        "scope": "document",
        "page": None,
        "cached": False,
        "ai_fallback": ai_fallback,
    }


@router.post("/documents/{document_id}/mindmap")
def create_document_mindmap(
    document_id: UUID,
    request: Request,
    account: CurrentAccount,
    body: InsightsGenerateRequest | None = None,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict:
    req = body or InsightsGenerateRequest()
    doc = _document_for_reader(request, document_id, account)
    repo = None if doc.is_sample else _repo_for(request)

    if not req.force and repo is not None:
        row, _ = repo.get_document_insights(doc.id)
        cached_mindmap = row.get("mindmap_json") if row else None
        if isinstance(cached_mindmap, dict) and cached_mindmap.get("label"):
            return {"mindmap": cached_mindmap, "cached": True, "ai_fallback": False}

    enforce_ai_rate_limit(
        request,
        action="insights",
        account_id=account.id,
        repo=repo,
    )
    settings: Settings = request.app.state.settings
    locale = study_language(accept_language).locale
    api_key = _resolve_api_key(request, x_gemini_api_key)
    on_api_call = None if has_byok_key(request) else (lambda: record_ai_quota_usage(request, repo=repo))
    mindmap, ai_fallback = generate_mindmap_with_status(
        doc,
        locale=locale,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=on_api_call,
    )

    if repo is not None:
        repo.upsert_document_insights(doc.id, doc.user_id or account.id, {"mindmap_json": mindmap})

    return {"mindmap": mindmap, "cached": False, "ai_fallback": ai_fallback}
