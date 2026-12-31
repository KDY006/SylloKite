from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Header, Request
from pydantic import BaseModel, Field, field_validator

from app.core.auth import CurrentAccount
from app.core.config import Settings
from app.core.rate_limit import enforce_ai_rate_limit, record_ai_quota_usage
from app.services.study_ai import (
    MAX_FOLDER_CHAT_DOCS,
    MAX_FOLDER_CHAT_HISTORY,
    generate_folder_chat_reply,
)
from app.storage.cloud import ApiProblem, CloudRepository, cloud_for
from app.study_tools.localization import study_language

router = APIRouter(prefix="/api")


class FolderChatHistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)

    @field_validator("content")
    @classmethod
    def strip_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("History message content cannot be blank.")
        return cleaned


class FolderChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    document_ids: list[UUID] | None = None
    history: list[FolderChatHistoryItem] | None = None

    @field_validator("message")
    @classmethod
    def strip_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Message cannot be blank.")
        return cleaned


class FolderChatCitation(BaseModel):
    index: int
    document_id: str
    document_title: str
    page: int
    quote: str


class FolderChatResponse(BaseModel):
    answer: str
    citations: list[FolderChatCitation]
    used_document_ids: list[str]
    ai_fallback: bool
    fallback_reason: str | None = None


def _repo_for(request: Request) -> CloudRepository:
    override = request.app.dependency_overrides.get(cloud_for)
    if override is not None:
        return override()
    from app import main as app_main

    return app_main.cloud_for(request)


@router.post("/folders/{folder_id}/chat", response_model=FolderChatResponse)
def chat_with_folder(
    folder_id: UUID,
    body: FolderChatRequest,
    request: Request,
    account: CurrentAccount,
    accept_language: str = Header(default="en"),
    x_gemini_api_key: str | None = Header(default=None),
) -> dict:
    settings: Settings = request.app.state.settings
    repo = _repo_for(request)

    folder = repo.folder(str(folder_id), account.id)
    if not folder:
        raise ApiProblem(404, "Folder not found.", "folder_not_found")

    requested_ids: list[str] | None = None
    if body.document_ids is not None:
        requested_ids = list(dict.fromkeys(str(doc_id) for doc_id in body.document_ids))
        if len(requested_ids) > MAX_FOLDER_CHAT_DOCS:
            raise ApiProblem(
                400,
                f"You can select at most {MAX_FOLDER_CHAT_DOCS} documents per folder chat request.",
                "too_many_documents",
            )

    docs = repo.folder_documents(str(folder_id), account.id, requested_ids)
    if requested_ids is None:
        docs = docs[:MAX_FOLDER_CHAT_DOCS]

    if len(docs) < 1:
        raise ApiProblem(
            400,
            "This folder has no valid PDF documents to answer from.",
            "empty_folder_chat",
        )

    enforce_ai_rate_limit(
        request,
        action="chat",
        account_id=account.id,
        repo=repo,
    )

    chunks_by_doc = repo.load_chunks_for_documents([doc.id for doc in docs])
    for doc in docs:
        doc.chunks = chunks_by_doc.get(doc.id, [])

    byok_key = (x_gemini_api_key or "").strip()
    api_key = byok_key or (settings.gemini_api_key or "").strip()
    language = study_language(accept_language)
    on_api_call = (
        None if byok_key else (lambda: record_ai_quota_usage(request, repo=repo))
    )

    trimmed_history = [
        {"role": turn.role, "content": turn.content}
        for turn in (body.history or [])[-MAX_FOLDER_CHAT_HISTORY:]
    ]

    answer, citations, ai_fallback, fallback_reason = generate_folder_chat_reply(
        folder_name=str(folder.get("name") or "Subject"),
        docs=docs,
        question=body.message,
        history=trimmed_history,
        language=language,
        api_key=api_key,
        model=settings.gemini_model_fast,
        fallback_model=settings.gemini_model_fallback,
        on_api_call=on_api_call,
    )

    return {
        "answer": answer,
        "citations": citations,
        "used_document_ids": [doc.id for doc in docs],
        "ai_fallback": ai_fallback,
        "fallback_reason": fallback_reason,
    }
