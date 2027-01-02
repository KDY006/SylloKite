from __future__ import annotations

import contextvars
import json
import logging
import re
import time
from collections.abc import Callable
from typing import Any

from google import genai
from google.genai import types

from app.storage.repository import StoredDocument

logger = logging.getLogger(__name__)

_ACTIVE_CALL_TRACE: contextvars.ContextVar[dict[str, Any] | None] = contextvars.ContextVar(
    "syllokite_ai_call_trace",
    default=None,
)


def start_ai_call_trace() -> dict[str, Any]:
    """Start a per-request trace dict populated by call_gemini_text_with_reason."""
    trace: dict[str, Any] = {"model_used": None, "usage": None}
    _ACTIVE_CALL_TRACE.set(trace)
    return trace


def _extract_usage_dict(response: Any) -> dict[str, int] | None:
    um = getattr(response, "usage_metadata", None)
    if um is None:
        return None
    out: dict[str, int] = {}
    for attr, key in (
        ("prompt_token_count", "prompt_tokens"),
        ("candidates_token_count", "output_tokens"),
        ("total_token_count", "total_tokens"),
    ):
        val = getattr(um, attr, None)
        if val is None and isinstance(um, dict):
            val = um.get(attr)
        if isinstance(val, int) and val >= 0:
            out[key] = val
    return out or None


def _record_call_trace(
    call_meta: dict[str, Any] | None,
    *,
    model_used: str | None,
    usage: dict[str, int] | None,
) -> None:
    for target in (call_meta, _ACTIVE_CALL_TRACE.get()):
        if target is not None:
            target["model_used"] = model_used
            target["usage"] = usage

MAX_TOC_PAGE_CHARS = 280
MAX_TOC_TOTAL_CHARS = 25_000
MAX_DOC_TOTAL_CHARS = 32_000
MAX_TREE_DEPTH = 4
MAX_CHILDREN_PER_NODE = 12


def _clamp_page(value: Any, page_count: int) -> int:
    upper = max(1, int(page_count or 1))
    try:
        num = int(value)
    except (TypeError, ValueError):
        return 1
    return max(1, min(upper, num))


def _page_texts(doc: StoredDocument) -> list[tuple[int, str]]:
    """Aggregate chunk text (or vision_summary fallback) per page in reading order."""
    by_page: dict[int, list[tuple[int, str]]] = {}
    for chunk in doc.chunks or []:
        page_num = int(chunk.get("page_number") or 1)
        chunk_idx = int(chunk.get("chunk_index") or 0)
        text = str(chunk.get("content") or "").strip()
        if not text:
            vision = str(chunk.get("vision_summary") or "").strip()
            if vision:
                text = vision
        if text:
            by_page.setdefault(page_num, []).append((chunk_idx, text))

    result: list[tuple[int, str]] = []
    for page_num in sorted(by_page):
        parts = [txt for _, txt in sorted(by_page[page_num], key=lambda item: item[0])]
        combined = "\n".join(parts).strip()
        if combined:
            result.append((page_num, combined))
    return result


def build_toc_excerpt(doc: StoredDocument) -> str:
    """
    Build a Free-Tier-TPM-safe excerpt for TOC generation:
    page number + first ~3 non-empty lines (~280 chars) per page, capped at <= 25,000 chars total.
    """
    pages = _page_texts(doc)
    if not pages:
        return ""
    # Reserve space for "[Page N] " prefix and newline separator so all pages fit within 25,000 chars.
    per_page_limit = min(
        MAX_TOC_PAGE_CHARS,
        max(60, (MAX_TOC_TOTAL_CHARS // max(1, len(pages))) - 16),
    )
    entries: list[str] = []
    total_len = 0
    for page_num, text in pages:
        lines = [line.strip() for line in text.splitlines() if line.strip()][:3]
        snippet = " | ".join(lines)[:per_page_limit].strip()
        if not snippet:
            continue
        entry = f"[Page {page_num}] {snippet}"
        added_len = len(entry) + (1 if entries else 0)
        if total_len + added_len > MAX_TOC_TOTAL_CHARS:
            remaining = MAX_TOC_TOTAL_CHARS - total_len - (1 if entries else 0)
            if remaining > 24:
                entries.append(entry[:remaining])
            break
        entries.append(entry)
        total_len += added_len
    return "\n".join(entries)[:MAX_TOC_TOTAL_CHARS]


def build_document_excerpt(doc: StoredDocument) -> str:
    """Build a Free-Tier-TPM-safe excerpt evenly distributed across pages, capped at <= 32,000 chars."""
    return build_range_excerpt(
        doc,
        1,
        max(1, int(doc.page_count or 1)),
        max_chars=MAX_DOC_TOTAL_CHARS,
        min_per_page=120,
    )


def build_page_excerpt(doc: StoredDocument, page: int) -> str:
    """Return text for a single page, capped safely at <= 32,000 chars."""
    for page_num, text in _page_texts(doc):
        if page_num == page:
            return f"[Page {page}]\n{text}"[:MAX_DOC_TOTAL_CHARS]
    return ""


def build_range_excerpt(
    doc: StoredDocument,
    start_page: int,
    end_page: int,
    *,
    max_chars: int = MAX_DOC_TOTAL_CHARS,
    min_per_page: int = 160,
) -> str:
    """Return text for pages in [start_page, end_page], capped safely at <= max_chars."""
    pages = [(p, txt) for p, txt in _page_texts(doc) if start_page <= p <= end_page]
    if not pages:
        return ""
    per_page_budget = max(min_per_page, (max_chars // max(1, len(pages))) - 18)
    blocks: list[str] = []
    total_len = 0
    for page_num, text in pages:
        snippet = text[:per_page_budget].strip()
        if not snippet:
            continue
        block = f"[Page {page_num}]\n{snippet}"
        added_len = len(block) + (2 if blocks else 0)
        if total_len + added_len > max_chars:
            remaining = max_chars - total_len - (2 if blocks else 0)
            if remaining > 32:
                blocks.append(block[:remaining])
            break
        blocks.append(block)
        total_len += added_len
    return "\n\n".join(blocks)[:max_chars]


def _escape_control_chars_in_json_strings(text: str) -> str:
    """Escape raw newline/tab/control characters that appear unescaped inside JSON string literals."""
    out: list[str] = []
    in_string = False
    escaped = False
    for ch in text:
        if in_string:
            if escaped:
                out.append(ch)
                escaped = False
            elif ch == "\\":
                out.append(ch)
                escaped = True
            elif ch == '"':
                out.append(ch)
                in_string = False
            elif ch == "\n":
                out.append("\\n")
            elif ch == "\r":
                out.append("\\r")
            elif ch == "\t":
                out.append("\\t")
            elif ord(ch) < 0x20:
                out.append(" ")
            else:
                out.append(ch)
        else:
            if ch == '"':
                in_string = True
            out.append(ch)
    return "".join(out)


def _try_json_loads(candidate: str) -> Any:
    if not candidate:
        return None
    for strict in (True, False):
        try:
            return json.loads(candidate, strict=strict)
        except json.JSONDecodeError:
            pass
    sanitized = _escape_control_chars_in_json_strings(candidate)
    try:
        return json.loads(sanitized, strict=False)
    except json.JSONDecodeError:
        pass
    no_trailing_commas = re.sub(r",\s*([}\]])", r"\1", sanitized)
    try:
        return json.loads(no_trailing_commas, strict=False)
    except json.JSONDecodeError:
        return None


def _parse_json_payload(raw_text: str | None) -> Any:
    if not raw_text:
        return None
    cleaned = raw_text.strip()
    fence = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    else:
        embedded_fence = re.search(
            r"```(?:json)?\s*\n?(.*?)\n?```", cleaned, flags=re.DOTALL | re.IGNORECASE
        )
        if embedded_fence:
            fenced_parsed = _try_json_loads(embedded_fence.group(1).strip())
            if fenced_parsed is not None:
                return fenced_parsed

    direct = _try_json_loads(cleaned)
    if direct is not None:
        return direct

    # Try outermost {...} or [...] in order of earliest appearance
    spans: list[tuple[int, str, str]] = []
    for open_ch, close_ch in (("{", "}"), ("[", "]")):
        start = cleaned.find(open_ch)
        end = cleaned.rfind(close_ch)
        if start != -1 and end > start:
            spans.append((start, open_ch, close_ch))
    spans.sort(key=lambda item: item[0])

    for start, _open_ch, close_ch in spans:
        end = cleaned.rfind(close_ch)
        parsed = _try_json_loads(cleaned[start : end + 1])
        if parsed is not None:
            return parsed
    return None


def rescue_chat_answer_text(raw_text: str | None) -> str:
    """
    Recover readable explanatory text when Gemini returned valid prose or lightly broken JSON
    for a chat reply, so we do not discard a real AI answer that already consumed quota.
    """
    if not raw_text:
        return ""
    cleaned = raw_text.strip()
    if not cleaned:
        return ""

    # Strip surrounding markdown code fences if present
    cleaned = re.sub(r"^```(?:json|markdown|md|text)?\s*\n?", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\n?```\s*$", "", cleaned).strip()
    if not cleaned:
        return ""

    # Attempt to extract an `"answer": "..."` field from partially truncated/malformed JSON
    answer_key = re.search(r'"answer"\s*:\s*"', cleaned)
    if answer_key:
        rest = cleaned[answer_key.end() :]
        # Stop before `"citations"` key if present, else before final closing quote/brace
        cits_split = re.search(r'"\s*,\s*"citations"\s*:', rest)
        if cits_split:
            extracted = rest[: cits_split.start()]
        else:
            extracted = re.sub(r'"\s*\}?\s*$', "", rest)
        extracted = (
            extracted.replace('\\"', '"')
            .replace("\\n", "\n")
            .replace("\\r", "")
            .replace("\\t", "\t")
            .replace("\\\\", "\\")
            .strip()
        )
        if len(re.sub(r"[\s{}\[\]\"',:]+", "", extracted)) >= 4:
            return extracted

    # If the response looks like empty/bare JSON scaffolding with no prose, do not rescue
    stripped_plain = cleaned.strip()
    if stripped_plain in {"{}", "[]", "null", "true", "false"}:
        return ""
    if stripped_plain.startswith("{") and '"citations"' in stripped_plain and '"answer"' not in stripped_plain:
        return ""
    if stripped_plain.startswith("{") and stripped_plain.endswith("}") and len(stripped_plain) < 40:
        return ""

    # Plain prose response (or prose with trailing broken JSON fragment)
    if not stripped_plain.startswith("{") and not stripped_plain.startswith("["):
        if len(re.sub(r"[\s\W]+", "", stripped_plain)) >= 4:
            return stripped_plain

    return ""


def _error_status_code(exc: Exception) -> int | None:
    raw = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if isinstance(raw, int):
        return raw
    if isinstance(raw, str) and raw.isdigit():
        return int(raw)
    match = re.search(r"\b(404|429|500|502|503|504)\b", str(exc))
    return int(match.group(1)) if match else None


def _is_rate_limit_error(exc: Exception) -> bool:
    code = _error_status_code(exc)
    if code == 429:
        return True
    msg = str(exc).upper()
    return "429" in msg or "RESOURCE_EXHAUSTED" in msg or "RATE_LIMIT" in msg


def _is_transient_server_error(exc: Exception) -> bool:
    if isinstance(exc, (TimeoutError, ConnectionError)):
        return True
    code = _error_status_code(exc)
    if code in {500, 502, 503, 504}:
        return True
    msg = str(exc).upper()
    return any(
        token in msg
        for token in (
            "503",
            "500",
            "502",
            "504",
            "UNAVAILABLE",
            "OVERLOADED",
            "HIGH DEMAND",
            "DEADLINE_EXCEEDED",
            "TIMED OUT",
            "TIMEOUT",
            "INTERNAL",
        )
    )


def _is_model_not_found_error(exc: Exception) -> bool:
    code = _error_status_code(exc)
    if code == 404:
        return True
    msg = str(exc).upper()
    return "404" in msg or "NOT_FOUND" in msg


def _should_switch_to_fallback(exc: Exception) -> bool:
    return (
        _is_rate_limit_error(exc)
        or _is_transient_server_error(exc)
        or _is_model_not_found_error(exc)
    )


def _classify_gemini_error(exc: Exception) -> str:
    if _is_rate_limit_error(exc):
        return "rate_limited_429"
    if _is_model_not_found_error(exc):
        return "model_not_found_404"
    code = _error_status_code(exc)
    if code == 503 or "UNAVAILABLE" in str(exc).upper() or "HIGH DEMAND" in str(exc).upper():
        return "service_unavailable_503"
    if isinstance(exc, TimeoutError) or "TIMEOUT" in str(exc).upper() or "DEADLINE_EXCEEDED" in str(exc).upper():
        return "timeout"
    if code in {500, 502, 504} or _is_transient_server_error(exc):
        return f"server_error_{code or 500}"
    return f"sdk_error:{type(exc).__name__}"


def format_fallback_reason(error_code: str | None, locale: str) -> str | None:
    if not error_code:
        return None
    is_vi = locale == "vi"
    if error_code == "missing_api_key":
        return (
            "Chưa cấu hình khóa Gemini API — đang hiển thị đoạn trích cục bộ."
            if is_vi
            else "Gemini API key is not configured — showing a local excerpt fallback."
        )
    if error_code == "service_unavailable_503":
        return (
            "Máy chủ Gemini đang quá tải tạm thời (503) — đang hiển thị đoạn trích cục bộ."
            if is_vi
            else "Gemini servers are temporarily overloaded (503) — showing a local excerpt fallback."
        )
    if error_code == "rate_limited_429":
        return (
            "Gemini tạm chạm giới hạn lượt gọi (429) — đang hiển thị đoạn trích cục bộ."
            if is_vi
            else "Gemini temporarily hit rate limits (429) — showing a local excerpt fallback."
        )
    if error_code == "model_not_found_404":
        return (
            "Không tìm thấy model Gemini (404) — vui lòng kiểm tra cấu hình GEMINI_MODEL_FAST."
            if is_vi
            else "Gemini model not found (404) — please check GEMINI_MODEL_FAST configuration."
        )
    if error_code == "timeout":
        return (
            "Kết nối tới Gemini bị quá thời gian chờ — đang hiển thị đoạn trích cục bộ."
            if is_vi
            else "Gemini request timed out — showing a local excerpt fallback."
        )
    if error_code.startswith("server_error_"):
        return (
            "Máy chủ Google Gemini gặp lỗi tạm thời — đang hiển thị đoạn trích cục bộ."
            if is_vi
            else "Google Gemini encountered a temporary server error — showing a local excerpt fallback."
        )
    if error_code in {"empty_response", "invalid_json"}:
        return (
            "Gemini trả về phản hồi không đúng định dạng — đang hiển thị đoạn trích cục bộ."
            if is_vi
            else "Gemini returned an invalid response — showing a local excerpt fallback."
        )
    return (
        "Không thể gọi Gemini AI lúc này — đang hiển thị đoạn trích cục bộ."
        if is_vi
        else "Could not reach Gemini AI right now — showing a local excerpt fallback."
    )


def _build_generate_config(
    model: str,
    *,
    json_mode: bool,
    response_mime_type: str | None = None,
    system_instruction: str | None,
    temperature: float | None,
) -> types.GenerateContentConfig:
    """
    Build GenerateContentConfig safely across Gemini model generations.
    Gemini 3.5* models reject custom `temperature`, so omit it when model starts with `gemini-3.5`.
    """
    effective_mime = response_mime_type or ("application/json" if json_mode else None)
    is_json = json_mode or effective_mime == "application/json"
    config_kwargs: dict[str, Any] = {}
    if not model.startswith("gemini-3.5"):
        config_kwargs["temperature"] = (
            temperature if temperature is not None else (0.2 if is_json else 0.3)
        )
    if effective_mime:
        config_kwargs["response_mime_type"] = effective_mime
    if system_instruction:
        config_kwargs["system_instruction"] = system_instruction
    return types.GenerateContentConfig(**config_kwargs)


def call_gemini_text_with_reason(
    api_key: str,
    model: str,
    prompt: str,
    *,
    json_mode: bool = False,
    response_mime_type: str | None = None,
    system_instruction: str | None = None,
    temperature: float | None = None,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
    call_meta: dict[str, Any] | None = None,
) -> tuple[str | None, bool, str | None]:
    """
    Call Gemini via google.genai SDK with resilient auto-fallback & retry:
    - Omits `temperature` for `gemini-3.5*` models (rejected by API).
    - Supports explicit `response_mime_type` (e.g. `"application/json"`) so Gemini auto-escapes JSON.
    - Switches to `fallback_model` on 429, 503 UNAVAILABLE, 500/502/504, timeout, or 404.
    - If both primary and fallback hit transient 503/5xx/timeout errors, waits ~1s and retries once.
    - Counts quota only when the request actually reaches the model (never on pre-call/network/404 errors).
    - Records actual `model_used` and `usage` into `call_meta` and the active request trace.
    - Logs full traceback (`exc_info=True`) without leaking API keys.
    Returns (text_or_none, used_fallback, error_code_or_none).
    """
    _record_call_trace(call_meta, model_used=None, usage=None)
    if not api_key:
        logger.info(
            "Gemini API key is not configured (model='%s'); using deterministic fallback.",
            model,
        )
        return None, True, "missing_api_key"

    def _redact(exc: Exception) -> str:
        return str(exc).replace(api_key, "[REDACTED]") if api_key else str(exc)

    def _invoke(client: Any, target_model: str) -> tuple[str | None, dict[str, int] | None]:
        config = _build_generate_config(
            target_model,
            json_mode=json_mode,
            response_mime_type=response_mime_type,
            system_instruction=system_instruction,
            temperature=temperature,
        )
        try:
            response = client.models.generate_content(
                model=target_model,
                contents=prompt,
                config=config,
            )
        except Exception as exc:
            # Record quota only when the request reached Gemini and hit an API-level 429/5xx response,
            # avoiding false increments on pre-call errors, network failures, or 404 model_not_found.
            if on_api_call is not None and (
                _is_rate_limit_error(exc) or _error_status_code(exc) in {500, 502, 503, 504}
            ):
                on_api_call()
            raise
        if on_api_call is not None:
            on_api_call()
        usage = _extract_usage_dict(response)
        text = getattr(response, "text", None)
        if isinstance(text, str) and text.strip():
            return text.strip(), usage
        logger.warning(
            "Gemini model '%s' returned an empty response; using deterministic fallback.",
            target_model,
        )
        return None, usage

    try:
        client = genai.Client(api_key=api_key)
    except Exception as exc:
        err_msg = _redact(exc)
        err_code = _classify_gemini_error(exc)
        logger.warning(
            "Failed to initialize Gemini client for model '%s' (%s / %s: %s); falling back.",
            model,
            err_code,
            type(exc).__name__,
            err_msg[:300],
            exc_info=True,
        )
        return None, True, err_code

    try:
        text, usage = _invoke(client, model)
        if text is not None:
            _record_call_trace(call_meta, model_used=model, usage=usage)
            return text, False, None
        return None, True, "empty_response"
    except Exception as exc:
        err_msg = _redact(exc)
        err_code = _classify_gemini_error(exc)
        primary_transient = _is_transient_server_error(exc)
        has_distinct_fallback = bool(fallback_model and fallback_model != model)

        if _should_switch_to_fallback(exc) and has_distinct_fallback:
            logger.warning(
                "Gemini model '%s' failed (%s / %s: %s); switching to fallback model '%s'.",
                model,
                err_code,
                type(exc).__name__,
                err_msg[:300],
                fallback_model,
                exc_info=True,
            )
            try:
                fb_text, fb_usage = _invoke(client, fallback_model)
                if fb_text is not None:
                    _record_call_trace(call_meta, model_used=fallback_model, usage=fb_usage)
                    return fb_text, False, None
                return None, True, "empty_response"
            except Exception as fb_exc:
                fb_msg = _redact(fb_exc)
                fb_code = _classify_gemini_error(fb_exc)
                fb_transient = _is_transient_server_error(fb_exc)
                logger.warning(
                    "Gemini fallback model '%s' failed (%s / %s: %s).",
                    fallback_model,
                    fb_code,
                    type(fb_exc).__name__,
                    fb_msg[:300],
                    exc_info=True,
                )

                if primary_transient and fb_transient:
                    retry_model = fallback_model
                    logger.warning(
                        "Both '%s' and '%s' hit transient errors (%s / %s); waiting 1s before final retry on '%s'.",
                        model,
                        fallback_model,
                        err_code,
                        fb_code,
                        retry_model,
                    )
                    time.sleep(1.0)
                    try:
                        retry_text, retry_usage = _invoke(client, retry_model)
                        if retry_text is not None:
                            _record_call_trace(
                                call_meta, model_used=retry_model, usage=retry_usage
                            )
                            return retry_text, False, None
                        return None, True, "empty_response"
                    except Exception as retry_exc:
                        retry_msg = _redact(retry_exc)
                        retry_code = _classify_gemini_error(retry_exc)
                        logger.warning(
                            "Final Gemini retry on '%s' failed (%s / %s: %s); falling back to local output.",
                            retry_model,
                            retry_code,
                            type(retry_exc).__name__,
                            retry_msg[:300],
                            exc_info=True,
                        )
                        return None, True, retry_code

                return None, True, fb_code

        if primary_transient:
            logger.warning(
                "Gemini model '%s' hit transient error (%s / %s: %s); waiting 1s before retry.",
                model,
                err_code,
                type(exc).__name__,
                err_msg[:300],
                exc_info=True,
            )
            time.sleep(1.0)
            try:
                retry_text, retry_usage = _invoke(client, model)
                if retry_text is not None:
                    _record_call_trace(call_meta, model_used=model, usage=retry_usage)
                    return retry_text, False, None
                return None, True, "empty_response"
            except Exception as retry_exc:
                retry_msg = _redact(retry_exc)
                retry_code = _classify_gemini_error(retry_exc)
                logger.warning(
                    "Retry on Gemini model '%s' failed (%s / %s: %s); falling back to local output.",
                    model,
                    retry_code,
                    type(retry_exc).__name__,
                    retry_msg[:300],
                    exc_info=True,
                )
                return None, True, retry_code

        logger.warning(
            "Gemini request failed for model '%s' (%s / %s: %s); falling back to deterministic output.",
            model,
            err_code,
            type(exc).__name__,
            err_msg[:300],
            exc_info=True,
        )
        return None, True, err_code


def call_gemini_text(
    api_key: str,
    model: str,
    prompt: str,
    *,
    json_mode: bool = False,
    response_mime_type: str | None = None,
    system_instruction: str | None = None,
    temperature: float | None = None,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[str | None, bool]:
    text, used_fallback, _ = call_gemini_text_with_reason(
        api_key,
        model,
        prompt,
        json_mode=json_mode,
        response_mime_type=response_mime_type,
        system_instruction=system_instruction,
        temperature=temperature,
        fallback_model=fallback_model,
        on_api_call=on_api_call,
    )
    return text, used_fallback


def normalize_toc(raw: Any, page_count: int, *, _depth: int = 0) -> list[dict[str, Any]]:
    if _depth >= MAX_TREE_DEPTH:
        return []
    if isinstance(raw, dict):
        for key in ("toc", "items", "sections", "children"):
            if isinstance(raw.get(key), list):
                raw = raw[key]
                break
        else:
            raw = [raw]
    if not isinstance(raw, list):
        return []

    nodes: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        raw_title = str(item.get("title") or item.get("label") or "").strip()
        if not raw_title:
            continue
        title = " ".join(raw_title.split())[:140]
        page = _clamp_page(item.get("page", 1), page_count)
        raw_children = item.get("children")
        children = (
            normalize_toc(raw_children, page_count, _depth=_depth + 1)
            if isinstance(raw_children, list) and _depth + 1 < MAX_TREE_DEPTH
            else []
        )
        nodes.append({"title": title, "page": page, "children": children})
        if len(nodes) >= 60:
            break
    return nodes


def normalize_mindmap(
    raw: Any,
    fallback_title: str,
    page_count: int,
    *,
    _depth: int = 0,
) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    if _depth == 0 and "mindmap" in raw and isinstance(raw["mindmap"], dict):
        raw = raw["mindmap"]

    raw_label = str(raw.get("label") or raw.get("title") or "").strip()
    if not raw_label:
        if _depth == 0:
            raw_label = fallback_title.strip() or "Document"
        else:
            return None
    label = " ".join(raw_label.split())[:120]

    raw_page = raw.get("page")
    page: int | None = None if raw_page is None else _clamp_page(raw_page, page_count)

    children: list[dict[str, Any]] = []
    if _depth + 1 < MAX_TREE_DEPTH and isinstance(raw.get("children"), list):
        for child in raw["children"]:
            norm_child = normalize_mindmap(child, fallback_title, page_count, _depth=_depth + 1)
            if norm_child is not None:
                children.append(norm_child)
            if len(children) >= MAX_CHILDREN_PER_NODE:
                break

    return {"label": label, "page": page, "children": children}


def _toc_from_native_outline(toc_json: list[dict[str, Any]], page_count: int) -> list[dict[str, Any]]:
    roots: list[dict[str, Any]] = []
    stack: list[tuple[int, dict[str, Any]]] = []
    for entry in toc_json:
        if not isinstance(entry, dict):
            continue
        title = " ".join(str(entry.get("title") or "").split())[:140]
        if not title:
            continue
        level = max(1, int(entry.get("level") or 1))
        page = _clamp_page(entry.get("page", 1), page_count)
        node: dict[str, Any] = {"title": title, "page": page, "children": []}
        while stack and stack[-1][0] >= level:
            stack.pop()
        if stack:
            stack[-1][1]["children"].append(node)
        else:
            roots.append(node)
        stack.append((level, node))
    return roots


def _page_heading(text: str, page_num: int, locale: str) -> str:
    for line in text.splitlines():
        cleaned = " ".join(line.split()).strip("•-*–—· ")
        if len(cleaned) >= 4:
            return cleaned[:84] + ("…" if len(cleaned) > 84 else "")
    return f"Trang {page_num}" if locale == "vi" else f"Page {page_num}"


def _fallback_toc(doc: StoredDocument, locale: str) -> list[dict[str, Any]]:
    page_count = max(1, doc.page_count)
    if doc.toc_json:
        nested = _toc_from_native_outline(doc.toc_json, page_count)
        if nested:
            return nested

    pages = _page_texts(doc)
    if not pages:
        default_title = doc.title.strip() or ("Trang 1" if locale == "vi" else "Page 1")
        return [{"title": default_title[:140], "page": 1, "children": []}]

    if len(pages) <= 18:
        return [
            {"title": _page_heading(text, page_num, locale), "page": _clamp_page(page_num, page_count), "children": []}
            for page_num, text in pages
        ]

    # Group long documents into clean sections so the TOC stays easy to scan.
    group_size = max(3, (len(pages) + 7) // 8)
    sections: list[dict[str, Any]] = []
    section_word = "Phần" if locale == "vi" else "Section"
    for idx in range(0, len(pages), group_size):
        group = pages[idx : idx + group_size]
        start_p = _clamp_page(group[0][0], page_count)
        end_p = _clamp_page(group[-1][0], page_count)
        lead_title = _page_heading(group[0][1], start_p, locale)
        children = [
            {"title": _page_heading(text, p, locale), "page": _clamp_page(p, page_count), "children": []}
            for p, text in group
        ]
        sections.append(
            {
                "title": f"{section_word} {len(sections) + 1}: {lead_title} ({start_p}–{end_p})"[:140],
                "page": start_p,
                "children": children,
            }
        )
    return sections


def _extract_sentences(text: str, limit: int = 4) -> list[str]:
    compact = " ".join(text.split())
    if not compact:
        return []
    raw_parts = re.split(r"(?<=[.!?])\s+|\n+", compact)
    picked: list[str] = []
    for part in raw_parts:
        clean = part.strip()
        if len(clean) < 12:
            continue
        picked.append(clean[:220] + ("…" if len(clean) > 220 else ""))
        if len(picked) >= limit:
            break
    if not picked:
        picked.append(compact[:220] + ("…" if len(compact) > 220 else ""))
    return picked


def _sample_page_bullets(pages: list[tuple[int, str]], locale: str) -> str:
    step = max(1, len(pages) // 8)
    sampled = pages[::step][:8]
    cite_prefix = "tr." if locale == "vi" else "p."
    bullets: list[str] = []
    for p_num, text in sampled:
        title_line = _page_heading(text, p_num, locale)
        sentences = _extract_sentences(text, limit=2)
        detail = sentences[0] if sentences else title_line
        bullets.append(f"- **{title_line}** `[{cite_prefix} {p_num}]`: {detail}")
    overview_label = "### Điểm chính theo trang" if locale == "vi" else "### Key Takeaways"
    return f"{overview_label}\n\n" + "\n".join(bullets)


def _fallback_summary(
    doc: StoredDocument,
    locale: str,
    scope: str,
    page: int | None,
    start_page: int | None = None,
    end_page: int | None = None,
) -> str:
    pages = _page_texts(doc)
    page_map = dict(pages)

    if scope == "range" and start_page is not None and end_page is not None:
        heading = (
            f"## Tóm tắt trang {start_page}–{end_page}: {doc.title}"
            if locale == "vi"
            else f"## Summary (Pages {start_page}–{end_page}): {doc.title}"
        )
        scoped = [(p, txt) for p, txt in pages if start_page <= p <= end_page]
        if not scoped:
            empty_msg = (
                f"Khoảng trang {start_page}–{end_page} không có văn bản trích xuất được."
                if locale == "vi"
                else f"Pages {start_page}–{end_page} have no extractable text."
            )
            return f"{heading}\n\n{empty_msg}"
        return f"{heading}\n\n{_sample_page_bullets(scoped, locale)}"

    if scope == "page" and page is not None:
        text = page_map.get(page, "")
        heading = (
            f"## {doc.title} — Trang {page}"
            if locale == "vi"
            else f"## {doc.title} — Page {page}"
        )
        if not text:
            empty_msg = (
                f"Trang {page} không có văn bản trích xuất được (có thể là hình ảnh, công thức hoặc trang scan)."
                if locale == "vi"
                else f"Page {page} has no extractable text (it may contain diagrams, equations, or scanned content)."
            )
            return f"{heading}\n\n{empty_msg}"
        bullets = [f"- {sent}" for sent in _extract_sentences(text, limit=5)]
        key_label = "### Ý chính" if locale == "vi" else "### Key Notes"
        return f"{heading}\n\n{key_label}\n\n" + "\n".join(bullets)

    heading = (
        f"## Tóm tắt tài liệu: {doc.title}"
        if locale == "vi"
        else f"## Document Summary: {doc.title}"
    )
    if not pages:
        empty_msg = (
            "Không trích xuất được văn bản từ tài liệu này (tài liệu có thể là bản scan hoặc chỉ chứa hình ảnh)."
            if locale == "vi"
            else "No extractable text was found in this document (it may be scanned or image-only)."
        )
        return f"{heading}\n\n{empty_msg}"

    return f"{heading}\n\n{_sample_page_bullets(pages, locale)}"


def _fallback_mindmap(doc: StoredDocument, locale: str) -> dict[str, Any]:
    page_count = max(1, doc.page_count)
    root_label = (doc.title or "Document").strip()[:100]
    pages = _page_texts(doc)
    page_map = dict(pages)

    toc_nodes = _fallback_toc(doc, locale)
    branches: list[dict[str, Any]] = []

    for node in toc_nodes[:6]:
        p = _clamp_page(node["page"], page_count)
        sub_children: list[dict[str, Any]] = []
        for child in node.get("children", [])[:4]:
            sub_children.append(
                {
                    "label": str(child["title"])[:90],
                    "page": _clamp_page(child["page"], page_count),
                    "children": [],
                }
            )
        if not sub_children and p in page_map:
            for sent in _extract_sentences(page_map[p], limit=3):
                trimmed = sent[:75] + ("…" if len(sent) > 75 else "")
                if trimmed.lower() != str(node["title"]).lower():
                    sub_children.append({"label": trimmed, "page": p, "children": []})
        branches.append(
            {
                "label": str(node["title"])[:90],
                "page": p,
                "children": sub_children[:4],
            }
        )

    if not branches:
        fallback_branch = "Nội dung chính" if locale == "vi" else "Overview"
        branches.append({"label": fallback_branch, "page": 1, "children": []})

    return {"label": root_label, "page": 1, "children": branches}


def generate_toc_with_status(
    doc: StoredDocument,
    *,
    locale: str,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[list[dict[str, Any]], bool]:
    page_count = max(1, doc.page_count)
    excerpt = build_toc_excerpt(doc)
    if api_key and excerpt:
        lang_name = "Vietnamese" if locale == "vi" else "English"
        prompt = (
            f"You are an academic study assistant. Generate a clean hierarchical Table of Contents in {lang_name} "
            f"for the PDF titled \"{doc.title}\" ({page_count} pages) based strictly on the page previews below.\n"
            "Return ONLY valid JSON: an array of objects with exact keys "
            '{"title": string, "page": integer, "children": [...]}.\n'
            f"Rules:\n"
            f"- Every page MUST be an integer between 1 and {page_count}.\n"
            "- Keep titles concise (under 80 characters) and group subtopics under children.\n"
            "- Do not invent topics not present in the excerpts.\n\n"
            f"PAGE PREVIEWS:\n{excerpt}"
        )
        raw, used_fallback = call_gemini_text(
            api_key,
            model,
            prompt,
            json_mode=True,
            response_mime_type="application/json",
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        if not used_fallback and raw:
            parsed = _parse_json_payload(raw)
            normalized = normalize_toc(parsed, page_count)
            if normalized:
                return normalized, False
            logger.warning(
                "Gemini model '%s' returned unusable TOC JSON; using deterministic fallback.",
                model,
            )
    return _fallback_toc(doc, locale), True


def generate_summary_with_status(
    doc: StoredDocument,
    *,
    locale: str,
    scope: str,
    page: int | None,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
    start_page: int | None = None,
    end_page: int | None = None,
) -> tuple[str, bool]:
    lang_name = "Vietnamese" if locale == "vi" else "English"
    cite_example = "[tr. 1]" if locale == "vi" else "[p. 1]"

    if scope == "range" and start_page is not None and end_page is not None:
        excerpt = build_range_excerpt(doc, start_page, end_page)
        if api_key and excerpt:
            prompt = (
                f"You are SylloKite, an academic study assistant. Write clear, structured study notes in {lang_name} "
                f"for Pages {start_page}–{end_page} of \"{doc.title}\" using clean Markdown headings (## / ###) and bullet points.\n"
                f"Include clickable page citations in {cite_example} style for key ideas and definitions. "
                "Stay strictly grounded in the excerpts below.\n\n"
                f"{excerpt}"
            )
            raw, used_fallback = call_gemini_text(
                api_key,
                model,
                prompt,
                json_mode=False,
                fallback_model=fallback_model,
                on_api_call=on_api_call,
            )
            if not used_fallback and raw:
                return raw, False
        return _fallback_summary(doc, locale, "range", None, start_page, end_page), True

    if scope == "page" and page is not None:
        excerpt = build_page_excerpt(doc, page)
        if api_key and excerpt:
            prompt = (
                f"You are SylloKite, an academic study assistant. Write concise, structured study notes in {lang_name} "
                f"for Page {page} of \"{doc.title}\" using Markdown headings and bullet points.\n"
                f"Reference the page using {cite_example} style where helpful. "
                "Stay strictly grounded in the text below.\n\n"
                f"{excerpt}"
            )
            raw, used_fallback = call_gemini_text(
                api_key,
                model,
                prompt,
                json_mode=False,
                fallback_model=fallback_model,
                on_api_call=on_api_call,
            )
            if not used_fallback and raw:
                return raw, False
        return _fallback_summary(doc, locale, "page", page), True

    excerpt = build_document_excerpt(doc)
    if api_key and excerpt:
        prompt = (
            f"You are SylloKite, an academic study assistant. Write a clear, well-structured Markdown summary in {lang_name} "
            f"for the document \"{doc.title}\" ({doc.page_count} pages).\n"
            f"Include an overview, key concepts as bullet points with page citations like {cite_example}, "
            "and important definitions/takeaways. Stay strictly grounded in the excerpts below.\n\n"
            f"{excerpt}"
        )
        raw, used_fallback = call_gemini_text(
            api_key,
            model,
            prompt,
            json_mode=False,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        if not used_fallback and raw:
            return raw, False
    return _fallback_summary(doc, locale, "document", None), True


def generate_mindmap_with_status(
    doc: StoredDocument,
    *,
    locale: str,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[dict[str, Any], bool]:
    page_count = max(1, doc.page_count)
    excerpt = build_document_excerpt(doc)
    if api_key and excerpt:
        lang_name = "Vietnamese" if locale == "vi" else "English"
        prompt = (
            f"You are an academic study assistant. Build a concise concept mindmap in {lang_name} "
            f"for the document \"{doc.title}\" ({page_count} pages) based strictly on the excerpts below.\n"
            "Return ONLY valid JSON: a single root object with exact keys "
            '{"label": string, "page": integer | null, "children": [...]}.\n'
            f"Rules:\n"
            f"- Every non-null page MUST be an integer between 1 and {page_count}.\n"
            "- Keep labels short (3-8 words) so they render cleanly in an SVG mindmap.\n"
            "- Use 3-6 main branches, each with 2-4 child concepts (max depth 3).\n\n"
            f"EXCERPTS:\n{excerpt}"
        )
        raw, used_fallback = call_gemini_text(
            api_key,
            model,
            prompt,
            json_mode=True,
            response_mime_type="application/json",
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        if not used_fallback and raw:
            parsed = _parse_json_payload(raw)
            normalized = normalize_mindmap(parsed, doc.title, page_count)
            if normalized and normalized.get("children"):
                return normalized, False
            logger.warning(
                "Gemini model '%s' returned unusable Mindmap JSON; using deterministic fallback.",
                model,
            )
    return _fallback_mindmap(doc, locale), True
