from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.core.auth import Account, CurrentAccount
from app.core.rate_limit import enforce_group_join_rate_limit
from app.schemas.groups import (
    DeleteGroupResponse,
    DeleteSlideNoteResponse,
    LeaveGroupResponse,
    RegenerateCodeResponse,
    RemoveSharedDocumentResponse,
    ShareDocumentRequest,
    ShareDocumentUpdateRequest,
    ShareDocumentUpdateResponse,
    SharedDocumentResponse,
    SlideNoteCreate,
    SlideNoteItem,
    StudyGroupCreate,
    StudyGroupDetail,
    StudyGroupJoin,
    StudyGroupSummary,
)
from app.storage.cloud import CloudRepository, cloud_for

router = APIRouter(prefix="/api")
Cloud = Annotated[CloudRepository, Depends(cloud_for)]


def _resolve_author_name(repo: CloudRepository, account: Account) -> str:
    stored = ""
    try:
        profile = repo.profile(account.id)
        stored = str(profile.get("display_name") or "").strip()
    except HTTPException:
        stored = ""
    meta = account.display_name.strip()
    email_prefix = account.email.split("@", 1)[0].strip() if "@" in account.email else ""
    if stored and stored != "Student":
        return stored[:80]
    if meta:
        return meta[:80]
    if email_prefix:
        return email_prefix[:80]
    if stored:
        return stored[:80]
    return "Student"


@router.get("/groups", response_model=list[StudyGroupSummary])
def list_groups(account: CurrentAccount, repo: Cloud) -> list[dict]:
    return repo.list_groups(account.id)


@router.get("/documents/{document_id}/groups", response_model=list[StudyGroupSummary])
def list_document_groups(document_id: UUID, account: CurrentAccount, repo: Cloud) -> list[dict]:
    return repo.list_groups_for_document(str(document_id), account.id)


@router.post("/groups", status_code=201, response_model=StudyGroupSummary)
def create_group(body: StudyGroupCreate, account: CurrentAccount, repo: Cloud) -> dict:
    return repo.create_group(
        account.id,
        name=body.name,
        subject=body.subject,
        max_members=body.max_members,
    )


@router.post("/groups/join", response_model=StudyGroupSummary)
def join_group(
    body: StudyGroupJoin,
    request: Request,
    account: CurrentAccount,
    repo: Cloud,
) -> dict:
    enforce_group_join_rate_limit(request, account_id=account.id, repo=repo)
    return repo.join_group(account.id, body.invite_code)


@router.get("/groups/{group_id}", response_model=StudyGroupDetail)
def get_group(group_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    return repo.get_group_detail(str(group_id), account.id)


@router.post("/groups/{group_id}/regenerate-code", response_model=RegenerateCodeResponse)
def regenerate_code(group_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    return repo.regenerate_group_code(str(group_id), account.id)


@router.delete("/groups/{group_id}", response_model=DeleteGroupResponse)
def delete_group(group_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    repo.delete_group(str(group_id), account.id)
    return {"deleted": True}


@router.delete("/groups/{group_id}/leave", response_model=LeaveGroupResponse)
def leave_group(
    group_id: UUID,
    account: CurrentAccount,
    repo: Cloud,
    user_id: UUID | None = Query(default=None),
) -> dict:
    target = str(user_id) if user_id is not None else None
    return repo.remove_group_member(str(group_id), account.id, target)


@router.post("/groups/{group_id}/documents", response_model=SharedDocumentResponse)
def share_document(
    group_id: UUID,
    body: ShareDocumentRequest,
    account: CurrentAccount,
    repo: Cloud,
) -> dict:
    return repo.share_document_with_group(
        str(group_id),
        account.id,
        str(body.document_id),
        share_owner_notes=body.share_owner_notes,
    )


@router.patch(
    "/groups/{group_id}/documents/{document_id}",
    response_model=ShareDocumentUpdateResponse,
)
def update_shared_document(
    group_id: UUID,
    document_id: UUID,
    body: ShareDocumentUpdateRequest,
    account: CurrentAccount,
    repo: Cloud,
) -> dict:
    return repo.update_shared_document_settings(
        str(group_id),
        account.id,
        str(document_id),
        share_owner_notes=body.share_owner_notes,
    )


@router.delete("/groups/{group_id}/documents/{document_id}", response_model=RemoveSharedDocumentResponse)
def unshare_document(
    group_id: UUID,
    document_id: UUID,
    account: CurrentAccount,
    repo: Cloud,
) -> dict:
    repo.unshare_document_from_group(str(group_id), account.id, str(document_id))
    return {"removed": True}


@router.get("/groups/{group_id}/documents/{document_id}/notes", response_model=list[SlideNoteItem])
def list_slide_notes(
    group_id: UUID,
    document_id: UUID,
    account: CurrentAccount,
    repo: Cloud,
    page: int | None = Query(default=None, ge=1),
) -> list[dict]:
    return repo.list_slide_notes(str(group_id), str(document_id), account.id, page=page)


@router.post(
    "/groups/{group_id}/documents/{document_id}/notes",
    status_code=201,
    response_model=SlideNoteItem,
)
def create_slide_note(
    group_id: UUID,
    document_id: UUID,
    body: SlideNoteCreate,
    account: CurrentAccount,
    repo: Cloud,
) -> dict:
    author_name = _resolve_author_name(repo, account)
    rects = [r.model_dump() for r in body.rects_json] if body.rects_json is not None else None
    return repo.create_slide_note(
        str(group_id),
        str(document_id),
        account.id,
        author_name,
        page_number=body.page_number,
        content=body.content,
        color=body.color,
        selected_text=body.selected_text,
        rects_json=rects,
    )


@router.delete("/groups/{group_id}/notes/{note_id}", response_model=DeleteSlideNoteResponse)
def delete_slide_note(
    group_id: UUID,
    note_id: UUID,
    account: CurrentAccount,
    repo: Cloud,
) -> dict:
    repo.delete_slide_note(str(group_id), str(note_id), account.id)
    return {"deleted": True}
