from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.auth import CurrentAccount
from app.core.config import Settings
from app.core.deps import quota_recorder_for, repo_for, resolve_gemini_api_key
from app.core.rate_limit import RateLimitAction, enforce_ai_rate_limit
from app.services.insights import start_ai_call_trace
from app.services.study_ai import (
    MAX_FOLDER_STUDY_DOCS,
    MIN_FOLDER_STUDY_DOCS,
    generate_folder_mindmap,
    generate_folder_study_pack,
    generate_folder_summary,
)
from app.storage.cloud import ApiProblem
from app.storage.repository import StoredDocument
from app.study_tools.localization import study_language

router = APIRouter(prefix="/api")


class FolderStudyRequest(BaseModel):
    document_ids: list[UUID] | None = None
    force: bool = False


class FolderStudyPackRequest(FolderStudyRequest):
    target: Literal["flashcards", "questions", "both"] = "both"
    flashcard_count: int = Field(default=10, ge=5, le=20)
    question_count: int = Field(default=10, ge=5, le=15)
    question_types: list[Literal["single", "multiple", "short"]] | None = None


class FolderExamAttemptRequest(BaseModel):
    document_ids: list[UUID] | None = None
    mode: Literal["questions", "flashcards_exam"] = "questions"
    score: int = Field(ge=0, le=100)
    total_questions: int = Field(ge=1, le=100)


class FolderStudySource(BaseModel):
    index: int
    document_id: str
    document_title: str


class FolderSummaryResponse(BaseModel):
    summary_md: str
    used_document_ids: list[str]
    sources: list[FolderStudySource]
    ai_fallback: bool
    fallback_reason: str | None = None
    model_used: str | None = None
    usage: dict[str, int] | None = None


class FolderMindmapResponse(BaseModel):
    root: dict[str, Any]
    used_document_ids: list[str]
    ai_fallback: bool
    fallback_reason: str | None = None
    model_used: str | None = None
    usage: dict[str, int] | None = None


class FolderStudyCitation(BaseModel):
    document_id: str
    document_title: str
    page: int
    quote: str


class FolderStudyFlashcard(BaseModel):
    q: str
    a: str
    citation: FolderStudyCitation


class FolderStudyQuizQuestion(BaseModel):
    type: Literal["single", "multiple", "short"] = "single"
    question: str
    options: list[str] | None = None
    answer_idx: int | None = None
    answer_indices: list[int] | None = None
    sample_answer: str | None = None
    accepted_answers: list[str] | None = None
    explanation: str
    citation: FolderStudyCitation


class FolderStudyPackResponse(BaseModel):
    title: str
    summary: str
    flashcards: list[FolderStudyFlashcard]
    quizzes: list[FolderStudyQuizQuestion]
    used_document_ids: list[str]
    ai_fallback: bool
    fallback_reason: str | None = None
    model_used: str | None = None
    usage: dict[str, int] | None = None


class FolderInsightsResponse(BaseModel):
    summary: dict[str, Any] | None = None
    mindmap: dict[str, Any] | None = None
    study_pack: dict[str, Any] | None = None
    updated_at: str | None = None
    migrated: bool = True


def _resolve_readable_folder(repo: Any, folder_id: str, user_id: str) -> tuple[dict[str, Any], bool]:
    if hasattr(repo, "readable_folder"):
        folder, is_owner = repo.readable_folder(folder_id, user_id)
    else:
        folder = repo.folder(folder_id, user_id)
        is_owner = folder is not None
    if not folder:
        raise ApiProblem(404, "Folder not found.", "folder_not_found")
    return folder, is_owner


def _resolve_folder_study_docs(
    folder_id: UUID,
    body: FolderStudyRequest,
    request: Request,
    account: CurrentAccount,
    *,
    action: RateLimitAction,
) -> tuple[Any, dict[str, Any], bool, list[StoredDocument]]:
    repo = repo_for(request)
    folder, is_owner = _resolve_readable_folder(repo, str(folder_id), account.id)

    requested_ids: list[str] | None = None
    if body.document_ids is not None:
        requested_ids = list(dict.fromkeys(str(doc_id) for doc_id in body.document_ids))
        if len(requested_ids) > MAX_FOLDER_STUDY_DOCS:
            raise ApiProblem(
                400,
                f"You can select at most {MAX_FOLDER_STUDY_DOCS} documents for multi-document synthesis.",
                "too_many_documents",
            )
        if len(requested_ids) < MIN_FOLDER_STUDY_DOCS:
            raise ApiProblem(
                400,
                f"Select at least {MIN_FOLDER_STUDY_DOCS} valid documents for multi-document synthesis.",
                "min_two_documents",
            )

    docs = repo.folder_documents(str(folder_id), account.id, requested_ids, allow_shared=True)
    if requested_ids is None:
        docs = docs[:MAX_FOLDER_STUDY_DOCS]

    if len(docs) < MIN_FOLDER_STUDY_DOCS:
        raise ApiProblem(
            400,
            f"Select at least {MIN_FOLDER_STUDY_DOCS} valid PDF documents in this folder for multi-document synthesis.",
            "min_two_documents",
        )

    enforce_ai_rate_limit(
        request,
        action=action,
        account_id=account.id,
        repo=repo,
    )

    chunks_by_doc = repo.load_chunks_for_documents([doc.id for doc in docs])
    for doc in docs:
        doc.chunks = chunks_by_doc.get(doc.id, [])

    return repo, folder, is_owner, docs


@router.get("/folders/{folder_id}/insights", response_model=FolderInsightsResponse)
def get_folder_insights(
    folder_id: UUID,
    request: Request,
    account: CurrentAccount,
) -> dict[str, Any]:
    repo = repo_for(request)
    _resolve_readable_folder(repo, str(folder_id), account.id)
    if not hasattr(repo, "get_folder_insights"):
        return {
            "summary": None,
            "mindmap": None,
            "study_pack": None,
            "updated_at": None,
            "migrated": False,
        }
    row, migrated = repo.get_folder_insights(str(folder_id))
    if not row:
        return {
            "summary": None,
            "mindmap": None,
            "study_pack": None,
            "updated_at": None,
            "migrated": migrated,
        }
    return {
        "summary": row.get("summary_json"),
        "mindmap": row.get("mindmap_json"),
        "study_pack": row.get("study_pack_json"),
        "updated_at": row.get("updated_at"),
        "migrated": migrated,
    }


@router.post("/folders/{folder_id}/summary", response_model=FolderSummaryResponse)
def synthesize_folder_summary(
    folder_id: UUID,
    body: FolderStudyRequest,
    request: Request,
    account: CurrentAccount,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    repo, folder, is_owner, docs = _resolve_folder_study_docs(
        folder_id,
        body,
        request,
        account,
        action="insights",
    )
    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    language = study_language(accept_language)

    trace = start_ai_call_trace()
    summary_md, sources, ai_fallback, fallback_reason = generate_folder_summary(
        folder_name=str(folder.get("name") or "Workspace"),
        docs=docs,
        language=language,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
    )
    payload = {
        "summary_md": summary_md,
        "used_document_ids": [doc.id for doc in docs],
        "sources": sources,
        "ai_fallback": ai_fallback,
        "fallback_reason": fallback_reason,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
    }
    if is_owner and hasattr(repo, "upsert_folder_insights"):
        repo.upsert_folder_insights(str(folder_id), account.id, summary_json=payload)
    return payload


@router.post("/folders/{folder_id}/mindmap", response_model=FolderMindmapResponse)
def synthesize_folder_mindmap(
    folder_id: UUID,
    body: FolderStudyRequest,
    request: Request,
    account: CurrentAccount,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    repo, folder, is_owner, docs = _resolve_folder_study_docs(
        folder_id,
        body,
        request,
        account,
        action="insights",
    )
    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    language = study_language(accept_language)

    trace = start_ai_call_trace()
    root, ai_fallback, fallback_reason = generate_folder_mindmap(
        folder_name=str(folder.get("name") or "Workspace"),
        docs=docs,
        language=language,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
    )
    payload = {
        "root": root,
        "used_document_ids": [doc.id for doc in docs],
        "ai_fallback": ai_fallback,
        "fallback_reason": fallback_reason,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
    }
    if is_owner and hasattr(repo, "upsert_folder_insights"):
        repo.upsert_folder_insights(str(folder_id), account.id, mindmap_json=payload)
    return payload


@router.post("/folders/{folder_id}/study-pack", response_model=FolderStudyPackResponse)
def synthesize_folder_study_pack(
    folder_id: UUID,
    body: FolderStudyPackRequest,
    request: Request,
    account: CurrentAccount,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict[str, Any]:
    settings: Settings = request.app.state.settings
    repo, folder, is_owner, docs = _resolve_folder_study_docs(
        folder_id,
        body,
        request,
        account,
        action="study_pack",
    )
    api_key, is_byok = resolve_gemini_api_key(request, x_gemini_api_key)
    language = study_language(accept_language)

    trace = start_ai_call_trace()
    title, summary, flashcards, quizzes, ai_fallback, fallback_reason = generate_folder_study_pack(
        folder_name=str(folder.get("name") or "Workspace"),
        docs=docs,
        language=language,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=quota_recorder_for(request, repo, is_byok=is_byok),
        target=body.target,
        flashcard_count=body.flashcard_count,
        question_count=body.question_count,
        question_types=body.question_types,
    )
    payload = {
        "title": title,
        "summary": summary,
        "flashcards": flashcards,
        "quizzes": quizzes,
        "used_document_ids": [doc.id for doc in docs],
        "ai_fallback": ai_fallback,
        "fallback_reason": fallback_reason,
        "model_used": None if ai_fallback else trace.get("model_used"),
        "usage": trace.get("usage"),
    }
    if is_owner and hasattr(repo, "upsert_folder_insights"):
        merged_pack = payload
        if body.target != "both" and hasattr(repo, "get_folder_insights"):
            existing_row, _ = repo.get_folder_insights(str(folder_id))
            existing_pack = (
                existing_row.get("study_pack_json")
                if isinstance(existing_row, dict)
                else None
            )
            if isinstance(existing_pack, dict):
                merged_pack = {
                    **payload,
                    "flashcards": (
                        flashcards
                        if body.target == "flashcards"
                        else existing_pack.get("flashcards") or flashcards
                    ),
                    "quizzes": (
                        quizzes
                        if body.target == "questions"
                        else existing_pack.get("quizzes") or quizzes
                    ),
                    "summary": summary or existing_pack.get("summary") or "",
                }
        repo.upsert_folder_insights(str(folder_id), account.id, study_pack_json=merged_pack)
    return payload


@router.post("/folders/{folder_id}/exam-attempts", status_code=201)
def record_folder_exam_attempt(
    folder_id: UUID,
    body: FolderExamAttemptRequest,
    request: Request,
    account: CurrentAccount,
    accept_language: str = Header(default="en"),
) -> dict[str, Any]:
    if body.score > body.total_questions:
        raise HTTPException(422, "Score cannot exceed total_questions.")
    repo = repo_for(request)
    folder, _is_owner = _resolve_readable_folder(repo, str(folder_id), account.id)

    requested_ids = (
        list(dict.fromkeys(str(doc_id) for doc_id in body.document_ids))
        if body.document_ids is not None
        else None
    )
    docs = repo.folder_documents(str(folder_id), account.id, requested_ids, allow_shared=True)
    if not docs:
        raise ApiProblem(400, "No valid PDF documents found in this folder.", "empty_folder_chat")

    language = study_language(accept_language)
    return repo.record_folder_exam_attempt(
        account.id,
        anchor_document_id=docs[0].id,
        folder_name=str(folder.get("name") or "Workspace"),
        mode=body.mode,
        score=body.score,
        total_questions=body.total_questions,
        document_ids=[doc.id for doc in docs[:MAX_FOLDER_STUDY_DOCS]],
        locale=language.locale,
    )
