from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel

from app.core.auth import CurrentAccount
from app.core.config import Settings
from app.core.deps import (
    quota_recorder_for,
    repo_for,
    require_readable_document,
    resolve_gemini_api_key,
)
from app.core.rate_limit import enforce_ai_rate_limit
from app.services.insights import (
    generate_mindmap_with_status,
    generate_summary_with_status,
    generate_toc_with_status,
    start_ai_call_trace,
)
from app.storage.cloud import ApiProblem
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


@router.get("/documents/{document_id}/insights")
def get_document_insights(
    document_id: UUID,
    request: Request,
    account: CurrentAccount,
) -> dict:
    doc = require_readable_document(request, document_id, account, with_chunks=True)
    if doc.is_sample:
        return {
            "toc": None,
            "summary_md": None,
            "mindmap": None,
            "updated_at": None,
            "migrated": True,
        }
    row, migrated = repo_for(request).get_document_insights(doc.id)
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
    doc = require_readable_document(request, document_id, account, with_chunks=True)
    repo = None if doc.is_sample else repo_for(request)

    if not req.force and repo is not None:
        row, _ = repo.get_document_insights(doc.id)
        cached_toc = row.get("toc_json") if row else None
        if isinstance(cached_toc, list) and len(cached_toc) > 0:
            return {"toc": cached_toc, "cached": True, "ai_fallback": False}

    enforce_ai_rate_limit(request, action="insights", account_id=account.id, repo=repo)
    settings: Settings = request.app.state.settings
    locale = study_language(accept_language).locale
    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    trace = start_ai_call_trace()
    toc, ai_fallback = generate_toc_with_status(
        doc,
        locale=locale,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
    )

    if repo is not None:
        repo.upsert_document_insights(doc.id, doc.user_id or account.id, {"toc_json": toc})

    return {
        "toc": toc,
        "cached": False,
        "ai_fallback": ai_fallback,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
    }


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
    doc = require_readable_document(request, document_id, account, with_chunks=True)
    settings: Settings = request.app.state.settings
    locale = study_language(accept_language).locale
    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    repo = None if doc.is_sample else repo_for(request)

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
        enforce_ai_rate_limit(request, action="insights", account_id=account.id, repo=repo)
        trace = start_ai_call_trace()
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
            on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
        )
        return {
            "summary_md": summary_md,
            "scope": "range",
            "page": None,
            "start_page": s_page,
            "end_page": e_page,
            "cached": False,
            "ai_fallback": ai_fallback,
            "model_used": None if ai_fallback else trace.get("model_used"),
            "usage": trace.get("usage"),
        }

    if req.scope == "page":
        if req.page is None or not (1 <= req.page <= doc.page_count):
            raise ApiProblem(
                400,
                f"Page must be between 1 and {doc.page_count}.",
                "invalid_page",
            )
        enforce_ai_rate_limit(request, action="insights", account_id=account.id, repo=repo)
        trace = start_ai_call_trace()
        summary_md, ai_fallback = generate_summary_with_status(
            doc,
            locale=locale,
            scope="page",
            page=req.page,
            api_key=api_key,
            model=settings.gemini_model_fast,
            fallback_model=settings.gemini_model_fallback,
            on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
        )
        return {
            "summary_md": summary_md,
            "scope": "page",
            "page": req.page,
            "cached": False,
            "ai_fallback": ai_fallback,
            "model_used": None if ai_fallback else trace.get("model_used"),
            "usage": trace.get("usage"),
        }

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

    enforce_ai_rate_limit(request, action="insights", account_id=account.id, repo=repo)
    trace = start_ai_call_trace()
    summary_md, ai_fallback = generate_summary_with_status(
        doc,
        locale=locale,
        scope="document",
        page=None,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
    )
    if repo is not None:
        repo.upsert_document_insights(doc.id, doc.user_id or account.id, {"summary_md": summary_md})

    return {
        "summary_md": summary_md,
        "scope": "document",
        "page": None,
        "cached": False,
        "ai_fallback": ai_fallback,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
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
    doc = require_readable_document(request, document_id, account, with_chunks=True)
    repo = None if doc.is_sample else repo_for(request)

    if not req.force and repo is not None:
        row, _ = repo.get_document_insights(doc.id)
        cached_mindmap = row.get("mindmap_json") if row else None
        if isinstance(cached_mindmap, dict) and cached_mindmap.get("label"):
            return {"mindmap": cached_mindmap, "cached": True, "ai_fallback": False}

    enforce_ai_rate_limit(request, action="insights", account_id=account.id, repo=repo)
    settings: Settings = request.app.state.settings
    locale = study_language(accept_language).locale
    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    trace = start_ai_call_trace()
    mindmap, ai_fallback = generate_mindmap_with_status(
        doc,
        locale=locale,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
    )

    if repo is not None:
        repo.upsert_document_insights(doc.id, doc.user_id or account.id, {"mindmap_json": mindmap})

    return {
        "mindmap": mindmap,
        "cached": False,
        "ai_fallback": ai_fallback,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
    }
