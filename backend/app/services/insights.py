from __future__ import annotations

import json
import logging
import re
from typing import Any

from google import genai
from google.genai import types

from app.storage.repository import StoredDocument

logger = logging.getLogger(__name__)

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
    """
    Build a Free-Tier-TPM-safe excerpt evenly distributed across pages, capped at <= 32,000 chars.
    """
    pages = _page_texts(doc)
    if not pages:
        return ""
    per_page_budget = max(120, (MAX_DOC_TOTAL_CHARS // max(1, len(pages))) - 18)
    blocks: list[str] = []
    total_len = 0
    for page_num, text in pages:
        snippet = text[:per_page_budget].strip()
        if not snippet:
            continue
        block = f"[Page {page_num}]\n{snippet}"
        added_len = len(block) + (2 if blocks else 0)
        if total_len + added_len > MAX_DOC_TOTAL_CHARS:
            remaining = MAX_DOC_TOTAL_CHARS - total_len - (2 if blocks else 0)
            if remaining > 32:
                blocks.append(block[:remaining])
            break
        blocks.append(block)
        total_len += added_len
    return "\n\n".join(blocks)[:MAX_DOC_TOTAL_CHARS]


def build_page_excerpt(doc: StoredDocument, page: int) -> str:
    """Return text for a single page, capped safely at <= 32,000 chars."""
    for page_num, text in _page_texts(doc):
        if page_num == page:
            return f"[Page {page}]\n{text}"[:MAX_DOC_TOTAL_CHARS]
    return ""


def _parse_json_payload(raw_text: str | None) -> Any:
    if not raw_text:
        return None
    cleaned = raw_text.strip()
    fence = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass
    for open_ch, close_ch in (("[", "]"), ("{", "}")):
        start = cleaned.find(open_ch)
        end = cleaned.rfind(close_ch)
        if start != -1 and end > start:
            try:
                return json.loads(cleaned[start : end + 1])
            except json.JSONDecodeError:
                continue
    return None


def _call_gemini(
    api_key: str,
    model: str,
    prompt: str,
    *,
    json_mode: bool = False,
) -> str | None:
    if not api_key:
        return None
    try:
        client = genai.Client(api_key=api_key)
        config_kwargs: dict[str, Any] = {"temperature": 0.2 if json_mode else 0.3}
        if json_mode:
            config_kwargs["response_mime_type"] = "application/json"
        response = client.models.generate_content(
            model=model,
            contents=prompt,
            config=types.GenerateContentConfig(**config_kwargs),
        )
        text = getattr(response, "text", None)
        return text.strip() if isinstance(text, str) and text.strip() else None
    except Exception as exc:
        logger.warning("Gemini insights generation failed (%s); using deterministic fallback.", type(exc).__name__)
        return None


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


def _fallback_summary(
    doc: StoredDocument,
    locale: str,
    scope: str,
    page: int | None,
) -> str:
    pages = _page_texts(doc)
    page_map = dict(pages)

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

    # Sample up to 8 evenly spaced pages for concise document-level study notes.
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
    return f"{heading}\n\n{overview_label}\n\n" + "\n".join(bullets)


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


def generate_toc(
    doc: StoredDocument,
    *,
    locale: str,
    api_key: str,
    model: str,
) -> list[dict[str, Any]]:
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
        raw = _call_gemini(api_key, model, prompt, json_mode=True)
        parsed = _parse_json_payload(raw)
        normalized = normalize_toc(parsed, page_count)
        if normalized:
            return normalized
    return _fallback_toc(doc, locale)


def generate_summary(
    doc: StoredDocument,
    *,
    locale: str,
    scope: str,
    page: int | None,
    api_key: str,
    model: str,
) -> str:
    lang_name = "Vietnamese" if locale == "vi" else "English"
    cite_example = "[tr. 1]" if locale == "vi" else "[p. 1]"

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
            raw = _call_gemini(api_key, model, prompt, json_mode=False)
            if raw:
                return raw
        return _fallback_summary(doc, locale, "page", page)

    excerpt = build_document_excerpt(doc)
    if api_key and excerpt:
        prompt = (
            f"You are SylloKite, an academic study assistant. Write a clear, well-structured Markdown summary in {lang_name} "
            f"for the document \"{doc.title}\" ({doc.page_count} pages).\n"
            f"Include an overview, key concepts as bullet points with page citations like {cite_example}, "
            "and important definitions/takeaways. Stay strictly grounded in the excerpts below.\n\n"
            f"{excerpt}"
        )
        raw = _call_gemini(api_key, model, prompt, json_mode=False)
        if raw:
            return raw
    return _fallback_summary(doc, locale, "document", None)


def generate_mindmap(
    doc: StoredDocument,
    *,
    locale: str,
    api_key: str,
    model: str,
) -> dict[str, Any]:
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
        raw = _call_gemini(api_key, model, prompt, json_mode=True)
        parsed = _parse_json_payload(raw)
        normalized = normalize_mindmap(parsed, doc.title, page_count)
        if normalized and normalized.get("children"):
            return normalized
    return _fallback_mindmap(doc, locale)
