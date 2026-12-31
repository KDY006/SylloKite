from __future__ import annotations

from collections.abc import Callable
from uuid import UUID

from fastapi import HTTPException, Request

from app.core.auth import Account
from app.core.config import Settings
from app.core.rate_limit import record_ai_quota_usage
from app.storage.cloud import ApiProblem, CloudRepository, cloud_for
from app.storage.repository import StoredDocument


def repo_for(request: Request) -> CloudRepository:
    """Resolve the active CloudRepository, honoring FastAPI dependency_overrides in tests."""
    override = request.app.dependency_overrides.get(cloud_for)
    if override is not None:
        return override()
    return cloud_for(request)


def optional_repo_for(request: Request) -> CloudRepository | None:
    """Return CloudRepository when Supabase is configured, or None in sample-only mode."""
    override = request.app.dependency_overrides.get(cloud_for)
    if override is not None:
        return override()
    settings: Settings = request.app.state.settings
    if not (settings.supabase_url and settings.supabase_service_role_key):
        return None
    try:
        return cloud_for(request)
    except Exception:
        return None


def require_readable_document(
    request: Request,
    document_id: UUID | str,
    account: Account,
    *,
    with_chunks: bool = False,
) -> StoredDocument:
    """Load an owned, sample, or group-shared document or raise 404 document_not_found."""
    from app import main as app_main

    doc = app_main.document_for(
        request,
        str(document_id),
        account.id,
        with_chunks=with_chunks,
        allow_group_shared=True,
    )
    if not doc:
        raise ApiProblem(404, "Document not found.", "document_not_found")
    return doc


def resolve_gemini_api_key(
    request: Request,
    x_gemini_api_key: str | None = None,
) -> tuple[str, bool]:
    """Return (effective_api_key, is_byok) from BYOK header or server configuration."""
    byok = (x_gemini_api_key or "").strip()
    if byok:
        return byok, True
    settings: Settings = request.app.state.settings
    return (settings.gemini_api_key or "").strip(), False


def quota_recorder_for(
    request: Request,
    repo: CloudRepository | None,
    *,
    is_byok: bool,
) -> Callable[[], None] | None:
    """Return an on_api_call callback that records RPD/RPM usage only for shared server-key calls."""
    if is_byok:
        return None
    return lambda: record_ai_quota_usage(request, repo=repo)


def resolve_author_name(repo: CloudRepository, account: Account) -> str:
    """Resolve display name for note attribution (profile -> auth metadata -> email prefix -> Student)."""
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
