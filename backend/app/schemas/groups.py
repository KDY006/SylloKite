from __future__ import annotations

import re
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

GroupRole = Literal["owner", "member"]
SlideNoteColor = Literal["yellow", "mint", "blue", "pink", "sky"]
SlideNoteSource = Literal["personal", "group"]


class StudyGroupCreate(BaseModel):
    name: str
    subject: str | None = None
    max_members: int = Field(default=8, ge=2, le=8)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 80:
            raise ValueError("Group name must be between 1 and 80 characters.")
        return cleaned

    @field_validator("subject")
    @classmethod
    def validate_subject(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 80:
            raise ValueError("Subject must be at most 80 characters.")
        return cleaned


class StudyGroupJoin(BaseModel):
    invite_code: str

    @field_validator("invite_code")
    @classmethod
    def validate_invite_code(cls, value: str) -> str:
        cleaned = value.strip()
        if not re.fullmatch(r"\d{4}", cleaned):
            raise ValueError("Invite code must be a 4-digit numeric code.")
        return cleaned


class StudyGroupSummary(BaseModel):
    id: str
    name: str
    subject: str | None = None
    invite_code: str
    max_members: int
    owner_id: str
    role: GroupRole
    member_count: int
    document_count: int
    created_at: str


class StudyGroupMemberItem(BaseModel):
    user_id: str
    display_name: str
    role: GroupRole
    joined_at: str


class StudyGroupDocumentItem(BaseModel):
    document_id: str
    title: str
    page_count: int
    owner_id: str
    shared_by: str
    shared_by_name: str
    shared_at: str
    study_pack_count: int
    share_owner_notes: bool = False


class StudyGroupFolderItem(BaseModel):
    folder_id: str
    name: str
    color: str
    owner_id: str
    shared_by: str
    shared_by_name: str
    shared_at: str
    document_count: int
    share_owner_notes: bool = False


class StudyGroupDetail(BaseModel):
    id: str
    name: str
    subject: str | None = None
    invite_code: str
    max_members: int
    owner_id: str
    role: GroupRole
    created_at: str
    members: list[StudyGroupMemberItem]
    documents: list[StudyGroupDocumentItem]
    folders: list[StudyGroupFolderItem] = Field(default_factory=list)


class RegenerateCodeResponse(BaseModel):
    invite_code: str


class DeleteGroupResponse(BaseModel):
    deleted: bool


class LeaveGroupResponse(BaseModel):
    removed: bool
    user_id: str


class ShareDocumentRequest(BaseModel):
    document_id: UUID
    share_owner_notes: bool = False


class SharedDocumentResponse(BaseModel):
    group_id: str
    document_id: str
    shared_by: str
    shared_at: str
    share_owner_notes: bool = False


class ShareDocumentUpdateRequest(BaseModel):
    share_owner_notes: bool


class ShareDocumentUpdateResponse(BaseModel):
    group_id: str
    document_id: str
    share_owner_notes: bool


class RemoveSharedDocumentResponse(BaseModel):
    removed: bool


class ShareFolderRequest(BaseModel):
    folder_id: UUID
    share_owner_notes: bool = False


class SharedFolderResponse(BaseModel):
    group_id: str
    folder_id: str
    shared_by: str
    shared_at: str
    share_owner_notes: bool = False


class ShareFolderUpdateRequest(BaseModel):
    share_owner_notes: bool


class ShareFolderUpdateResponse(BaseModel):
    group_id: str
    folder_id: str
    share_owner_notes: bool


class RemoveSharedFolderResponse(BaseModel):
    removed: bool


class NoteRect(BaseModel):
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    width: float = Field(gt=0.0, le=1.0)
    height: float = Field(gt=0.0, le=1.0)


class SlideNoteCreate(BaseModel):
    page_number: int = Field(ge=1)
    content: str
    color: SlideNoteColor = "yellow"
    selected_text: str | None = None
    rects_json: list[NoteRect] | None = Field(default=None, max_length=32)

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 500:
            raise ValueError("Note content must be between 1 and 500 characters.")
        return cleaned

    @field_validator("selected_text")
    @classmethod
    def validate_selected_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if len(cleaned) > 500:
            raise ValueError("Selected text must be at most 500 characters.")
        return cleaned


class DocumentNoteCreate(SlideNoteCreate):
    group_id: UUID | None = None


class SlideNoteItem(BaseModel):
    id: str
    group_id: str | None = None
    document_id: str
    page_number: int
    author_id: str
    author_name: str
    content: str
    color: SlideNoteColor
    selected_text: str | None = None
    rects_json: list[NoteRect] | None = None
    source: SlideNoteSource = "group"
    created_at: str


class DeleteSlideNoteResponse(BaseModel):
    deleted: bool


class AiQuotaResponse(BaseModel):
    model: str
    fallback_model: str
    rpd_used: int
    rpd_limit: int
    rpm_used: int
    rpm_limit: int
    is_byok: bool
