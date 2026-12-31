from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Header, Query, Request

from app.core.auth import CurrentAccount
from app.core.config import Settings
from app.core.deps import (
    optional_repo_for,
    repo_for,
    require_readable_document,
    resolve_author_name,
)
from app.core.rate_limit import get_ai_quota_usage
from app.schemas.groups import (
    AiQuotaResponse,
    DeleteSlideNoteResponse,
    DocumentNoteCreate,
    SlideNoteItem,
)

router = APIRouter(prefix="/api")


@router.get("/documents/{document_id}/notes", response_model=list[SlideNoteItem])
def list_document_notes(
    document_id: UUID,
    request: Request,
    account: CurrentAccount,
    group_id: UUID | None = Query(default=None),
    page: int | None = Query(default=None, ge=1),
) -> list[dict]:
    doc = require_readable_document(request, document_id, account)
    repo = optional_repo_for(request)
    if repo is None:
        return []
    return repo.list_document_notes(
        str(document_id),
        account.id,
        owner_id=doc.user_id,
        group_id=str(group_id) if group_id is not None else None,
        page=page,
    )


@router.post(
    "/documents/{document_id}/notes",
    status_code=201,
    response_model=SlideNoteItem,
)
def create_document_note(
    document_id: UUID,
    body: DocumentNoteCreate,
    request: Request,
    account: CurrentAccount,
) -> dict:
    require_readable_document(request, document_id, account)
    repo = repo_for(request)
    author_name = resolve_author_name(repo, account)
    rects = [r.model_dump() for r in body.rects_json] if body.rects_json is not None else None
    return repo.create_document_note(
        str(document_id),
        account.id,
        author_name,
        page_number=body.page_number,
        content=body.content,
        color=body.color,
        group_id=str(body.group_id) if body.group_id is not None else None,
        selected_text=body.selected_text,
        rects_json=rects,
    )


@router.delete(
    "/documents/{document_id}/notes/{note_id}",
    response_model=DeleteSlideNoteResponse,
)
def delete_document_note(
    document_id: UUID,
    note_id: UUID,
    request: Request,
    account: CurrentAccount,
) -> dict:
    repo = repo_for(request)
    repo.delete_document_note(str(document_id), str(note_id), account.id)
    return {"deleted": True}


@router.get("/ai/quota", response_model=AiQuotaResponse)
def get_ai_quota(
    request: Request,
    _account: CurrentAccount,
    x_gemini_api_key: str | None = Header(default=None),
) -> dict:
    settings: Settings = request.app.state.settings
    repo = optional_repo_for(request)
    rpd_used, rpm_used = get_ai_quota_usage(request, repo=repo)
    return {
        "model": settings.gemini_model_fast,
        "fallback_model": settings.gemini_model_fallback,
        "rpd_used": rpd_used,
        "rpd_limit": settings.ai_quota_rpd_limit,
        "rpm_used": rpm_used,
        "rpm_limit": settings.ai_quota_rpm_limit,
        "is_byok": bool((x_gemini_api_key or "").strip()),
    }
