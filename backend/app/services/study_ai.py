from __future__ import annotations

import logging
import random
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pymupdf

from app.parser.pdf_parser import normalize_search_text
from app.retrieval.highlighter import locate_citation
from app.services.insights import (
    _clamp_page,
    _page_texts,
    _parse_json_payload,
    call_gemini_text,
    call_gemini_text_with_reason,
    format_fallback_reason,
)
from app.storage.repository import StoredDocument
from app.study_tools.localization import StudyLanguage, VIETNAMESE_SAMPLE_QUERIES
from app.study_tools.prompts import build_chat_system_prompt, build_study_pack_prompt

logger = logging.getLogger(__name__)

ADAPTIVE_FULL_CONTEXT_TOKENS = 30_000
MAX_CHAT_FULL_CHARS = 96_000
MAX_CHAT_FILTERED_CHARS = 32_000
MAX_PACK_EXCERPT_CHARS = 36_000

_PAGE_REF_PATTERN = re.compile(
    r"(?:\b(?:page|trang|p|tr)\.?\s*(\d{1,3})\b|\[\s*(?:p|tr)\.?\s*(\d{1,3})\s*\])",
    flags=re.IGNORECASE,
)


def _extract_referenced_pages(question: str, page_count: int) -> list[int]:
    pages: list[int] = []
    for match in _PAGE_REF_PATTERN.finditer(question or ""):
        raw = match.group(1) or match.group(2)
        if not raw:
            continue
        num = int(raw)
        if 1 <= num <= page_count and num not in pages:
            pages.append(num)
    return pages


def _format_page_block(page_num: int, text: str, has_visual: bool) -> str:
    body = text.strip()
    if body:
        return f"[Page {page_num}]\n{body}"
    if has_visual:
        return f"[Page {page_num}]\n[Visual slide / diagram with minimal extractable text]"
    return f"[Page {page_num}]\n"


def _expand_cross_lingual_terms(
    question: str,
    *,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> set[str]:
    """Lightweight keyword translation/expansion for thick (>30k token) cross-lingual PDFs."""
    if not api_key:
        return set()
    prompt = (
        "Extract 6 to 10 concise search keywords in BOTH English and Vietnamese for retrieving relevant textbook pages "
        "for the question below. Return ONLY a comma-separated list of keywords.\n\n"
        f"Question: {question[:400]}"
    )
    raw, used_fallback = call_gemini_text(
        api_key,
        model,
        prompt,
        json_mode=False,
        temperature=0.0,
        fallback_model=fallback_model,
        on_api_call=on_api_call,
    )
    if used_fallback or not raw:
        return set()
    return set(re.findall(r"\w{2,}", normalize_search_text(raw)))


def build_adaptive_chat_context(
    doc: StoredDocument,
    question: str,
    *,
    api_key: str = "",
    model: str = "",
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> str:
    """
    Adaptive Hybrid Context:
    - token_estimate <= 30,000: inject full document with [Page N] headers (solves VI <-> EN seamlessly).
    - token_estimate > 30,000: select explicitly referenced pages + top 8-10 keyword-matched pages (+/-1 neighbor)
      with optional cross-lingual keyword expansion + TOC overview, capped for Free Tier TPM.
    """
    page_count = max(1, int(doc.page_count or 1))
    page_texts = dict(_page_texts(doc))
    visual_pages = {
        int(ch.get("page_number") or 1)
        for ch in (doc.chunks or [])
        if bool(ch.get("has_visual"))
    }
    search_by_page: dict[int, set[str]] = {}
    for ch in doc.chunks or []:
        p = int(ch.get("page_number") or 1)
        terms = set(re.findall(r"\w{2,}", str(ch.get("search_text") or "")))
        if terms:
            search_by_page.setdefault(p, set()).update(terms)

    # Branch 1: Full-context for short/medium lectures (<= 30k tokens)
    if (doc.token_estimate or 0) <= ADAPTIVE_FULL_CONTEXT_TOKENS:
        blocks: list[str] = []
        total_len = 0
        for p in range(1, page_count + 1):
            text = page_texts.get(p, "")
            has_visual = p in visual_pages
            if not text and not has_visual:
                continue
            block = _format_page_block(p, text, has_visual)
            added = len(block) + (2 if blocks else 0)
            if total_len + added > MAX_CHAT_FULL_CHARS:
                rem = MAX_CHAT_FULL_CHARS - total_len - (2 if blocks else 0)
                if rem > 80:
                    blocks.append(block[:rem])
                break
            blocks.append(block)
            total_len += added
        return "\n\n".join(blocks)

    # Branch 2: Filtered top-pages for thick textbooks (> 30k tokens)
    selected_pages: set[int] = set()
    explicit_pages = _extract_referenced_pages(question, page_count)
    for p in explicit_pages:
        selected_pages.add(p)
        if p > 1:
            selected_pages.add(p - 1)
        if p < page_count:
            selected_pages.add(p + 1)

    q_terms = set(re.findall(r"\w{2,}", normalize_search_text(question)))
    scored = sorted(
        ((len(q_terms & terms), p) for p, terms in search_by_page.items()),
        key=lambda item: (item[0], -item[1]),
        reverse=True,
    )

    # If weak overlap (likely VI question on thick EN textbook), expand keywords once
    if (not scored or scored[0][0] < 2) and api_key and model:
        expanded_terms = _expand_cross_lingual_terms(
            question,
            api_key=api_key,
            model=model,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        if expanded_terms:
            combined_terms = q_terms | expanded_terms
            scored = sorted(
                ((len(combined_terms & terms), p) for p, terms in search_by_page.items()),
                key=lambda item: (item[0], -item[1]),
                reverse=True,
            )

    for score, p in scored[:8]:
        if score <= 0:
            break
        selected_pages.add(p)
        if len(selected_pages) < 14:
            if p > 1:
                selected_pages.add(p - 1)
            if p < page_count:
                selected_pages.add(p + 1)

    # Ensure we always send useful anchor pages even when keyword overlap is zero
    if not selected_pages:
        step = max(1, page_count // 10)
        for p in range(1, page_count + 1, step):
            selected_pages.add(p)
            if len(selected_pages) >= 10:
                break

    ordered_pages = sorted(selected_pages)[:14]
    parts: list[str] = []
    if doc.toc_json:
        toc_lines = [
            f"- {str(item.get('title') or '').strip()} [Page {item.get('page')}]"
            for item in doc.toc_json[:25]
            if isinstance(item, dict) and str(item.get("title") or "").strip()
        ]
        if toc_lines:
            parts.append("TABLE OF CONTENTS:\n" + "\n".join(toc_lines))

    per_page_cap = max(600, (MAX_CHAT_FILTERED_CHARS - 1200) // max(1, len(ordered_pages)))
    total_len = sum(len(p) for p in parts)
    for p in ordered_pages:
        block = _format_page_block(p, page_texts.get(p, "")[:per_page_cap], p in visual_pages)
        if total_len + len(block) + 2 > MAX_CHAT_FILTERED_CHARS:
            rem = MAX_CHAT_FILTERED_CHARS - total_len - 2
            if rem > 100:
                parts.append(block[:rem])
            break
        parts.append(block)
        total_len += len(block) + 2

    return "\n\n".join(parts)


def _fallback_chat_reply(
    doc: StoredDocument,
    *,
    question: str,
    language: StudyLanguage,
    pdf_path: Path,
) -> tuple[str, list[dict[str, Any]]]:
    normalized_question = normalize_search_text(question)
    if doc.is_sample:
        normalized_question = VIETNAMESE_SAMPLE_QUERIES.get(
            normalized_question.rstrip("?!."), normalized_question
        )
    q_terms = set(re.findall(r"\w{2,}", normalized_question))
    scored: list[tuple[int, dict[str, Any]]] = []
    for chunk in doc.chunks:
        text_terms = set(re.findall(r"\w{2,}", chunk["search_text"]))
        score = len(q_terms & text_terms)
        scored.append((score, chunk))
    scored.sort(key=lambda item: item[0], reverse=True)

    if not scored or scored[0][0] == 0:
        return language.no_match.format(title=doc.title), []

    _, top_chunk = scored[0]
    words = " ".join((top_chunk.get("content") or "").split()).split()
    quote = " ".join(words[: min(10, len(words))]) if words else ""
    citation = locate_citation(
        pdf_path=pdf_path,
        page_number=top_chunk["page_number"],
        quote=quote,
        citation_id="cit_1",
        has_visual=bool(top_chunk.get("has_visual", False)),
    )
    page_ref = f"[{language.citation_prefix} {top_chunk['page_number']}]"
    excerpt = " ".join(words[:32]) + ("…" if len(words) > 32 else "")
    answer = language.fallback_reply.format(title=doc.title, citation=page_ref, excerpt=excerpt)
    return answer, [citation]


def generate_chat_reply(
    doc: StoredDocument,
    *,
    question: str,
    language: StudyLanguage,
    pdf_path: Path,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[str, list[dict[str, Any]], bool, str | None]:
    """
    Generate a grounded Q&A reply with IEEE inline citations and Click-to-Highlight rects.
    Uses Gemini when api_key is configured; falls back cleanly to deterministic retrieval otherwise.
    Returns (answer, citations, ai_fallback, fallback_reason).
    """
    error_code: str | None = "missing_api_key" if not api_key else None

    if api_key:
        context = build_adaptive_chat_context(
            doc,
            question,
            api_key=api_key,
            model=model,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        system_prompt = build_chat_system_prompt(locale=language.locale)
        excerpt_section = (
            context
            if context.strip()
            else "[No extractable text available in this PDF; answer from general knowledge if possible.]"
        )
        user_prompt = (
            f"DOCUMENT TITLE: {doc.title} ({doc.page_count} pages)\n\n"
            f"DOCUMENT EXCERPTS:\n{excerpt_section}\n\n"
            f"STUDENT QUESTION:\n{question.strip()}"
        )
        raw, used_fallback, call_error_code = call_gemini_text_with_reason(
            api_key,
            model,
            user_prompt,
            json_mode=True,
            system_instruction=system_prompt,
            temperature=0.25,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        error_code = call_error_code
        if not used_fallback and raw:
            parsed = _parse_json_payload(raw)
            answer_text = ""
            raw_cits: list[Any] = []
            if isinstance(parsed, dict) and isinstance(parsed.get("answer"), str):
                answer_text = parsed["answer"].strip()
                if isinstance(parsed.get("citations"), list):
                    raw_cits = parsed["citations"]
            elif not raw.lstrip().startswith("{"):
                answer_text = raw.strip()

            if answer_text:
                visual_pages = {
                    int(ch.get("page_number") or 1)
                    for ch in (doc.chunks or [])
                    if bool(ch.get("has_visual"))
                }
                citations: list[dict[str, Any]] = []
                seen_pairs: set[tuple[int, str]] = set()
                candidate_cits = [item for item in raw_cits[:3] if isinstance(item, dict)]
                if candidate_cits:
                    with pymupdf.open(str(pdf_path)) as pdf_doc:
                        for item in candidate_cits:
                            page_num = _clamp_page(item.get("page"), doc.page_count)
                            quote = " ".join(str(item.get("quote") or "").split())[:220]
                            dedup_key = (page_num, quote.lower())
                            if dedup_key in seen_pairs:
                                continue
                            seen_pairs.add(dedup_key)
                            citations.append(
                                locate_citation(
                                    pdf_path=pdf_path,
                                    page_number=page_num,
                                    quote=quote,
                                    citation_id=f"cit_{len(citations) + 1}",
                                    has_visual=page_num in visual_pages,
                                    pdf_doc=pdf_doc,
                                )
                            )
                return answer_text, citations, False, None

            error_code = "invalid_json"
            logger.warning(
                "Gemini model '%s' returned unusable chat JSON; using deterministic fallback.",
                model,
            )

    answer, citations = _fallback_chat_reply(
        doc,
        question=question,
        language=language,
        pdf_path=pdf_path,
    )
    fallback_reason = (
        None
        if (doc.is_sample and error_code == "missing_api_key")
        else format_fallback_reason(error_code, language.locale)
    )
    return answer, citations, True, fallback_reason


def _build_range_excerpt(doc: StoredDocument, start_page: int, end_page: int) -> str:
    pages = [(p, txt) for p, txt in _page_texts(doc) if start_page <= p <= end_page]
    if not pages:
        return ""
    per_page_budget = max(200, (MAX_PACK_EXCERPT_CHARS // max(1, len(pages))) - 18)
    blocks: list[str] = []
    total_len = 0
    for p_num, text in pages:
        snippet = text[:per_page_budget].strip()
        if not snippet:
            continue
        block = f"[Page {p_num}]\n{snippet}"
        added = len(block) + (2 if blocks else 0)
        if total_len + added > MAX_PACK_EXCERPT_CHARS:
            rem = MAX_PACK_EXCERPT_CHARS - total_len - (2 if blocks else 0)
            if rem > 48:
                blocks.append(block[:rem])
            break
        blocks.append(block)
        total_len += added
    return "\n\n".join(blocks)[:MAX_PACK_EXCERPT_CHARS]


def _shuffle_quiz_options(options: list[str], answer_idx: int) -> tuple[list[str], int]:
    """Randomly permute quiz options while preserving the exact correct answer index."""
    tagged = [(opt, idx == answer_idx) for idx, opt in enumerate(options)]
    random.shuffle(tagged)
    new_options = [opt for opt, _ in tagged]
    new_idx = next(idx for idx, (_, is_correct) in enumerate(tagged) if is_correct)
    return new_options, new_idx


def _fallback_study_pack_content(
    doc: StoredDocument,
    *,
    start_page: int,
    end_page: int,
    language: StudyLanguage,
    pdf_path: Path,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    scoped_chunks = [
        c for c in doc.chunks if start_page <= c["page_number"] <= end_page and c["content"].strip()
    ]
    bullets = []
    flashcards = []
    selected_chunks = scoped_chunks[:4]
    if selected_chunks:
        with pymupdf.open(str(pdf_path)) as pdf_doc:
            for idx, ch in enumerate(selected_chunks):
                words = " ".join(ch["content"].split()).split()
                snippet = " ".join(words[: min(10, len(words))])
                cit = locate_citation(
                    pdf_path,
                    ch["page_number"],
                    snippet,
                    citation_id=f"fc_{idx + 1}",
                    pdf_doc=pdf_doc,
                )
                page = ch["page_number"]
                excerpt = " ".join(words[:24]) + ("…" if len(words) > 24 else "")
                bullets.append(f"- **{language.page.format(page=page)}:** {excerpt}")
                flashcards.append(
                    {
                        "q": language.flashcard_question.format(page=page),
                        "a": " ".join(words[:22]) + ("..." if len(words) > 22 else ""),
                        "page": ch["page_number"],
                        "citation": cit,
                    }
                )

    summary_md = f"## {language.summary} ({start_page}–{end_page})\n\n" + (
        "\n".join(bullets) if bullets else language.no_text
    )
    quizzes = []
    if flashcards:
        first_card = flashcards[0]
        page = first_card["page"]
        other_page = page + 1 if page < doc.page_count else page - 1
        options = [language.page.format(page=page)]
        if other_page > 0:
            options.append(language.page.format(page=other_page))
        options.extend([language.appendix_only, language.not_covered])
        quizzes.append(
            {
                "question": language.quiz_question.format(quote=first_card["citation"]["quote"]),
                "options": options,
                "answer_idx": 0,
                "explanation": language.explanation.format(page=page),
                "page": page,
                "citation": first_card["citation"],
            }
        )
    return summary_md, flashcards, quizzes


def generate_study_pack_content(
    doc: StoredDocument,
    *,
    start_page: int,
    end_page: int,
    language: StudyLanguage,
    pdf_path: Path,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]], bool]:
    """
    Generate summary_md, 4-6 flashcards, and 4-5 shuffled-option quizzes via Gemini when api_key is set.
    Falls back cleanly to the deterministic Stage-1 builder when api_key is absent or Gemini fails.
    Returns (summary_md, flashcards, quizzes, ai_fallback).
    """
    if api_key:
        excerpt = _build_range_excerpt(doc, start_page, end_page)
        if excerpt:
            prompt = build_study_pack_prompt(
                title=doc.title,
                start_page=start_page,
                end_page=end_page,
                locale=language.locale,
                excerpt=excerpt,
            )
            raw, used_fallback = call_gemini_text(
                api_key,
                model,
                prompt,
                json_mode=True,
                temperature=0.3,
                fallback_model=fallback_model,
                on_api_call=on_api_call,
            )
            if not used_fallback and raw:
                parsed = _parse_json_payload(raw)
                if isinstance(parsed, dict):
                    summary_md = str(parsed.get("summary_md") or "").strip()
                    visual_pages = {
                        int(ch.get("page_number") or 1)
                        for ch in (doc.chunks or [])
                        if bool(ch.get("has_visual"))
                    }

                    def clamp_in_range(val: Any) -> int:
                        num = _clamp_page(val, end_page)
                        return max(start_page, min(end_page, num))

                    flashcards: list[dict[str, Any]] = []
                    quizzes: list[dict[str, Any]] = []
                    with pymupdf.open(str(pdf_path)) as pdf_doc:
                        for raw_fc in (parsed.get("flashcards") or [])[:6]:
                            if not isinstance(raw_fc, dict):
                                continue
                            q = str(raw_fc.get("q") or "").strip()
                            a = str(raw_fc.get("a") or "").strip()
                            if not q or not a:
                                continue
                            page_num = clamp_in_range(raw_fc.get("page", start_page))
                            quote = " ".join(str(raw_fc.get("quote") or "").split())[:200]
                            cit = locate_citation(
                                pdf_path=pdf_path,
                                page_number=page_num,
                                quote=quote,
                                citation_id=f"fc_{len(flashcards) + 1}",
                                has_visual=page_num in visual_pages,
                                pdf_doc=pdf_doc,
                            )
                            flashcards.append({"q": q, "a": a, "page": page_num, "citation": cit})

                        for raw_q in (parsed.get("quizzes") or [])[:5]:
                            if not isinstance(raw_q, dict):
                                continue
                            q_text = str(raw_q.get("question") or "").strip()
                            raw_opts = raw_q.get("options")
                            if not q_text or not isinstance(raw_opts, list):
                                continue
                            options = [str(opt).strip() for opt in raw_opts if str(opt).strip()][:4]
                            if len(options) < 2:
                                continue
                            try:
                                ans_idx = int(raw_q.get("answer_idx", 0))
                            except (TypeError, ValueError):
                                ans_idx = 0
                            if not (0 <= ans_idx < len(options)):
                                ans_idx = 0
                            shuffled_opts, shuffled_idx = _shuffle_quiz_options(options, ans_idx)
                            page_num = clamp_in_range(raw_q.get("page", start_page))
                            quote = " ".join(str(raw_q.get("quote") or "").split())[:200]
                            explanation = (
                                str(raw_q.get("explanation") or "").strip()
                                or language.explanation.format(page=page_num)
                            )
                            cit = locate_citation(
                                pdf_path=pdf_path,
                                page_number=page_num,
                                quote=quote,
                                citation_id=f"qz_{len(quizzes) + 1}",
                                has_visual=page_num in visual_pages,
                                pdf_doc=pdf_doc,
                            )
                            quizzes.append(
                                {
                                    "question": q_text,
                                    "options": shuffled_opts,
                                    "answer_idx": shuffled_idx,
                                    "explanation": explanation,
                                    "page": page_num,
                                    "citation": cit,
                                }
                            )

                    if summary_md and flashcards and quizzes:
                        return summary_md, flashcards, quizzes, False

                logger.warning(
                    "Gemini model '%s' returned unusable Study Pack JSON; using deterministic fallback.",
                    model,
                )

    summary_md, flashcards, quizzes = _fallback_study_pack_content(
        doc,
        start_page=start_page,
        end_page=end_page,
        language=language,
        pdf_path=pdf_path,
    )
    return summary_md, flashcards, quizzes, True
