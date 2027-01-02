from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import Request

from app.core.config import Settings

RateLimitAction = Literal["chat", "study_pack", "insights"]
JOIN_GROUP_MAX_ATTEMPTS = 8
JOIN_GROUP_WINDOW_SECONDS = 60
COACH_COOLDOWN_SECONDS = 48 * 3600


def _pacific_tz():
    try:
        return ZoneInfo("America/Los_Angeles")
    except Exception:
        return timezone(timedelta(hours=-8))


def get_ai_quota_bucket_specs(now_ts: float | None = None) -> tuple[tuple[str, float, str], tuple[str, float, str]]:
    """
    Return ((rpd_key, rpd_exp_ts, rpd_exp_iso), (rpm_key, rpm_exp_ts, rpm_exp_iso)).
    - RPD resets at midnight Pacific Time (`ai:rpd:YYYY-MM-DD`).
    - RPM rolls per UTC minute (`ai:rpm:YYYYMMDDHHMM`).
    """
    now = time.time() if now_ts is None else now_ts
    now_utc = datetime.fromtimestamp(now, tz=timezone.utc)
    now_pt = now_utc.astimezone(_pacific_tz())

    rpd_key = f"ai:rpd:{now_pt.strftime('%Y-%m-%d')}"
    next_pt_midnight = (now_pt + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    rpd_exp_utc = next_pt_midnight.astimezone(timezone.utc)
    rpd_exp_ts = rpd_exp_utc.timestamp()
    rpd_exp_iso = rpd_exp_utc.isoformat()

    rpm_key = f"ai:rpm:{now_utc.strftime('%Y%m%d%H%M')}"
    rpm_exp_ts = float((int(now // 60) + 1) * 60)
    rpm_exp_iso = datetime.fromtimestamp(rpm_exp_ts, tz=timezone.utc).isoformat()

    return (rpd_key, rpd_exp_ts, rpd_exp_iso), (rpm_key, rpm_exp_ts, rpm_exp_iso)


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


def _limit_for_action(settings: Settings, action: RateLimitAction) -> int:
    if action == "chat":
        return max(1, int(settings.rate_limit_chat_per_hour))
    if action == "study_pack":
        return max(1, int(settings.rate_limit_pack_per_hour))
    return max(1, int(settings.rate_limit_insights_per_hour))


def _increment_memory_bucket(request: Request, bucket_key: str, expires_at_ts: float) -> int:
    state = request.app.state
    lock: Lock | None = getattr(state, "rate_limit_lock", None)
    if lock is None:
        lock = Lock()
        state.rate_limit_lock = lock
    buckets: dict[str, tuple[int, float]] | None = getattr(state, "rate_limit_buckets", None)
    if buckets is None:
        buckets = {}
        state.rate_limit_buckets = buckets

    now = time.time()
    with lock:
        # Opportunistically prune expired entries if map grows
        if len(buckets) > 256:
            expired = [k for k, (_, exp) in buckets.items() if exp <= now]
            for k in expired:
                buckets.pop(k, None)
        current_count, current_exp = buckets.get(bucket_key, (0, 0.0))
        if current_exp <= now:
            new_count = 1
        else:
            new_count = current_count + 1
        buckets[bucket_key] = (new_count, expires_at_ts)
        return new_count


def _get_memory_bucket(request: Request, bucket_key: str) -> int:
    state = request.app.state
    lock: Lock | None = getattr(state, "rate_limit_lock", None)
    buckets: dict[str, tuple[int, float]] | None = getattr(state, "rate_limit_buckets", None)
    if lock is None or buckets is None:
        return 0
    now = time.time()
    with lock:
        current_count, current_exp = buckets.get(bucket_key, (0, 0.0))
        if current_exp <= now:
            return 0
        return int(current_count)


def record_ai_quota_usage(request: Request, *, repo: Any = None) -> tuple[int, int]:
    """
    Record a single real server-key Gemini API call into global RPD (Pacific day)
    and RPM (minute) buckets, persisting via `usage_counters` when available and
    falling back to in-memory app state otherwise.
    """
    (rpd_key, rpd_exp_ts, rpd_exp_iso), (rpm_key, rpm_exp_ts, rpm_exp_iso) = get_ai_quota_bucket_specs()

    rpd_count: int | None = None
    rpm_count: int | None = None
    if repo is not None and hasattr(repo, "increment_usage_counter"):
        rpd_count = repo.increment_usage_counter(rpd_key, rpd_exp_iso)
        rpm_count = repo.increment_usage_counter(rpm_key, rpm_exp_iso)

    if rpd_count is None:
        rpd_count = _increment_memory_bucket(request, rpd_key, rpd_exp_ts)
    if rpm_count is None:
        rpm_count = _increment_memory_bucket(request, rpm_key, rpm_exp_ts)

    return rpd_count, rpm_count


def get_ai_quota_usage(request: Request, *, repo: Any = None) -> tuple[int, int]:
    """Read current shared server-key RPD and RPM counts."""
    (rpd_key, _, _), (rpm_key, _, _) = get_ai_quota_bucket_specs()

    rpd_used: int | None = None
    rpm_used: int | None = None
    if repo is not None and hasattr(repo, "get_usage_counter"):
        rpd_used = repo.get_usage_counter(rpd_key)
        rpm_used = repo.get_usage_counter(rpm_key)

    if rpd_used is None:
        rpd_used = _get_memory_bucket(request, rpd_key)
    if rpm_used is None:
        rpm_used = _get_memory_bucket(request, rpm_key)

    return max(0, int(rpd_used)), max(0, int(rpm_used))


def enforce_group_join_rate_limit(
    request: Request,
    *,
    account_id: str | None = None,
    repo: Any = None,
    limit: int = JOIN_GROUP_MAX_ATTEMPTS,
    window_seconds: int = JOIN_GROUP_WINDOW_SECONDS,
) -> None:
    """
    Protect 4-digit study group invite codes against brute-force guessing:
    max 8 join attempts per 60 seconds per user/IP.
    """
    settings: Settings = request.app.state.settings
    window = max(1, int(window_seconds))
    now = time.time()
    window_id = int(now // window)
    expires_at_ts = float((window_id + 1) * window)
    retry_after = max(1, int(expires_at_ts - now))
    expires_at_iso = datetime.fromtimestamp(expires_at_ts, tz=timezone.utc).isoformat()

    identity = (
        f"u:{account_id}"
        if account_id
        else f"ip:{get_trusted_client_ip(request, settings.trusted_proxy_count)}"
    )
    bucket_key = f"group:join:{identity}:{window_id}"

    count: int | None = None
    if repo is not None and hasattr(repo, "increment_usage_counter"):
        count = repo.increment_usage_counter(bucket_key, expires_at_iso)

    if count is None:
        count = _increment_memory_bucket(request, bucket_key, expires_at_ts)

    if count > limit:
        from app.storage.cloud import ApiProblem

        raise ApiProblem(
            429,
            "Too many join attempts. Please wait a minute before trying another invite code.",
            "join_rate_limited",
            headers={"Retry-After": str(retry_after)},
        )


def enforce_ai_rate_limit(
    request: Request,
    *,
    action: RateLimitAction,
    account_id: str | None = None,
    repo: Any = None,
) -> None:
    """
    Enforce a lightweight per-window rate limit on server-key AI calls.
    - Immediately bypassed when the caller supplies their own BYOK Gemini API key.
    - Uses Supabase `usage_counters` when available so limits persist across Free Tier
      container restarts, falling back cleanly to per-app in-memory buckets otherwise.
    """
    if has_byok_key(request):
        return

    settings: Settings = request.app.state.settings
    window = max(60, int(settings.rate_limit_window_seconds))
    limit = _limit_for_action(settings, action)

    now = time.time()
    window_id = int(now // window)
    expires_at_ts = float((window_id + 1) * window)
    retry_after = max(1, int(expires_at_ts - now))
    expires_at_iso = datetime.fromtimestamp(expires_at_ts, tz=timezone.utc).isoformat()

    identity = f"u:{account_id}" if account_id else f"ip:{get_trusted_client_ip(request, settings.trusted_proxy_count)}"
    bucket_key = f"ai:{action}:{identity}:{window_id}"

    count: int | None = None
    if repo is not None and hasattr(repo, "increment_usage_counter"):
        count = repo.increment_usage_counter(bucket_key, expires_at_iso)

    if count is None:
        count = _increment_memory_bucket(request, bucket_key, expires_at_ts)

    if count > limit:
        from app.storage.cloud import ApiProblem

        raise ApiProblem(
            429,
            "Hourly AI rate limit reached for the shared server key. Please wait a bit or add your own Gemini API key in Settings.",
            "rate_limited",
            headers={"Retry-After": str(retry_after)},
        )


def check_study_coach_cooldown(
    request: Request,
    *,
    account_id: str,
    repo: Any = None,
    cooldown_seconds: int = COACH_COOLDOWN_SECONDS,
) -> None:
    """
    Enforce the minimum 2-day (48-hour) cooldown for server-key AI Study Coach calls.
    - Bypassed when using a personal BYOK Gemini API key.
    - Reads `ai:coach:{account_id}` without incrementing, so failed/pre-call errors never lock the user.
    """
    if has_byok_key(request):
        return

    bucket_key = f"ai:coach:{account_id}"
    count: int | None = None
    if repo is not None and hasattr(repo, "get_usage_counter"):
        count = repo.get_usage_counter(bucket_key)
    if count is None:
        count = _get_memory_bucket(request, bucket_key)

    if count and count >= 1:
        from app.storage.cloud import ApiProblem

        raise ApiProblem(
            429,
            "AI study advice can be refreshed once every 2 days once your progress changes.",
            "coach_cooldown_active",
            headers={"Retry-After": str(max(60, int(cooldown_seconds)))},
        )


def record_study_coach_cooldown(
    request: Request,
    *,
    account_id: str,
    repo: Any = None,
    cooldown_seconds: int = COACH_COOLDOWN_SECONDS,
) -> None:
    """Persist the 48-hour cooldown marker after a real server-key AI Study Coach response succeeds."""
    if has_byok_key(request):
        return

    bucket_key = f"ai:coach:{account_id}"
    expires_at_ts = time.time() + max(60, int(cooldown_seconds))
    expires_at_iso = datetime.fromtimestamp(expires_at_ts, tz=timezone.utc).isoformat()
    recorded: int | None = None
    if repo is not None and hasattr(repo, "increment_usage_counter"):
        recorded = repo.increment_usage_counter(bucket_key, expires_at_iso)
    if recorded is None:
        _increment_memory_bucket(request, bucket_key, expires_at_ts)
