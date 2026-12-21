from __future__ import annotations

from fastapi import Request


def get_trusted_client_ip(request: Request, trusted_proxy_count: int = 1) -> str:
    """
    Extract client IP safely from X-Forwarded-For reading from right to left.
    Never blindly trust the leftmost client-supplied element.
    """
    xff = request.headers.get("x-forwarded-for", "").strip()
    if xff:
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            idx = max(0, len(parts) - max(1, trusted_proxy_count))
            return parts[idx]
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def has_byok_key(request: Request) -> bool:
    """Return True if request carries a non-empty user-provided Gemini API key header."""
    return bool(request.headers.get("x-gemini-api-key", "").strip())
