from dataclasses import asdict
from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from supabase_auth.errors import AuthApiError

from app.core.auth import Account, CurrentAccount
from app.core.config import Settings
from app.core.deps import quota_recorder_for, resolve_gemini_api_key
from app.core.rate_limit import (
    check_study_coach_cooldown,
    enforce_ai_rate_limit,
    record_study_coach_cooldown,
)
from app.services.insights import start_ai_call_trace
from app.services.study_ai import generate_study_coach_advice
from app.storage.cloud import CloudRepository, cloud_for
from app.storage.repository import SAMPLE_DOC_ID, SAMPLE_PACK_ID, StoredStudyPack
from app.study_tools.localization import study_language

router = APIRouter(prefix="/api")
Cloud = Annotated[CloudRepository, Depends(cloud_for)]


class ProfileChanges(BaseModel):
    preferred_locale: Literal["en", "vi"] | None = None
    preferred_theme: Literal["light", "dark"] | None = None
    display_name: str | None = Field(default=None, min_length=1, max_length=80)


class CredentialChanges(BaseModel):
    email: str | None = Field(default=None, min_length=3, max_length=254)
    password: str | None = Field(default=None, min_length=8, max_length=128)


class MarkCard(BaseModel):
    status: Literal["review", "mastered"]


QuizAnswerValue = int | list[int] | str


class QuizAnswers(BaseModel):
    answers: list[QuizAnswerValue] | None = Field(default=None, max_length=100)
    mode: Literal["questions", "flashcards_exam"] = "questions"
    score: int | None = Field(default=None, ge=0, le=100)
    total_questions: int | None = Field(default=None, ge=1, le=100)


class PackVisibility(BaseModel):
    is_public: bool


FolderColor = Literal["yellow", "mint", "pink", "sky"]


class FolderCreate(BaseModel):
    name: str
    color: FolderColor = "yellow"
    parent_id: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 80:
            raise ValueError("Folder name must be between 1 and 80 characters.")
        return cleaned


class FolderUpdate(BaseModel):
    name: str | None = None
    color: FolderColor | None = None
    parent_id: UUID | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 80:
            raise ValueError("Folder name must be between 1 and 80 characters.")
        return cleaned


class DocumentUpdate(BaseModel):
    title: str | None = None
    folder_id: UUID | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 160:
            raise ValueError("Document title must be between 1 and 160 characters.")
        return cleaned


def check_demo_account(repo: CloudRepository, user_id: str) -> None:
    if repo.profile(user_id)["is_demo"]:
        raise HTTPException(403, "Demo accounts cannot change email or password or delete the account.")


def pack_for_learning(repo: CloudRepository, request: Request, pack_id: UUID, user_id: str) -> StoredStudyPack:
    if str(pack_id) == SAMPLE_PACK_ID:
        pack = request.app.state.samples().get_study_pack(SAMPLE_PACK_ID, increment_view=False)
    elif hasattr(repo, "is_document_shared_with_user"):
        pack = repo.pack(str(pack_id), user_id, allow_group_shared=True)
    else:
        pack = repo.pack(str(pack_id), user_id)
    if pack is None:
        raise HTTPException(404, "Study pack not found.")
    return pack


def _resolve_display_name(profile: dict, account: Account) -> str:
    stored = str(profile.get("display_name") or "").strip()
    meta = account.display_name.strip()
    email_prefix = account.email.split("@", 1)[0].strip() if "@" in account.email else ""
    if stored and stored != "Student":
        return stored[:80]
    if meta:
        return meta[:80]
    if stored:
        return stored[:80]
    return email_prefix[:80]


@router.get("/me")
def me(account: CurrentAccount, repo: Cloud) -> dict:
    profile = repo.profile(account.id)
    stored = str(profile.get("display_name") or "").strip()
    resolved = _resolve_display_name(profile, account)
    if resolved and resolved != stored and (not stored or stored == "Student") and hasattr(repo, "update_profile"):
        profile = repo.update_profile(account.id, {"display_name": resolved})
    return {**profile, "display_name": resolved, "email": account.email}


@router.patch("/me")
def update_me(body: ProfileChanges, account: CurrentAccount, repo: Cloud) -> dict:
    changes = body.model_dump(exclude_none=True)
    if "display_name" in changes:
        cleaned = changes["display_name"].strip()
        if not cleaned:
            raise HTTPException(422, "Display name cannot be blank.")
        changes["display_name"] = cleaned[:80]
    return repo.update_profile(account.id, changes) if changes else repo.profile(account.id)


@router.patch("/me/credentials")
def change_credentials(body: CredentialChanges, request: Request, account: CurrentAccount, repo: Cloud) -> dict:
    check_demo_account(repo, account.id)
    settings = request.app.state.settings
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise HTTPException(400, "Provide an email or password.")
    try:
        response = request.app.state.supabase_http.put(
            f"{settings.supabase_url.rstrip('/')}/auth/v1/user",
            headers={
                "apikey": settings.supabase_publishable_key or settings.supabase_service_role_key,
                "Authorization": f"Bearer {account.access_token}",
            },
            json=changes, timeout=10,
        )
    except httpx.RequestError as exc:
        raise HTTPException(503, "Account settings are temporarily unavailable.") from exc
    if not response.is_success:
        raise HTTPException(400, "Supabase did not accept the credential change.")
    return {"updated": True}


@router.delete("/me")
def delete_me(account: CurrentAccount, repo: Cloud) -> dict:
    check_demo_account(repo, account.id)
    # Service-role uploads have no Auth owner. Cascading the metadata deletion queues their cleanup.
    try:
        repo.client.auth.admin.delete_user(account.id)
    except AuthApiError as exc:
        raise HTTPException(503, "Account deletion could not be completed. Please retry.") from exc
    repo.clear_pdf_deletions(account.id)
    return {"deleted": True}


@router.get("/folders")
def list_folders(account: CurrentAccount, repo: Cloud) -> list[dict]:
    return repo.folders(account.id)


@router.get("/folders/{folder_id}")
def get_folder_workspace(folder_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    detail = repo.folder_workspace_detail(str(folder_id), account.id)
    if not detail:
        raise HTTPException(404, "Folder not found.")
    return detail


@router.post("/folders", status_code=201)
def create_folder(body: FolderCreate, account: CurrentAccount, repo: Cloud) -> dict:
    return repo.create_folder(
        account.id,
        name=body.name,
        color=body.color,
        parent_id=str(body.parent_id) if body.parent_id is not None else None,
    )


@router.patch("/folders/{folder_id}")
def update_folder(folder_id: UUID, body: FolderUpdate, account: CurrentAccount, repo: Cloud) -> dict:
    changes: dict = {}
    if "name" in body.model_fields_set:
        if body.name is None:
            raise HTTPException(422, "Folder name cannot be null.")
        changes["name"] = body.name
    if "color" in body.model_fields_set:
        if body.color is None:
            raise HTTPException(422, "Folder color cannot be null.")
        changes["color"] = body.color
    if "parent_id" in body.model_fields_set:
        changes["parent_id"] = str(body.parent_id) if body.parent_id is not None else None
    return repo.update_folder(str(folder_id), account.id, changes)


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    repo.delete_folder(str(folder_id), account.id)
    return {"deleted": True}


@router.get("/documents")
def list_documents(account: CurrentAccount, repo: Cloud) -> list[dict]:
    return repo.documents(account.id)


@router.patch("/documents/{document_id}")
def update_document(document_id: UUID, body: DocumentUpdate, account: CurrentAccount, repo: Cloud) -> dict:
    if str(document_id) == SAMPLE_DOC_ID:
        raise HTTPException(403, "The sample lecture cannot be modified.")
    changes: dict = {}
    if "title" in body.model_fields_set:
        if body.title is None:
            raise HTTPException(422, "Document title cannot be null.")
        changes["title"] = body.title
    if "folder_id" in body.model_fields_set:
        changes["folder_id"] = str(body.folder_id) if body.folder_id is not None else None
    return repo.update_document(str(document_id), account.id, changes)


@router.delete("/documents/{document_id}")
def delete_document(document_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    if str(document_id) == SAMPLE_DOC_ID:
        raise HTTPException(403, "The sample lecture cannot be deleted.")
    repo.delete_document(str(document_id), account.id)
    return {"deleted": True}


@router.get("/documents/{document_id}/chat")
def get_document_chat(document_id: UUID, account: CurrentAccount, repo: Cloud) -> list[dict]:
    doc_id = str(document_id)
    if doc_id != SAMPLE_DOC_ID:
        if hasattr(repo, "is_document_shared_with_user"):
            doc = repo.document(doc_id, account.id, allow_group_shared=True)
        else:
            doc = repo.document(doc_id, account.id)
        if not doc:
            raise HTTPException(404, "Document not found.")
    return repo.chat(account.id, doc_id)


class StudyCoachRequest(BaseModel):
    focus_minutes_today: int = Field(default=0, ge=0, le=1440)
    daily_goal_minutes: int = Field(default=30, ge=5, le=480)
    streak_days: int = Field(default=0, ge=0, le=3650)
    focus_days_14d: int = Field(default=0, ge=0, le=14)


@router.get("/history")
async def history(account: CurrentAccount, repo: Cloud) -> dict:
    return await repo.history(account.id)


@router.post("/history/ai-advice")
async def study_coach_advice(
    request: Request,
    account: CurrentAccount,
    repo: Cloud,
    body: StudyCoachRequest | None = None,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict:
    req = body or StudyCoachRequest()
    settings: Settings = request.app.state.settings
    check_study_coach_cooldown(request, account_id=account.id, repo=repo)
    enforce_ai_rate_limit(request, action="insights", account_id=account.id, repo=repo)

    history_data = await repo.history(account.id)
    folders: list[dict] = []
    if hasattr(repo, "folders"):
        try:
            folders = repo.folders(account.id)
        except Exception:
            folders = []

    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    language = study_language(accept_language)
    trace = start_ai_call_trace()

    advice, ai_fallback, fallback_reason = generate_study_coach_advice(
        history=history_data,
        folders=folders,
        focus_minutes_today=req.focus_minutes_today,
        daily_goal_minutes=req.daily_goal_minutes,
        streak_days=req.streak_days,
        focus_days_14d=req.focus_days_14d,
        language=language,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
    )

    if not ai_fallback and not is_byok:
        record_study_coach_cooldown(request, account_id=account.id, repo=repo)

    return {
        **advice,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "ai_fallback": ai_fallback,
        "fallback_reason": fallback_reason,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
    }


def owned_pack_payload(pack: StoredStudyPack) -> dict:
    data = asdict(pack)
    del data["edit_token"], data["user_id"]
    return data


@router.get("/documents/{document_id}/latest-pack")
def latest_pack(document_id: UUID, account: CurrentAccount, repo: Cloud) -> dict | None:
    doc_id = str(document_id)
    pack = repo.latest_pack(account.id, doc_id)
    if pack is None and hasattr(repo, "is_document_shared_with_user"):
        if repo.is_document_shared_with_user(doc_id, account.id):
            doc = repo.document(doc_id, account.id, allow_group_shared=True)
            if doc and doc.user_id:
                pack = repo.latest_pack(doc.user_id, doc_id)
    return owned_pack_payload(pack) if pack else None


@router.get("/packs/{pack_id}")
def get_owned_pack(pack_id: UUID, account: CurrentAccount, repo: Cloud) -> dict:
    pack = repo.pack(str(pack_id), account.id)
    if not pack or pack.user_id != account.id:
        raise HTTPException(404, "Study pack not found.")
    return owned_pack_payload(pack)


@router.get("/packs/{pack_id}/progress")
def get_pack_progress(pack_id: UUID, request: Request, account: CurrentAccount, repo: Cloud) -> list[dict]:
    pack_for_learning(repo, request, pack_id, account.id)
    return repo.pack_progress(account.id, str(pack_id))


@router.put("/packs/{pack_id}/flashcards/{idx}/progress")
def put_pack_progress(
    pack_id: UUID, idx: int, body: MarkCard, request: Request, account: CurrentAccount, repo: Cloud,
) -> dict:
    pack = pack_for_learning(repo, request, pack_id, account.id)
    if not 0 <= idx < len(pack.flashcards):
        raise HTTPException(404, "Flashcard not found.")
    return repo.mark_card(account.id, pack.id, idx, body.status)


@router.post("/packs/{pack_id}/quiz-attempts", status_code=201)
def post_quiz_attempt(
    pack_id: UUID, body: QuizAnswers, request: Request, account: CurrentAccount, repo: Cloud,
) -> dict:
    pack = pack_for_learning(repo, request, pack_id, account.id)
    if body.mode == "flashcards_exam":
        if body.score is None or body.total_questions is None or body.score > body.total_questions:
            raise HTTPException(422, "Provide valid score and total_questions for flashcard exam.")
        max_allowed = max(len(pack.flashcards), 20)
        if body.total_questions > max_allowed:
            raise HTTPException(422, "total_questions exceeds the flashcards in this pack.")
        if hasattr(repo, "save_exam_attempt"):
            return repo.save_exam_attempt(
                account.id,
                pack.id,
                score=body.score,
                total_questions=body.total_questions,
                answers_payload=[
                    {
                        "mode": "flashcards_exam",
                        "score": body.score,
                        "total": body.total_questions,
                    }
                ],
            )
        return {
            "pack_id": pack.id,
            "score": body.score,
            "total_questions": body.total_questions,
        }

    if body.answers is None or len(body.answers) != len(pack.quizzes):
        raise HTTPException(422, "Provide one valid answer for every quiz question.")

    for answer, quiz in zip(body.answers, pack.quizzes, strict=True):
        q_type = str(quiz.get("type") or "single")
        if q_type == "multiple":
            opts_len = len(quiz.get("options") or [])
            if not isinstance(answer, list) or any(
                isinstance(idx, bool) or not isinstance(idx, int) or idx < 0 or idx >= opts_len
                for idx in answer
            ):
                raise HTTPException(422, "Provide valid option indices for multi-select questions.")
        elif q_type == "short":
            if not isinstance(answer, str):
                raise HTTPException(422, "Provide a text answer for short-answer questions.")
        else:
            opts_len = len(quiz.get("options") or [])
            if isinstance(answer, bool) or not isinstance(answer, int) or answer < 0 or answer >= opts_len:
                raise HTTPException(422, "Provide one valid answer for every quiz question.")

    return repo.save_attempt(account.id, pack, body.answers)


@router.put("/packs/{pack_id}/visibility")
def set_pack_visibility(pack_id: UUID, body: PackVisibility, account: CurrentAccount, repo: Cloud) -> dict:
    if str(pack_id) == SAMPLE_PACK_ID:
        raise HTTPException(403, "The sample study pack is read-only.")
    if not repo.publish_pack(str(pack_id), account.id, body.is_public):
        raise HTTPException(404, "Study pack not found.")
    return {"id": pack_id, "is_public": body.is_public}
