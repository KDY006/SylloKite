from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
from threading import Lock
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from itsdangerous import BadData, URLSafeTimedSerializer

from app.core.config import Settings


@dataclass(frozen=True)
class Account:
    id: str
    email: str
    access_token: str
    display_name: str = ""


bearer = HTTPBearer(auto_error=False)
PDF_TICKET_TTL = 600
_jwks_lock = Lock()


@lru_cache(maxsize=8)
def jwks_client(issuer: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{issuer}/.well-known/jwks.json", lifespan=3600, timeout=5)


def signed_in_required() -> HTTPException:
    return HTTPException(401, "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})


def optional_account(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> Account | None:
    if credentials is None:
        if "authorization" in request.headers:
            raise signed_in_required()
        return None
    settings: Settings = request.app.state.settings
    if not settings.supabase_url:
        raise HTTPException(503, "Supabase Auth is not configured.")
    issuer = f"{settings.supabase_url.rstrip('/')}/auth/v1"
    token = credentials.credentials
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") != "ES256" or not isinstance(header.get("kid"), str):
            raise jwt.InvalidTokenError("Invalid signing header")
        # Share the first JWKS fetch and subsequent refreshes across concurrent requests.
        with _jwks_lock:
            key = jwks_client(issuer).get_signing_key(header["kid"])
        claims = jwt.decode(
            token, key.key, algorithms=["ES256"], issuer=issuer, audience="authenticated",
            options={"require": ["exp", "sub", "iat", "iss", "aud"]},
        )
        if claims.get("role") != "authenticated" or claims.get("is_anonymous"):
            raise jwt.InvalidTokenError("Personal account required")
        meta = claims.get("user_metadata")
        meta_name = str(meta.get("display_name") or "").strip()[:80] if isinstance(meta, dict) else ""
        return Account(str(UUID(claims["sub"])), str(claims.get("email") or ""), token, meta_name)
    except jwt.PyJWKClientConnectionError as exc:
        raise HTTPException(503, "Cannot reach the Supabase signing keys.") from exc
    except (jwt.PyJWTError, ValueError, TypeError) as exc:
        raise signed_in_required() from exc


OptionalAccount = Annotated[Account | None, Depends(optional_account)]


def require_account(account: OptionalAccount) -> Account:
    if account is None:
        raise signed_in_required()
    return account


CurrentAccount = Annotated[Account, Depends(require_account)]


def pdf_ticket_signer(settings: Settings) -> URLSafeTimedSerializer:
    if len(settings.pdf_ticket_secret) < 32:
        raise HTTPException(503, "PDF signing is not configured.")
    return URLSafeTimedSerializer(
        settings.pdf_ticket_secret, salt="syllokite-pdf-v1", signer_kwargs={"digest_method": sha256},
    )


def verify_pdf_ticket(settings: Settings, ticket: str, document_id: str) -> str:
    try:
        claims = pdf_ticket_signer(settings).loads(ticket, max_age=PDF_TICKET_TTL)
        if claims["document_id"] == document_id:
            return str(UUID(claims["user_id"]))
    except (BadData, KeyError, ValueError, TypeError):
        pass
    raise HTTPException(403, "PDF ticket is invalid or expired.")
