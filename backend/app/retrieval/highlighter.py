from __future__ import annotations

import re
import unicodedata
from pathlib import Path
from typing import Any

import pymupdf

from app.parser.pdf_parser import normalize_search_text


def _clean_word_token(word: str) -> str:
    nfkc = unicodedata.normalize("NFKC", word).casefold()
    nfkc = nfkc.replace("đ", "d")
    stripped = "".join(ch for ch in unicodedata.normalize("NFKD", nfkc) if unicodedata.category(ch) != "Mn")
    return re.sub(r"^[^\w]+|[^\w]+$", "", stripped)


def _merge_same_line_rects(rects: list[pymupdf.Rect]) -> list[pymupdf.Rect]:
    """
    Merge adjacent rectangles ONLY when they sit on the same visual line
    and have a small horizontal gap (< ~1.5x line height) so two columns never merge.
    """
    if not rects:
        return []
    ordered = sorted(rects, key=lambda r: (round(r.y0, 1), r.x0))
    merged: list[pymupdf.Rect] = [pymupdf.Rect(ordered[0])]

    for cur in ordered[1:]:
        prev = merged[-1]
        min_h = max(1.0, min(prev.height, cur.height))
        y_overlap = min(prev.y1, cur.y1) - max(prev.y0, cur.y0)
        same_line = y_overlap >= 0.45 * min_h
        gap = cur.x0 - prev.x1
        if same_line and -2.0 <= gap <= 1.5 * min_h:
            merged[-1] = prev | cur
        else:
            merged.append(pymupdf.Rect(cur))
    return merged


def _normalize_rects(rects: list[pymupdf.Rect], page: pymupdf.Page) -> list[dict[str, float]]:
    page_rect = page.rect
    w = max(1.0, float(page_rect.width))
    h = max(1.0, float(page_rect.height))
    rot = page.rotation_matrix

    rotated = [pymupdf.Rect(r) * rot for r in rects]
    merged = _merge_same_line_rects(rotated)

    out: list[dict[str, float]] = []
    for r in merged:
        x0 = max(0.0, min(1.0, r.x0 / w))
        y0 = max(0.0, min(1.0, r.y0 / h))
        x1 = max(0.0, min(1.0, r.x1 / w))
        y1 = max(0.0, min(1.0, r.y1 / h))
        rw = round(max(0.0, x1 - x0), 4)
        rh = round(max(0.0, y1 - y0), 4)
        if rw > 0.0 and rh > 0.0:
            out.append({"x": round(x0, 4), "y": round(y0, 4), "w": rw, "h": rh})
    return out


def _sliding_word_match(page: pymupdf.Page, quote: str) -> list[pymupdf.Rect]:
    quote_tokens = [_clean_word_token(t) for t in quote.split() if _clean_word_token(t)]
    if not quote_tokens:
        return []

    raw_words = page.get_text("words") or []
    words: list[tuple[str, pymupdf.Rect]] = []
    for entry in raw_words:
        tok = _clean_word_token(str(entry[4]))
        if tok:
            words.append((tok, pymupdf.Rect(entry[0], entry[1], entry[2], entry[3])))

    if len(words) < len(quote_tokens):
        return []

    n = len(quote_tokens)
    for i in range(len(words) - n + 1):
        if all(words[i + j][0] == quote_tokens[j] for j in range(n)):
            return [words[i + j][1] for j in range(n)]
    return []


def _best_matching_block(page: pymupdf.Page, quote: str) -> list[pymupdf.Rect]:
    query_terms = {t for t in normalize_search_text(quote).split() if len(t) >= 3}
    if not query_terms:
        return []

    blocks = page.get_text("blocks") or []
    best_score = 0
    best_rect: pymupdf.Rect | None = None
    for block in blocks:
        if len(block) < 5:
            continue
        block_text = str(block[4])
        if not block_text.strip():
            continue
        block_terms = set(normalize_search_text(block_text).split())
        score = len(query_terms & block_terms)
        if score > best_score:
            best_score = score
            best_rect = pymupdf.Rect(block[0], block[1], block[2], block[3])

    if best_rect and best_score >= 2:
        return [best_rect]
    return []


def _locate_in_doc(
    doc: pymupdf.Document,
    page_number: int,
    cleaned_quote: str,
    citation_id: str,
) -> dict[str, Any]:
    if page_number < 1 or page_number > doc.page_count:
        return {
            "id": citation_id,
            "page": max(1, min(page_number, doc.page_count)),
            "quote": cleaned_quote,
            "match_level": "page",
            "rects": [],
        }

    page = doc[page_number - 1]
    if cleaned_quote:
        # Tier 1a: fast native PyMuPDF search
        rects = list(page.search_for(cleaned_quote))

        # Tier 1b: NFKC + casefold + de-accented sliding word window
        if not rects:
            rects = _sliding_word_match(page, cleaned_quote)

        # Tier 1c: fuzzy search for quotes >= 15 chars if supported by PyMuPDF version
        if not rects and len(cleaned_quote) >= 15 and hasattr(page, "search_for_fuzzy"):
            try:
                rects = list(page.search_for_fuzzy(cleaned_quote, max_edits=2))
            except Exception:
                rects = []

        if rects:
            norm = _normalize_rects(rects, page)
            if norm:
                return {
                    "id": citation_id,
                    "page": page_number,
                    "quote": cleaned_quote,
                    "match_level": "exact",
                    "rects": norm,
                }

        # Tier 2: closest matching text block
        block_rects = _best_matching_block(page, cleaned_quote)
        if block_rects:
            norm = _normalize_rects(block_rects, page)
            if norm:
                return {
                    "id": citation_id,
                    "page": page_number,
                    "quote": cleaned_quote,
                    "match_level": "block",
                    "rects": norm,
                }

    # Tier 3: page-level spotlight
    return {
        "id": citation_id,
        "page": page_number,
        "quote": cleaned_quote,
        "match_level": "page",
        "rects": [],
    }


def locate_citation(
    pdf_path: str | Path,
    page_number: int,
    quote: str,
    citation_id: str = "cit_1",
    has_visual: bool = False,
    *,
    pdf_doc: pymupdf.Document | None = None,
) -> dict[str, Any]:
    """
    Resolve a citation quote to normalized [0, 1] bounding boxes using 3-tier fallback:
    1) exact (search_for -> NFKC/casefold word sliding window -> optional fuzzy)
    2) block (highest keyword overlap block on the page)
    3) page (spotlight pulse for visual/unmatched slides)

    Pass an already-open `pdf_doc` when locating multiple citations in a loop to avoid
    repeatedly opening and closing the PDF file on Free Tier containers.
    """
    cleaned_quote = " ".join((quote or "").split())
    if has_visual and not cleaned_quote:
        return {
            "id": citation_id,
            "page": page_number,
            "quote": "",
            "match_level": "page",
            "rects": [],
        }

    if pdf_doc is not None:
        return _locate_in_doc(pdf_doc, page_number, cleaned_quote, citation_id)

    doc = pymupdf.open(str(pdf_path))
    try:
        return _locate_in_doc(doc, page_number, cleaned_quote, citation_id)
    finally:
        doc.close()
