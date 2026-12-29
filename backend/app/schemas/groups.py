from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

GroupRole = Literal["owner", "member"]
SlideNoteColor = Literal["yellow", "mint", "sky"]


class StudyGroupCreate(BaseModel):
    name: str
    subject: str | None = None
    max_members: int = Field(default=6, ge=2, le=6)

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
        cleaned = value.strip().upper()
        if not 1 <= len(cleaned) <= 20:
            raise ValueError("Invite code must be non-empty.")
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
    shared_by: str
    shared_by_name: str
    shared_at: str
    study_pack_count: int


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


class RegenerateCodeResponse(BaseModel):
    invite_code: str


class DeleteGroupResponse(BaseModel):
    deleted: bool


class LeaveGroupResponse(BaseModel):
    removed: bool
    user_id: str


class ShareDocumentRequest(BaseModel):
    document_id: UUID


class SharedDocumentResponse(BaseModel):
    group_id: str
    document_id: str
    shared_by: str
    shared_at: str


class RemoveSharedDocumentResponse(BaseModel):
    removed: bool


class SlideNoteCreate(BaseModel):
    page_number: int = Field(ge=1)
    content: str
    color: SlideNoteColor = "yellow"

    @field_validator("content")
    @classmethod
    def validate_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not 1 <= len(cleaned) <= 500:
            raise ValueError("Note content must be between 1 and 500 characters.")
        return cleaned


class SlideNoteItem(BaseModel):
    id: str
    group_id: str
    document_id: str
    page_number: int
    author_id: str
    author_name: str
    content: str
    color: SlideNoteColor
    created_at: str


class DeleteSlideNoteResponse(BaseModel):
    deleted: bool
