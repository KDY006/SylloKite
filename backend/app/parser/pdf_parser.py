from __future__ import annotations

import hashlib
import logging
import math
import unicodedata
from dataclasses import dataclass
from typing import Any

import pymupdf

logger = logging.getLogger(__name__)


@dataclass
class ParsedChunk:
    page_number: int
    chunk_index: int
    content: str
    search_text: str
    token_count: int
    has_visual: bool


@dataclass
class ParsedDocument:
    sha256: str
    title: str
    page_count: int
    token_estimate: int
    toc_json: list[dict[str, Any]]
    is_scanned_like: bool
    chunks: list[ParsedChunk]


class PdfValidationError(ValueError):
    def __init__(self, status_code: int, message: str, code: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.code = code


def normalize_search_text(text: str) -> str:
    """
    Normalize text in Python for PostgreSQL 'simple' tsvector without unaccent extension:
    lowercase, NFKD decompose + strip combining marks, and map Vietnamese đ/Đ -> d.
    """
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", text).replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return " ".join(stripped.split())


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return max(1, math.ceil(len(text) / 4))


def _split_long_page(text: str, max_tokens: int = 1500) -> list[str]:
    if estimate_tokens(text) <= max_tokens:
        return [text]
    max_chars = max_tokens * 4
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    if not paragraphs:
        return [text[i : i + max_chars] for i in range(0, len(text), max_chars)]
    chunks: list[str] = []
    current = ""
    for para in paragraphs:
        candidate = f"{current}\n\n{para}".strip() if current else para
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                chunks.append(current)
            if len(para) > max_chars:
                for i in range(0, len(para), max_chars):
                    chunks.append(para[i : i + max_chars])
                current = ""
            else:
                current = para
    if current:
        chunks.append(current)
    return chunks or [text]


def parse_pdf_bytes(
    data: bytes,
    filename: str,
    max_bytes: int = 25 * 1024 * 1024,
    max_pages: int = 150,
) -> ParsedDocument:
    """Validate and parse PDF locally with PyMuPDF (0 AI API calls)."""
    if not data:
        raise PdfValidationError(400, "Uploaded file is empty.", "empty_pdf")
    if len(data) > max_bytes:
        raise PdfValidationError(413, f"File exceeds the {max_bytes // (1024 * 1024)} MB limit.", "pdf_size_limit")
    if not data.lstrip().startswith(b"%PDF"):
        raise PdfValidationError(422, "Only valid PDF files are supported.", "invalid_pdf")

    sha256 = hashlib.sha256(data).hexdigest()

    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise PdfValidationError(422, "Password-protected or corrupted PDFs are not supported.", "unreadable_pdf") from exc

    try:
        if doc.is_encrypted or doc.needs_pass:
            raise PdfValidationError(422, "Password-protected or corrupted PDFs are not supported.", "unreadable_pdf")
        page_count = doc.page_count
        if page_count < 1:
            raise PdfValidationError(422, "PDF contains no readable pages.", "no_pdf_pages")
        if page_count > max_pages:
            raise PdfValidationError(422, f"Document exceeds the {max_pages}-page limit.", "pdf_page_limit")

        raw_title = (doc.metadata or {}).get("title") or ""
        title = raw_title.strip() or filename.rsplit(".", 1)[0].strip() or "Untitled Lecture"

        try:
            toc_raw = doc.get_toc(simple=True) or []
        except Exception as exc:
            logger.warning("PDF TOC extraction failed (%s): %s", type(exc).__name__, exc)
            toc_raw = []

        toc_json: list[dict[str, Any]] = []
        for entry in toc_raw:
            try:
                level, entry_title, page = entry
                clean_title = str(entry_title).strip()
                page_num_toc = int(page)
                if clean_title and 1 <= page_num_toc <= page_count:
                    toc_json.append(
                        {"level": int(level), "title": clean_title, "page": page_num_toc}
                    )
            except Exception:
                continue

        chunks: list[ParsedChunk] = []
        total_tokens = 0
        low_text_pages = 0

        for idx in range(page_count):
            page_num = idx + 1
            try:
                page = doc[idx]
                text = (page.get_text("text") or "").strip()
                images = page.get_images(full=False)
                is_low_text = len(text) < 50
                if is_low_text:
                    low_text_pages += 1
                has_visual = is_low_text or (len(images) > 0 and len(text) < 250)
            except Exception as exc:
                logger.warning(
                    "PDF page %d extraction failed (%s): %s",
                    page_num,
                    type(exc).__name__,
                    exc,
                )
                text = ""
                has_visual = True
                low_text_pages += 1

            page_parts = _split_long_page(text) if text else [""]
            for chunk_idx, part in enumerate(page_parts):
                tok = estimate_tokens(part)
                total_tokens += tok
                chunks.append(
                    ParsedChunk(
                        page_number=page_num,
                        chunk_index=chunk_idx,
                        content=part,
                        search_text=normalize_search_text(part),
                        token_count=tok,
                        has_visual=has_visual,
                    )
                )

        is_scanned_like = (low_text_pages / page_count > 0.7) or (total_tokens < 300)
        return ParsedDocument(
            sha256=sha256,
            title=title,
            page_count=page_count,
            token_estimate=total_tokens,
            toc_json=toc_json,
            is_scanned_like=is_scanned_like,
            chunks=chunks,
        )
    finally:
        doc.close()
