from __future__ import annotations

import logging
import random
import re
import unicodedata
from collections.abc import Callable
from pathlib import Path
from typing import Any, Literal

import pymupdf

from app.parser.pdf_parser import normalize_search_text
from app.retrieval.highlighter import locate_citation
from app.services.insights import (
    MAX_CHILDREN_PER_NODE,
    MAX_TREE_DEPTH,
    _clamp_page,
    _extract_sentences,
    _page_heading,
    _page_texts,
    _parse_json_payload,
    build_range_excerpt,
    call_gemini_text,
    call_gemini_text_with_reason,
    format_fallback_reason,
    rescue_chat_answer_text,
)
from app.storage.repository import StoredDocument
from app.study_tools.localization import StudyLanguage, VIETNAMESE_SAMPLE_QUERIES
from app.study_tools.prompts import (
    build_chat_system_prompt,
    build_folder_chat_system_prompt,
    build_folder_mindmap_prompt,
    build_folder_study_pack_prompt,
    build_folder_summary_prompt,
    build_study_coach_prompt,
    build_study_pack_prompt,
)

logger = logging.getLogger(__name__)

ADAPTIVE_FULL_CONTEXT_TOKENS = 30_000
MAX_CHAT_FULL_CHARS = 96_000
MAX_CHAT_FILTERED_CHARS = 32_000
MAX_PACK_EXCERPT_CHARS = 36_000
MAX_FOLDER_CHAT_DOCS = 8
MAX_FOLDER_CHAT_CHARS = 32_000
MAX_FOLDER_CHAT_HISTORY = 6
MIN_FOLDER_STUDY_DOCS = 2
MAX_FOLDER_STUDY_DOCS = 8
MAX_FOLDER_STUDY_CHARS = 32_000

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
        ref_pages = _extract_referenced_pages(question, max(1, int(doc.page_count or 1)))
        for target_page in ref_pages:
            page_chunks = [
                ch
                for ch in (doc.chunks or [])
                if int(ch.get("page_number") or 0) == target_page
            ]
            if not page_chunks:
                continue
            combined_text = " ".join(
                " ".join(str(ch.get("content") or ch.get("vision_summary") or "").split())
                for ch in page_chunks
            ).strip()
            has_visual = any(bool(ch.get("has_visual", False)) for ch in page_chunks)
            if not combined_text and not has_visual:
                continue
            words = combined_text.split()
            quote = " ".join(words[: min(10, len(words))]) if words else ""
            citation = locate_citation(
                pdf_path=pdf_path,
                page_number=target_page,
                quote=quote,
                citation_id="cit_1",
                has_visual=has_visual,
            )
            page_ref = f"[{language.citation_prefix} {target_page}]"
            if words:
                excerpt = " ".join(words[:40]) + ("…" if len(words) > 40 else "")
            else:
                excerpt = (
                    "Trang này chủ yếu chứa hình ảnh hoặc biểu đồ."
                    if language.locale == "vi"
                    else "This page primarily contains visual slides or diagrams."
                )
            answer = language.fallback_reply.format(
                title=doc.title,
                citation=page_ref,
                excerpt=excerpt,
            )
            return answer, [citation]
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
            response_mime_type="application/json",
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
            else:
                answer_text = rescue_chat_answer_text(raw)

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


StudyPackTarget = Literal["flashcards", "questions", "both"]
QuestionType = Literal["single", "multiple", "short"]
ALL_QUESTION_TYPES: tuple[QuestionType, ...] = ("single", "multiple", "short")
MAX_FLASHCARD_COUNT = 20
MIN_FLASHCARD_COUNT = 5
MAX_QUESTION_COUNT = 15
MIN_QUESTION_COUNT = 5


def _normalize_question_types(raw: list[str] | None) -> list[QuestionType]:
    picked: list[QuestionType] = []
    for item in raw or ALL_QUESTION_TYPES:
        if item in ALL_QUESTION_TYPES and item not in picked:
            picked.append(item)  # type: ignore[arg-type]
    return picked or ["single"]


def normalize_short_answer(text: str) -> str:
    """Normalize a short-answer string: NFKC, lowercase, strip punctuation, collapse spaces."""
    nfkc = unicodedata.normalize("NFKC", str(text or "")).lower()
    cleaned = re.sub(r"[^\w\s]", " ", nfkc, flags=re.UNICODE)
    return " ".join(cleaned.split())


def _strip_diacritics(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text.replace("đ", "d").replace("Đ", "d"))
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def grade_short_answer(
    submitted: str,
    accepted_answers: list[str] | None,
    sample_answer: str = "",
) -> bool:
    """Deterministic zero-AI grader for short-answer questions (case/punctuation/accent tolerant)."""
    norm_user = normalize_short_answer(submitted)
    if not norm_user:
        return False
    fold_user = _strip_diacritics(norm_user)
    candidates = [a for a in (accepted_answers or []) if str(a or "").strip()]
    if sample_answer.strip():
        candidates.append(sample_answer.strip())
    for candidate in candidates:
        norm_cand = normalize_short_answer(candidate)
        if not norm_cand:
            continue
        if norm_user == norm_cand:
            return True
        if len(fold_user) >= 2 and fold_user == _strip_diacritics(norm_cand):
            return True
    return False


def grade_quiz_question(quiz: dict[str, Any], submitted: Any) -> bool:
    """Grade single-choice, multi-select, or short-answer question authoritatively without AI."""
    q_type = str(quiz.get("type") or "single")
    if q_type == "multiple":
        if not isinstance(submitted, list):
            return False
        expected = sorted({int(i) for i in (quiz.get("answer_indices") or []) if isinstance(i, int)})
        actual = sorted({int(i) for i in submitted if isinstance(i, int) and not isinstance(i, bool)})
        return bool(expected) and actual == expected
    if q_type == "short":
        if not isinstance(submitted, str):
            return False
        return grade_short_answer(
            submitted,
            quiz.get("accepted_answers") or [],
            str(quiz.get("sample_answer") or ""),
        )
    # Default: single-choice (backwards-compatible with legacy questions missing `type`)
    if isinstance(submitted, bool) or not isinstance(submitted, int):
        return False
    return submitted == int(quiz.get("answer_idx", -1))


def _shuffle_quiz_options(options: list[str], answer_idx: int) -> tuple[list[str], int]:
    """Randomly permute quiz options while preserving the exact correct answer index."""
    tagged = [(opt, idx == answer_idx) for idx, opt in enumerate(options)]
    random.shuffle(tagged)
    new_options = [opt for opt, _ in tagged]
    new_idx = next(idx for idx, (_, is_correct) in enumerate(tagged) if is_correct)
    return new_options, new_idx


def _shuffle_multiple_options(
    options: list[str],
    answer_indices: list[int],
) -> tuple[list[str], list[int]]:
    """Randomly permute multi-select options while preserving exact sorted correct indices."""
    correct_set = {i for i in answer_indices if 0 <= i < len(options)}
    tagged = [(opt, idx in correct_set) for idx, opt in enumerate(options)]
    random.shuffle(tagged)
    new_options = [opt for opt, _ in tagged]
    new_indices = [idx for idx, (_, is_correct) in enumerate(tagged) if is_correct]
    return new_options, new_indices


def _parse_quiz_item(
    raw_q: dict[str, Any],
    *,
    allowed_types: list[QuestionType],
    default_explanation: str,
) -> dict[str, Any] | None:
    """Parse & normalize a single/multiple/short quiz question from Gemini JSON."""
    q_text = str(raw_q.get("question") or "").strip()
    if not q_text:
        return None
    explanation = str(raw_q.get("explanation") or "").strip() or default_explanation
    raw_type = str(raw_q.get("type") or "").strip().lower()
    if raw_type not in ALL_QUESTION_TYPES:
        if isinstance(raw_q.get("answer_indices"), list):
            raw_type = "multiple"
        elif raw_q.get("sample_answer") or raw_q.get("accepted_answers"):
            raw_type = "short"
        else:
            raw_type = "single"
    if raw_type not in allowed_types:
        # Still accept valid single if only fallback matches; otherwise skip disallowed type
        if len(allowed_types) == 1 and raw_type != allowed_types[0]:
            return None

    if raw_type == "short":
        sample_answer = str(raw_q.get("sample_answer") or raw_q.get("answer") or "").strip()
        raw_accepted = raw_q.get("accepted_answers")
        accepted: list[str] = []
        if isinstance(raw_accepted, list):
            for item in raw_accepted[:6]:
                cleaned = str(item or "").strip()
                if cleaned and cleaned not in accepted:
                    accepted.append(cleaned)
        if not sample_answer and accepted:
            sample_answer = accepted[0]
        if not sample_answer:
            return None
        if not accepted:
            accepted = [sample_answer]
        return {
            "type": "short",
            "question": q_text,
            "sample_answer": sample_answer,
            "accepted_answers": accepted[:4],
            "explanation": explanation,
        }

    raw_opts = raw_q.get("options")
    if not isinstance(raw_opts, list):
        return None
    max_opts = 5 if raw_type == "multiple" else 4
    options = [str(opt).strip() for opt in raw_opts if str(opt).strip()][:max_opts]
    if len(options) < 2:
        return None

    if raw_type == "multiple":
        raw_indices = raw_q.get("answer_indices")
        valid_indices: list[int] = []
        if isinstance(raw_indices, list):
            for item in raw_indices:
                try:
                    idx_val = int(item)
                except (TypeError, ValueError):
                    continue
                if 0 <= idx_val < len(options) and idx_val not in valid_indices:
                    valid_indices.append(idx_val)
        if len(valid_indices) < 2:
            # Ensure at least 2 correct choices for multiple-select
            if len(options) >= 2:
                valid_indices = sorted(set(valid_indices + [0, 1]))[:2]
            else:
                return None
        shuffled_opts, shuffled_indices = _shuffle_multiple_options(options, valid_indices)
        return {
            "type": "multiple",
            "question": q_text,
            "options": shuffled_opts,
            "answer_indices": shuffled_indices,
            "explanation": explanation,
        }

    # Single choice
    try:
        ans_idx = int(raw_q.get("answer_idx", 0))
    except (TypeError, ValueError):
        ans_idx = 0
    if not (0 <= ans_idx < len(options)):
        ans_idx = 0
    shuffled_opts, shuffled_idx = _shuffle_quiz_options(options, ans_idx)
    return {
        "type": "single",
        "question": q_text,
        "options": shuffled_opts,
        "answer_idx": shuffled_idx,
        "explanation": explanation,
    }


def _fallback_study_pack_content(
    doc: StoredDocument,
    *,
    start_page: int,
    end_page: int,
    language: StudyLanguage,
    pdf_path: Path,
    target: StudyPackTarget = "both",
    flashcard_count: int = 10,
    question_count: int = 10,
    question_types: list[QuestionType] | None = None,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    active_types = _normalize_question_types(question_types)
    need_cards = target in {"flashcards", "both"}
    need_questions = target in {"questions", "both"}
    is_vi = language.locale == "vi"

    scoped_chunks = [
        c for c in doc.chunks if start_page <= c["page_number"] <= end_page and c["content"].strip()
    ]
    bullets: list[str] = []
    flashcards: list[dict[str, Any]] = []
    quizzes: list[dict[str, Any]] = []

    card_cap = max(1, min(MAX_FLASHCARD_COUNT, flashcard_count))
    quiz_cap = max(1, min(MAX_QUESTION_COUNT, question_count))
    needed_chunks = max(card_cap if need_cards else 0, quiz_cap if need_questions else 0, 4)
    selected_chunks = scoped_chunks[:needed_chunks]

    chunk_meta: list[tuple[int, list[str], dict[str, Any]]] = []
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
                    has_visual=bool(ch.get("has_visual", False)),
                    pdf_doc=pdf_doc,
                )
                page = ch["page_number"]
                if idx < 6:
                    excerpt = " ".join(words[:24]) + ("…" if len(words) > 24 else "")
                    bullets.append(f"- **{language.page.format(page=page)}:** {excerpt}")
                chunk_meta.append((page, words, cit))

    if need_cards:
        for page, words, cit in chunk_meta[:card_cap]:
            flashcards.append(
                {
                    "q": language.flashcard_question.format(page=page),
                    "a": " ".join(words[:22]) + ("..." if len(words) > 22 else ""),
                    "page": page,
                    "citation": cit,
                }
            )

    summary_md = f"## {language.summary} ({start_page}–{end_page})\n\n" + (
        "\n".join(bullets) if bullets else language.no_text
    )

    if need_questions and chunk_meta:
        # Keep 1 question when single chunk, scale cleanly up to min(len(chunk_meta), quiz_cap)
        q_total = min(len(chunk_meta), quiz_cap)
        for idx in range(q_total):
            page, words, cit = chunk_meta[idx]
            q_type = active_types[idx % len(active_types)]
            key_phrase = " ".join(words[: min(4, len(words))]).strip(".,;:!?") or f"Page {page}"
            if q_type == "multiple":
                opts = [
                    " ".join(words[: min(8, len(words))]),
                    f"{language.page.format(page=page)}: {key_phrase}",
                    language.appendix_only,
                    language.not_covered,
                ]
                shuffled_opts, shuffled_indices = _shuffle_multiple_options(opts, [0, 1])
                quizzes.append(
                    {
                        "type": "multiple",
                        "question": (
                            f"Những nhận định nào sau đây khớp với nội dung ở trang {page}?"
                            if is_vi
                            else f"Which statements accurately match the content on page {page}?"
                        ),
                        "options": shuffled_opts,
                        "answer_indices": shuffled_indices,
                        "explanation": language.explanation.format(page=page),
                        "page": page,
                        "citation": {**cit, "id": f"qz_{idx + 1}"},
                    }
                )
            elif q_type == "short":
                short_kw = " ".join(words[: min(3, len(words))]).strip(".,;:!?") or key_phrase
                quizzes.append(
                    {
                        "type": "short",
                        "question": (
                            f"Từ khóa hoặc cụm mở đầu trọng tâm được nhắc ở trang {page} là gì?"
                            if is_vi
                            else f"What key term or opening concept is introduced on page {page}?"
                        ),
                        "sample_answer": key_phrase,
                        "accepted_answers": list(dict.fromkeys([key_phrase, short_kw])),
                        "explanation": language.explanation.format(page=page),
                        "page": page,
                        "citation": {**cit, "id": f"qz_{idx + 1}"},
                    }
                )
            else:
                other_page = page + 1 if page < doc.page_count else page - 1
                options = [language.page.format(page=page)]
                if other_page > 0:
                    options.append(language.page.format(page=other_page))
                options.extend([language.appendix_only, language.not_covered])
                quizzes.append(
                    {
                        "type": "single",
                        "question": language.quiz_question.format(quote=cit["quote"]),
                        "options": options,
                        "answer_idx": 0,
                        "explanation": language.explanation.format(page=page),
                        "page": page,
                        "citation": {**cit, "id": f"qz_{idx + 1}"},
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
    target: StudyPackTarget = "both",
    flashcard_count: int = 10,
    question_count: int = 10,
    question_types: list[QuestionType] | None = None,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]], bool]:
    """
    Generate summary_md, flashcards (up to 20), and 3-type review questions (up to 15) via Gemini.
    Supports independent generation via `target="flashcards" | "questions" | "both"`.
    Falls back cleanly to the deterministic offline builder when api_key is absent or Gemini fails.
    Returns (summary_md, flashcards, quizzes, ai_fallback).
    """
    active_types = _normalize_question_types(question_types)
    need_cards = target in {"flashcards", "both"}
    need_questions = target in {"questions", "both"}
    card_cap = max(MIN_FLASHCARD_COUNT, min(MAX_FLASHCARD_COUNT, int(flashcard_count)))
    quiz_cap = max(MIN_QUESTION_COUNT, min(MAX_QUESTION_COUNT, int(question_count)))

    if api_key:
        excerpt = build_range_excerpt(
            doc,
            start_page,
            end_page,
            max_chars=MAX_PACK_EXCERPT_CHARS,
            min_per_page=200,
        )
        if excerpt:
            prompt = build_study_pack_prompt(
                title=doc.title,
                start_page=start_page,
                end_page=end_page,
                locale=language.locale,
                excerpt=excerpt,
                target=target,
                flashcard_count=card_cap,
                question_count=quiz_cap,
                question_types=list(active_types),
            )
            raw, used_fallback = call_gemini_text(
                api_key,
                model,
                prompt,
                json_mode=True,
                response_mime_type="application/json",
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
                        if need_cards:
                            for raw_fc in (parsed.get("flashcards") or [])[:card_cap]:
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

                        if need_questions:
                            for raw_q in (parsed.get("quizzes") or [])[:quiz_cap]:
                                if not isinstance(raw_q, dict):
                                    continue
                                page_num = clamp_in_range(raw_q.get("page", start_page))
                                item = _parse_quiz_item(
                                    raw_q,
                                    allowed_types=active_types,
                                    default_explanation=language.explanation.format(page=page_num),
                                )
                                if not item:
                                    continue
                                quote = " ".join(str(raw_q.get("quote") or "").split())[:200]
                                cit = locate_citation(
                                    pdf_path=pdf_path,
                                    page_number=page_num,
                                    quote=quote,
                                    citation_id=f"qz_{len(quizzes) + 1}",
                                    has_visual=page_num in visual_pages,
                                    pdf_doc=pdf_doc,
                                )
                                quizzes.append({**item, "page": page_num, "citation": cit})

                    cards_ok = (not need_cards) or bool(flashcards)
                    quizzes_ok = (not need_questions) or bool(quizzes)
                    if cards_ok and quizzes_ok:
                        if not summary_md:
                            summary_md = f"## {language.summary} ({start_page}–{end_page})"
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
        target=target,
        flashcard_count=card_cap,
        question_count=quiz_cap,
        question_types=active_types,
    )
    return summary_md, flashcards, quizzes, True


def _chunk_body_text(chunk: dict[str, Any]) -> str:
    body = " ".join(str(chunk.get("content") or "").split())
    vision = " ".join(str(chunk.get("vision_summary") or "").split())
    if body and vision:
        return f"{body} {vision}"
    if body:
        return body
    if vision:
        return vision
    if bool(chunk.get("has_visual")):
        return "[Visual slide / diagram with minimal extractable text]"
    return ""


def _chunk_search_terms(chunk: dict[str, Any]) -> set[str]:
    raw = str(chunk.get("search_text") or "")
    if not raw.strip():
        raw = normalize_search_text(_chunk_body_text(chunk))
    return set(re.findall(r"\w{2,}", raw))


def build_adaptive_folder_context(
    docs: list[StoredDocument],
    question: str,
    *,
    locale: str = "en",
    api_key: str = "",
    model: str = "",
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> str:
    """
    Adaptive Multi-Doc Context across up to 8 folder documents (strictly <= 32,000 chars, 0 PDF file opens).
    Guarantees at least one representative chunk per selected document, then packs highest-relevance chunks.
    """
    if not docs:
        return ""

    page_prefix = "tr." if locale == "vi" else "p."
    q_terms = set(re.findall(r"\w{2,}", normalize_search_text(question)))

    # Collect per-document chunk candidates with search terms
    doc_candidates: list[list[tuple[int, int, str, set[str]]]] = []
    best_overlap = 0
    total_raw_chars = 0
    for doc in docs:
        items: list[tuple[int, int, str, set[str]]] = []
        for ch in doc.chunks or []:
            body = _chunk_body_text(ch)
            if not body:
                continue
            page_num = max(1, int(ch.get("page_number") or 1))
            chunk_idx = int(ch.get("chunk_index") or 0)
            terms = _chunk_search_terms(ch)
            overlap = len(q_terms & terms)
            if overlap > best_overlap:
                best_overlap = overlap
            total_raw_chars += len(body) + 64
            items.append((page_num, chunk_idx, body, terms))
        doc_candidates.append(items)

    # Cross-lingual keyword expansion ONLY when total text exceeds the 32k char budget and overlap is weak
    if total_raw_chars > (MAX_FOLDER_CHAT_CHARS - 1200) and best_overlap < 2 and api_key and model:
        expanded = _expand_cross_lingual_terms(
            question,
            api_key=api_key,
            model=model,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        if expanded:
            q_terms = q_terms | expanded

    # Build compact index header so Gemini knows all selected documents
    index_lines = ["SELECTED DOCUMENTS:"]
    for idx, doc in enumerate(docs, start=1):
        title = " ".join(str(doc.title or f"Document {idx}").split())[:100]
        index_lines.append(f"- [DOC_{idx}] {title} ({max(1, int(doc.page_count or 1))} pages)")
    header_block = "\n".join(index_lines)

    # Score every chunk; guarantee 1 best representative chunk per document first
    representative: list[tuple[int, int, int, int, str]] = []  # (score, doc_idx, page, chunk_idx, body)
    extras: list[tuple[int, int, int, int, str]] = []

    for doc_idx, (doc, items) in enumerate(zip(docs, doc_candidates, strict=True), start=1):
        if not items:
            continue
        scored_items = [
            (len(q_terms & terms), page_num, chunk_idx, body)
            for page_num, chunk_idx, body, terms in items
        ]
        # Higher score first; tie-break by earlier page/chunk
        scored_items.sort(key=lambda item: (-item[0], item[1], item[2]))
        top_score, top_page, top_cidx, top_body = scored_items[0]
        representative.append((top_score, doc_idx, top_page, top_cidx, top_body))
        for score, page_num, chunk_idx, body in scored_items[1:]:
            extras.append((score, doc_idx, page_num, chunk_idx, body))

    extras.sort(key=lambda item: (-item[0], item[1], item[2], item[3]))

    # Fair per-chunk char cap so no single huge page starves other documents
    doc_count = max(1, len(docs))
    rep_budget_each = max(900, min(2800, (MAX_FOLDER_CHAT_CHARS - len(header_block) - 400) // doc_count))
    extra_budget_each = 1800

    chosen: list[tuple[int, int, int, str]] = []  # (doc_idx, page, chunk_idx, formatted_block)
    used_chars = len(header_block)

    def _try_add(doc_idx: int, page_num: int, chunk_idx: int, body: str, cap: int) -> bool:
        nonlocal used_chars
        doc_title = " ".join(str(docs[doc_idx - 1].title or f"Document {doc_idx}").split())[:80]
        tag = f"[DOC_{doc_idx} | {doc_title} | {page_prefix} {page_num}]\n"
        remaining = MAX_FOLDER_CHAT_CHARS - used_chars - 2 - len(tag)
        if remaining < 80:
            return False
        snippet = body[: min(cap, remaining)].strip()
        if not snippet:
            return False
        block = f"{tag}{snippet}"
        chosen.append((doc_idx, page_num, chunk_idx, block))
        used_chars += 2 + len(block)
        return True

    # Pass 1: 1 representative chunk from every selected document
    for _score, doc_idx, page_num, chunk_idx, body in representative:
        _try_add(doc_idx, page_num, chunk_idx, body, rep_budget_each)

    # Pass 2: Pack top-relevance chunks across all documents until 32,000-char cap
    for _score, doc_idx, page_num, chunk_idx, body in extras:
        if used_chars >= MAX_FOLDER_CHAT_CHARS - 160:
            break
        _try_add(doc_idx, page_num, chunk_idx, body, extra_budget_each)

    # Sort chosen blocks neatly by document order then page order for coherent reading by Gemini
    chosen.sort(key=lambda item: (item[0], item[1], item[2]))
    parts = [header_block] + [block for _, _, _, block in chosen]
    return "\n\n".join(parts)[:MAX_FOLDER_CHAT_CHARS]


def _fallback_folder_chat_reply(
    docs: list[StoredDocument],
    *,
    question: str,
    language: StudyLanguage,
) -> tuple[str, list[dict[str, Any]]]:
    q_terms = set(re.findall(r"\w{2,}", normalize_search_text(question)))
    scored: list[tuple[int, int, StoredDocument, dict[str, Any]]] = []
    for doc_idx, doc in enumerate(docs, start=1):
        for ch in doc.chunks or []:
            body = _chunk_body_text(ch)
            if not body:
                continue
            terms = _chunk_search_terms(ch)
            score = len(q_terms & terms)
            scored.append((score, doc_idx, doc, ch))

    scored.sort(key=lambda item: (-item[0], item[1], int(item[3].get("page_number") or 1)))
    matches = [item for item in scored if item[0] > 0]
    if not matches:
        titles = ", ".join(doc.title for doc in docs[:3])
        return language.no_match.format(title=titles or "folder"), []

    # Pick up to 3 top matches preferring distinct documents first
    picked: list[tuple[int, int, StoredDocument, dict[str, Any]]] = []
    seen_docs: set[str] = set()
    for item in matches:
        if item[2].id not in seen_docs:
            picked.append(item)
            seen_docs.add(item[2].id)
            if len(picked) >= 3:
                break
    if len(picked) < 3:
        for item in matches:
            if item not in picked:
                picked.append(item)
                if len(picked) >= 3:
                    break

    citations: list[dict[str, Any]] = []
    lines: list[str] = []
    for idx, (_score, _doc_idx, doc, ch) in enumerate(picked, start=1):
        page_num = _clamp_page(ch.get("page_number"), max(1, int(doc.page_count or 1)))
        words = _chunk_body_text(ch).split()
        quote = " ".join(words[: min(12, len(words))])
        excerpt = " ".join(words[:28]) + ("…" if len(words) > 28 else "")
        citations.append(
            {
                "index": idx,
                "document_id": doc.id,
                "document_title": doc.title,
                "page": page_num,
                "quote": quote,
            }
        )
        lines.append(f"- **{doc.title}**: {excerpt} [{idx}]")

    header = (
        "Các đoạn liên quan từ tài liệu trong thư mục:"
        if language.locale == "vi"
        else "Relevant passages found across your folder documents:"
    )
    return f"{header}\n\n" + "\n".join(lines), citations


def generate_folder_chat_reply(
    *,
    folder_name: str,
    docs: list[StoredDocument],
    question: str,
    history: list[dict[str, str]] | None,
    language: StudyLanguage,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[str, list[dict[str, Any]], bool, str | None]:
    """
    Generate a multi-document Q&A reply across selected PDFs in a subject folder.
    Never opens PDF files on disk — relies exclusively on pre-extracted document_chunks.
    Returns (answer, citations, ai_fallback, fallback_reason).
    """
    error_code: str | None = "missing_api_key" if not api_key else None

    if api_key:
        context = build_adaptive_folder_context(
            docs,
            question,
            locale=language.locale,
            api_key=api_key,
            model=model,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        system_prompt = build_folder_chat_system_prompt(locale=language.locale)
        history_block = ""
        trimmed_history = (history or [])[-MAX_FOLDER_CHAT_HISTORY:]
        if trimmed_history:
            hist_lines = []
            for turn in trimmed_history:
                role = "Student" if turn.get("role") == "user" else "SylloKite"
                content = " ".join(str(turn.get("content") or "").split())[:500]
                if content:
                    hist_lines.append(f"{role}: {content}")
            if hist_lines:
                history_block = "RECENT CONVERSATION:\n" + "\n".join(hist_lines) + "\n\n"

        excerpt_section = (
            context
            if context.strip()
            else "[No extractable text available in the selected PDFs; answer from general knowledge if possible.]"
        )
        user_prompt = (
            f"SUBJECT FOLDER: {folder_name} ({len(docs)} selected documents)\n\n"
            f"DOCUMENT EXCERPTS:\n{excerpt_section}\n\n"
            f"{history_block}"
            f"STUDENT QUESTION:\n{question.strip()}"
        )
        raw, used_fallback, call_error_code = call_gemini_text_with_reason(
            api_key,
            model,
            user_prompt,
            json_mode=True,
            response_mime_type="application/json",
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
            else:
                answer_text = rescue_chat_answer_text(raw)

            if answer_text:
                doc_by_id = {doc.id: doc for doc in docs}
                citations: list[dict[str, Any]] = []
                seen_keys: set[tuple[str, int, str]] = set()
                for item in raw_cits[:6]:
                    if not isinstance(item, dict):
                        continue
                    target_doc: StoredDocument | None = None
                    raw_idx = item.get("doc_index")
                    if raw_idx is not None:
                        try:
                            idx_int = int(raw_idx)
                            if 1 <= idx_int <= len(docs):
                                target_doc = docs[idx_int - 1]
                        except (TypeError, ValueError):
                            target_doc = None
                    if target_doc is None and item.get("document_id"):
                        target_doc = doc_by_id.get(str(item["document_id"]))
                    if target_doc is None:
                        continue
                    page_num = _clamp_page(
                        item.get("page"),
                        max(1, int(target_doc.page_count or 1)),
                    )
                    quote = " ".join(str(item.get("quote") or "").split())[:220]
                    dedup_key = (target_doc.id, page_num, quote.lower())
                    if dedup_key in seen_keys:
                        continue
                    seen_keys.add(dedup_key)
                    citations.append(
                        {
                            "index": len(citations) + 1,
                            "document_id": target_doc.id,
                            "document_title": target_doc.title,
                            "page": page_num,
                            "quote": quote,
                        }
                    )
                return answer_text, citations, False, None

            error_code = "invalid_json"
            logger.warning(
                "Gemini model '%s' returned unusable folder chat JSON; using deterministic fallback.",
                model,
            )

    answer, citations = _fallback_folder_chat_reply(
        docs,
        question=question,
        language=language,
    )
    fallback_reason = format_fallback_reason(error_code, language.locale)
    return answer, citations, True, fallback_reason


def build_balanced_folder_excerpt(
    docs: list[StoredDocument],
    *,
    locale: str = "en",
    max_chars: int = MAX_FOLDER_STUDY_CHARS,
) -> tuple[str, str]:
    """
    Build an evenly distributed multi-document excerpt strictly from pre-extracted `document_chunks`
    (0 PDF file opens, <= 32,000 chars total) so every selected document is represented fairly.
    Returns (docs_index, excerpt).
    """
    if not docs:
        return "", ""

    page_prefix = "tr." if locale == "vi" else "p."
    index_lines = ["SELECTED DOCUMENTS:"]
    for idx, doc in enumerate(docs, start=1):
        title = " ".join(str(doc.title or f"Document {idx}").split())[:100]
        index_lines.append(f"- [DOC_{idx}] {title} ({max(1, int(doc.page_count or 1))} pages)")
    docs_index = "\n".join(index_lines)

    body_budget = max(1200, max_chars - len(docs_index) - 120)
    per_doc_budget = max(1000, body_budget // len(docs))

    blocks: list[str] = []
    used_total = 0

    for doc_idx, doc in enumerate(docs, start=1):
        doc_title = " ".join(str(doc.title or f"Document {doc_idx}").split())[:80]
        pages = _page_texts(doc)
        if not pages:
            continue
        # Sample evenly if a single document has many pages
        max_pages_for_doc = max(3, min(len(pages), 14))
        if len(pages) > max_pages_for_doc:
            step = len(pages) / max_pages_for_doc
            sampled = [pages[int(i * step)] for i in range(max_pages_for_doc)]
        else:
            sampled = pages

        per_page_cap = max(180, (per_doc_budget // max(1, len(sampled))) - 48)
        doc_used = 0
        for page_num, text in sampled:
            tag = f"[DOC_{doc_idx} | {doc_title} | {page_prefix} {page_num}]\n"
            remaining_total = body_budget - used_total - (2 if blocks else 0) - len(tag)
            remaining_doc = per_doc_budget - doc_used - len(tag)
            allowed = min(per_page_cap, remaining_total, remaining_doc)
            if allowed < 60:
                break
            snippet = " ".join(text.split())[:allowed].strip()
            if not snippet:
                continue
            block = f"{tag}{snippet}"
            blocks.append(block)
            added = len(block) + (2 if len(blocks) > 1 else 0)
            used_total += added
            doc_used += len(block) + 2
            if used_total >= body_budget - 80:
                break
        if used_total >= body_budget - 80:
            break

    return docs_index, "\n\n".join(blocks)[:body_budget]


def _resolve_doc_reference(
    raw_doc_index: Any,
    raw_doc_id: Any,
    docs: list[StoredDocument],
    doc_by_id: dict[str, StoredDocument],
) -> StoredDocument | None:
    if raw_doc_index is not None:
        try:
            idx_int = int(raw_doc_index)
            if 1 <= idx_int <= len(docs):
                return docs[idx_int - 1]
        except (TypeError, ValueError):
            pass
    if raw_doc_id:
        return doc_by_id.get(str(raw_doc_id))
    return None


def _fallback_folder_summary(
    folder_name: str,
    docs: list[StoredDocument],
    language: StudyLanguage,
) -> str:
    is_vi = language.locale == "vi"
    page_tag = "tr." if is_vi else "p."
    heading = (
        f"## Tóm tắt tổng hợp: {folder_name} ({len(docs)} tài liệu)"
        if is_vi
        else f"## Synthesized Summary: {folder_name} ({len(docs)} documents)"
    )
    sections: list[str] = [heading]
    for doc_idx, doc in enumerate(docs, start=1):
        pages = _page_texts(doc)
        sections.append(f"### {doc_idx}. {doc.title}")
        if not pages:
            sections.append(
                "- Tài liệu chưa có văn bản trích xuất được."
                if is_vi
                else "- No extractable text available in this document."
            )
            continue
        step = max(1, len(pages) // 3)
        picked = pages[::step][:3]
        for page_num, text in picked:
            title_line = _page_heading(text, page_num, language.locale)
            sentences = _extract_sentences(text, limit=1)
            detail = sentences[0] if sentences else title_line
            sections.append(f"- **{title_line}** [{doc_idx} · {page_tag} {page_num}]: {detail}")
    return "\n\n".join(sections)


def generate_folder_summary(
    *,
    folder_name: str,
    docs: list[StoredDocument],
    language: StudyLanguage,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[str, list[dict[str, Any]], bool, str | None]:
    """
    Generate a synthesized Markdown summary across 2..8 folder documents (0 PDF file opens).
    Returns (summary_md, sources, ai_fallback, fallback_reason).
    """
    sources = [
        {
            "index": idx,
            "document_id": doc.id,
            "document_title": doc.title,
        }
        for idx, doc in enumerate(docs, start=1)
    ]
    error_code: str | None = "missing_api_key" if not api_key else None

    if api_key:
        docs_index, excerpt = build_balanced_folder_excerpt(docs, locale=language.locale)
        if excerpt:
            prompt = build_folder_summary_prompt(
                folder_name=folder_name,
                docs_index=docs_index,
                excerpt=excerpt,
                locale=language.locale,
            )
            raw, used_fallback, call_error_code = call_gemini_text_with_reason(
                api_key,
                model,
                prompt,
                json_mode=False,
                temperature=0.3,
                fallback_model=fallback_model,
                on_api_call=on_api_call,
            )
            error_code = call_error_code
            if not used_fallback and raw:
                cleaned = re.sub(
                    r"^```(?:markdown|md)?\s*\n?", "", raw.strip(), flags=re.IGNORECASE
                )
                cleaned = re.sub(r"\n?```\s*$", "", cleaned).strip()
                if cleaned:
                    return cleaned, sources, False, None
                error_code = "empty_response"

    summary_md = _fallback_folder_summary(folder_name, docs, language)
    fallback_reason = format_fallback_reason(error_code, language.locale)
    return summary_md, sources, True, fallback_reason


def _normalize_folder_mindmap(
    raw: Any,
    fallback_title: str,
    docs: list[StoredDocument],
    doc_by_id: dict[str, StoredDocument],
    *,
    _depth: int = 0,
) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    if _depth == 0 and "root" in raw and isinstance(raw["root"], dict):
        raw = raw["root"]
    elif _depth == 0 and "mindmap" in raw and isinstance(raw["mindmap"], dict):
        raw = raw["mindmap"]

    raw_label = str(raw.get("label") or raw.get("title") or "").strip()
    if not raw_label:
        if _depth == 0:
            raw_label = fallback_title.strip() or "Workspace"
        else:
            return None
    label = " ".join(raw_label.split())[:120]

    target_doc = _resolve_doc_reference(
        raw.get("doc_index"),
        raw.get("document_id"),
        docs,
        doc_by_id,
    )
    page: int | None = None
    document_id: str | None = None
    document_title: str | None = None
    if target_doc is not None:
        document_id = target_doc.id
        document_title = target_doc.title
        raw_page = raw.get("page")
        page = _clamp_page(raw_page if raw_page is not None else 1, max(1, int(target_doc.page_count or 1)))
    elif raw.get("page") is not None and _depth > 0:
        # Page without valid doc_index: attach to first doc only if sensible, else clear
        page = None

    children: list[dict[str, Any]] = []
    if _depth + 1 < MAX_TREE_DEPTH and isinstance(raw.get("children"), list):
        for child in raw["children"]:
            norm_child = _normalize_folder_mindmap(
                child,
                fallback_title,
                docs,
                doc_by_id,
                _depth=_depth + 1,
            )
            if norm_child is not None:
                children.append(norm_child)
            if len(children) >= MAX_CHILDREN_PER_NODE:
                break

    return {
        "label": label,
        "page": page,
        "document_id": document_id,
        "document_title": document_title,
        "children": children,
    }


def _fallback_folder_mindmap(
    folder_name: str,
    docs: list[StoredDocument],
    language: StudyLanguage,
) -> dict[str, Any]:
    branches: list[dict[str, Any]] = []
    for doc in docs[:MAX_FOLDER_STUDY_DOCS]:
        pages = _page_texts(doc)
        children: list[dict[str, Any]] = []
        if pages:
            step = max(1, len(pages) // 3)
            for page_num, text in pages[::step][:3]:
                children.append(
                    {
                        "label": _page_heading(text, page_num, language.locale)[:80],
                        "page": _clamp_page(page_num, max(1, int(doc.page_count or 1))),
                        "document_id": doc.id,
                        "document_title": doc.title,
                        "children": [],
                    }
                )
        branches.append(
            {
                "label": doc.title.strip()[:84],
                "page": 1,
                "document_id": doc.id,
                "document_title": doc.title,
                "children": children,
            }
        )
    return {
        "label": (folder_name or "Workspace").strip()[:100],
        "page": None,
        "document_id": None,
        "document_title": None,
        "children": branches,
    }


def generate_folder_mindmap(
    *,
    folder_name: str,
    docs: list[StoredDocument],
    language: StudyLanguage,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[dict[str, Any], bool, str | None]:
    """
    Generate a synthesized multi-document Mindmap tree with per-node document_id + page references.
    Returns (root, ai_fallback, fallback_reason).
    """
    error_code: str | None = "missing_api_key" if not api_key else None
    doc_by_id = {doc.id: doc for doc in docs}

    if api_key:
        docs_index, excerpt = build_balanced_folder_excerpt(docs, locale=language.locale)
        if excerpt:
            prompt = build_folder_mindmap_prompt(
                folder_name=folder_name,
                docs_index=docs_index,
                excerpt=excerpt,
                locale=language.locale,
            )
            raw, used_fallback, call_error_code = call_gemini_text_with_reason(
                api_key,
                model,
                prompt,
                json_mode=True,
                response_mime_type="application/json",
                temperature=0.25,
                fallback_model=fallback_model,
                on_api_call=on_api_call,
            )
            error_code = call_error_code
            if not used_fallback and raw:
                parsed = _parse_json_payload(raw)
                normalized = _normalize_folder_mindmap(parsed, folder_name, docs, doc_by_id)
                if normalized and normalized.get("children"):
                    return normalized, False, None
                error_code = "invalid_json"
                logger.warning(
                    "Gemini model '%s' returned unusable folder Mindmap JSON; using deterministic fallback.",
                    model,
                )

    root = _fallback_folder_mindmap(folder_name, docs, language)
    fallback_reason = format_fallback_reason(error_code, language.locale)
    return root, True, fallback_reason


def _fallback_folder_study_pack(
    folder_name: str,
    docs: list[StoredDocument],
    language: StudyLanguage,
    *,
    target: StudyPackTarget = "both",
    flashcard_count: int = 10,
    question_count: int = 10,
    question_types: list[QuestionType] | None = None,
) -> tuple[str, str, list[dict[str, Any]], list[dict[str, Any]]]:
    active_types = _normalize_question_types(question_types)
    need_cards = target in {"flashcards", "both"}
    need_questions = target in {"questions", "both"}
    card_cap = max(MIN_FLASHCARD_COUNT, min(MAX_FLASHCARD_COUNT, int(flashcard_count)))
    quiz_cap = max(MIN_QUESTION_COUNT, min(MAX_QUESTION_COUNT, int(question_count)))

    is_vi = language.locale == "vi"
    title = (
        f"Bộ ôn tập tổng hợp · {folder_name}"
        if is_vi
        else f"Synthesized Study Pack · {folder_name}"
    )
    summary = _fallback_folder_summary(folder_name, docs, language)

    flashcards: list[dict[str, Any]] = []
    candidate_pages: list[tuple[StoredDocument, int, str, str, list[str]]] = []
    for doc in docs:
        pages = _page_texts(doc)
        for page_num, text in pages[:5]:
            heading = _page_heading(text, page_num, language.locale)
            words = " ".join(text.split()).split()
            if not words:
                continue
            quote = " ".join(words[: min(12, len(words))])
            answer_snippet = " ".join(words[:28]) + ("…" if len(words) > 28 else "")
            candidate_pages.append((doc, page_num, heading, answer_snippet, words))
            if need_cards and len(flashcards) < card_cap:
                q_text = (
                    f'Nội dung trọng tâm của mục "{heading}" trong "{doc.title}" là gì?'
                    if is_vi
                    else f'What is the key idea of "{heading}" in "{doc.title}"?'
                )
                flashcards.append(
                    {
                        "q": q_text,
                        "a": answer_snippet,
                        "citation": {
                            "document_id": doc.id,
                            "document_title": doc.title,
                            "page": page_num,
                            "quote": quote,
                        },
                    }
                )

    quizzes: list[dict[str, Any]] = []
    if need_questions:
        doc_titles = [doc.title for doc in docs]
        for idx, (doc, page_num, heading, answer_snippet, words) in enumerate(candidate_pages[:quiz_cap]):
            q_type = active_types[idx % len(active_types)]
            citation = {
                "document_id": doc.id,
                "document_title": doc.title,
                "page": page_num,
                "quote": " ".join(words[: min(12, len(words))]),
            }
            explanation = (
                f'Nội dung "{heading}" nằm trong "{doc.title}" (tr. {page_num}): {answer_snippet}'
                if is_vi
                else f'"{heading}" appears in "{doc.title}" (p. {page_num}): {answer_snippet}'
            )
            if q_type == "multiple":
                other_title = next((t for t in doc_titles if t != doc.title), "Other PDF")
                opts = [
                    " ".join(words[: min(9, len(words))]),
                    f'{doc.title}: {heading}',
                    f'{other_title}: {language.appendix_only}',
                    language.not_covered,
                ]
                shuffled_opts, shuffled_indices = _shuffle_multiple_options(opts, [0, 1])
                quizzes.append(
                    {
                        "type": "multiple",
                        "question": (
                            f'Những ý nào sau đây phản ánh đúng nội dung của "{heading}"?'
                            if is_vi
                            else f'Which statements accurately describe "{heading}"?'
                        ),
                        "options": shuffled_opts,
                        "answer_indices": shuffled_indices,
                        "explanation": explanation,
                        "citation": citation,
                    }
                )
            elif q_type == "short":
                kw = " ".join(words[: min(3, len(words))]).strip(".,;:!?") or heading
                quizzes.append(
                    {
                        "type": "short",
                        "question": (
                            f'Từ khóa trọng tâm mở đầu mục "{heading}" trong "{doc.title}" là gì?'
                            if is_vi
                            else f'What core term opens "{heading}" in "{doc.title}"?'
                        ),
                        "sample_answer": kw,
                        "accepted_answers": list(dict.fromkeys([kw, heading[:48].strip()])),
                        "explanation": explanation,
                        "citation": citation,
                    }
                )
            else:
                distractors = [t for t in doc_titles if t != doc.title][:3]
                while len(distractors) < 3:
                    distractors.append(
                        f"Tài liệu bổ sung {len(distractors) + 1}"
                        if is_vi
                        else f"Supplementary lecture {len(distractors) + 1}"
                    )
                options = [doc.title, *distractors[:3]]
                shuffled_opts, shuffled_idx = _shuffle_quiz_options(options, 0)
                q_text = (
                    f'Chủ đề "{heading}" được trình bày trực tiếp trong tài liệu nào dưới đây?'
                    if is_vi
                    else f'Which selected document directly covers "{heading}"?'
                )
                quizzes.append(
                    {
                        "type": "single",
                        "question": q_text,
                        "options": shuffled_opts,
                        "answer_idx": shuffled_idx,
                        "explanation": explanation,
                        "citation": citation,
                    }
                )

    return title, summary, flashcards, quizzes


def generate_folder_study_pack(
    *,
    folder_name: str,
    docs: list[StoredDocument],
    language: StudyLanguage,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
    target: StudyPackTarget = "both",
    flashcard_count: int = 10,
    question_count: int = 10,
    question_types: list[QuestionType] | None = None,
) -> tuple[str, str, list[dict[str, Any]], list[dict[str, Any]], bool, str | None]:
    """
    Generate a flexible multi-document Study Pack (up to 20 flashcards, up to 15 3-type questions)
    strictly from document_chunks (0 pymupdf.open calls).
    Returns (title, summary, flashcards, quizzes, ai_fallback, fallback_reason).
    """
    active_types = _normalize_question_types(question_types)
    need_cards = target in {"flashcards", "both"}
    need_questions = target in {"questions", "both"}
    card_cap = max(MIN_FLASHCARD_COUNT, min(MAX_FLASHCARD_COUNT, int(flashcard_count)))
    quiz_cap = max(MIN_QUESTION_COUNT, min(MAX_QUESTION_COUNT, int(question_count)))

    error_code: str | None = "missing_api_key" if not api_key else None
    doc_by_id = {doc.id: doc for doc in docs}

    if api_key:
        docs_index, excerpt = build_balanced_folder_excerpt(docs, locale=language.locale)
        if excerpt:
            prompt = build_folder_study_pack_prompt(
                folder_name=folder_name,
                docs_index=docs_index,
                excerpt=excerpt,
                locale=language.locale,
                target=target,
                flashcard_count=card_cap,
                question_count=quiz_cap,
                question_types=list(active_types),
            )
            raw, used_fallback, call_error_code = call_gemini_text_with_reason(
                api_key,
                model,
                prompt,
                json_mode=True,
                response_mime_type="application/json",
                temperature=0.3,
                fallback_model=fallback_model,
                on_api_call=on_api_call,
            )
            error_code = call_error_code
            if not used_fallback and raw:
                parsed = _parse_json_payload(raw)
                if isinstance(parsed, dict):
                    is_vi = language.locale == "vi"
                    pack_title = str(parsed.get("title") or "").strip() or (
                        f"Bộ ôn tập tổng hợp · {folder_name}"
                        if is_vi
                        else f"Synthesized Study Pack · {folder_name}"
                    )
                    summary_md = str(
                        parsed.get("summary") or parsed.get("summary_md") or ""
                    ).strip()

                    flashcards: list[dict[str, Any]] = []
                    if need_cards:
                        for raw_fc in (parsed.get("flashcards") or [])[:card_cap]:
                            if not isinstance(raw_fc, dict):
                                continue
                            q = str(raw_fc.get("q") or "").strip()
                            a = str(raw_fc.get("a") or "").strip()
                            if not q or not a:
                                continue
                            target_doc = (
                                _resolve_doc_reference(
                                    raw_fc.get("doc_index"),
                                    raw_fc.get("document_id"),
                                    docs,
                                    doc_by_id,
                                )
                                or docs[0]
                            )
                            page_num = _clamp_page(
                                raw_fc.get("page", 1),
                                max(1, int(target_doc.page_count or 1)),
                            )
                            quote = " ".join(str(raw_fc.get("quote") or "").split())[:200]
                            flashcards.append(
                                {
                                    "q": q,
                                    "a": a,
                                    "citation": {
                                        "document_id": target_doc.id,
                                        "document_title": target_doc.title,
                                        "page": page_num,
                                        "quote": quote,
                                    },
                                }
                            )

                    quizzes: list[dict[str, Any]] = []
                    if need_questions:
                        for raw_q in (parsed.get("quizzes") or [])[:quiz_cap]:
                            if not isinstance(raw_q, dict):
                                continue
                            target_doc = (
                                _resolve_doc_reference(
                                    raw_q.get("doc_index"),
                                    raw_q.get("document_id"),
                                    docs,
                                    doc_by_id,
                                )
                                or docs[0]
                            )
                            page_num = _clamp_page(
                                raw_q.get("page", 1),
                                max(1, int(target_doc.page_count or 1)),
                            )
                            default_exp = (
                                f"Xem lại {target_doc.title} (tr. {page_num})."
                                if is_vi
                                else f"Review {target_doc.title} (p. {page_num})."
                            )
                            item = _parse_quiz_item(
                                raw_q,
                                allowed_types=active_types,
                                default_explanation=default_exp,
                            )
                            if not item:
                                continue
                            quote = " ".join(str(raw_q.get("quote") or "").split())[:200]
                            quizzes.append(
                                {
                                    **item,
                                    "citation": {
                                        "document_id": target_doc.id,
                                        "document_title": target_doc.title,
                                        "page": page_num,
                                        "quote": quote,
                                    },
                                }
                            )

                    cards_ok = (not need_cards) or bool(flashcards)
                    quizzes_ok = (not need_questions) or bool(quizzes)
                    if cards_ok and quizzes_ok:
                        if not summary_md:
                            summary_md = _fallback_folder_summary(folder_name, docs, language)
                        return pack_title, summary_md, flashcards, quizzes, False, None

                error_code = "invalid_json"
                logger.warning(
                    "Gemini model '%s' returned unusable folder Study Pack JSON; using deterministic fallback.",
                    model,
                )

    title, summary, flashcards, quizzes = _fallback_folder_study_pack(
        folder_name,
        docs,
        language,
        target=target,
        flashcard_count=card_cap,
        question_count=quiz_cap,
        question_types=active_types,
    )
    fallback_reason = format_fallback_reason(error_code, language.locale)
    return title, summary, flashcards, quizzes, True, fallback_reason


VALID_COACH_ACTIONS = {"review_cards", "retake_quiz", "focus_timer", "open_workspace"}


def _build_coach_metrics_text(
    *,
    history: dict[str, Any],
    folders: list[dict[str, Any]],
    focus_minutes_today: int,
    daily_goal_minutes: int,
    streak_days: int,
    focus_days_14d: int,
) -> str:
    attempts = [a for a in (history.get("quiz_attempts") or []) if int(a.get("total_questions") or 0) > 0]
    pcts = [round((int(a.get("score") or 0) / int(a.get("total_questions") or 1)) * 100) for a in attempts]
    avg_pct = round(sum(pcts) / len(pcts)) if pcts else None
    best_pct = max(pcts) if pcts else None

    fc_sum = history.get("flashcard_summary") or {}
    mastered = int(fc_sum.get("mastered") or 0)
    review = int(fc_sum.get("review") or 0)
    total_fc = mastered + review
    fc_pct = round((mastered / total_fc) * 100) if total_fc > 0 else None

    lines: list[str] = [
        f"Workspaces ({len(folders)}): " + (", ".join(str(f.get("name") or "")[:50] for f in folders[:8]) or "None"),
        f"Study packs: {len(history.get('study_packs') or [])} | Q&A sessions: {len(history.get('chat_sessions') or [])}",
        f"Pomodoro focus today: {focus_minutes_today}/{daily_goal_minutes} min | Streak: {streak_days} days | Active days (14d): {focus_days_14d}",
    ]
    if total_fc > 0:
        lines.append(f"Flashcards: {mastered} mastered, {review} need review ({fc_pct}% mastery)")
    else:
        lines.append("Flashcards: 0 tracked yet")

    if attempts:
        lines.append(f"Quizzes ({len(attempts)} attempts): avg {avg_pct}%, best {best_pct}%")
        lines.append("Recent quizzes (latest first):")
        for a in attempts[:8]:
            title = str((a.get("study_packs") or {}).get("title") or "Study pack")[:80]
            sc = int(a.get("score") or 0)
            tot = int(a.get("total_questions") or 1)
            pct = round((sc / tot) * 100)
            lines.append(f"  - {title}: {sc}/{tot} ({pct}%) on {str(a.get('completed_at') or '')[:10]}")
    else:
        lines.append("Quizzes: 0 attempts yet")

    review_cards = history.get("flashcards_to_review") or []
    if review_cards:
        lines.append("Top flashcards marked for review:")
        for card in review_cards[:6]:
            q_text = str(card.get("question") or "")[:90]
            pack_title = str(card.get("pack_title") or "")[:60]
            lines.append(f"  - [{pack_title}] {q_text}")

    return "\n".join(lines)[:4000]


def _fallback_study_coach_advice(
    *,
    history: dict[str, Any],
    folders: list[dict[str, Any]],
    focus_minutes_today: int,
    daily_goal_minutes: int,
    streak_days: int,
    locale: str,
) -> dict[str, Any]:
    is_vi = locale == "vi"
    attempts = [a for a in (history.get("quiz_attempts") or []) if int(a.get("total_questions") or 0) > 0]
    fc_sum = history.get("flashcard_summary") or {}
    mastered = int(fc_sum.get("mastered") or 0)
    review = int(fc_sum.get("review") or 0)
    total_fc = mastered + review
    review_cards = history.get("flashcards_to_review") or []
    packs = history.get("study_packs") or []

    weak_attempt = None
    lowest_pct = 101
    for a in attempts[:10]:
        pct = round((int(a.get("score") or 0) / int(a.get("total_questions") or 1)) * 100)
        if pct < lowest_pct:
            lowest_pct = pct
            weak_attempt = a

    strengths: list[str] = []
    if streak_days >= 2:
        strengths.append(
            f"Bạn đang giữ chuỗi {streak_days} ngày học liên tiếp rất đều đặn."
            if is_vi
            else f"You are maintaining a consistent {streak_days}-day study streak."
        )
    if mastered > 0:
        strengths.append(
            f"Đã nắm vững {mastered}/{total_fc} thẻ ghi nhớ."
            if is_vi
            else f"You have already mastered {mastered}/{total_fc} flashcards."
        )
    if attempts:
        best_pct = max(
            round((int(a.get("score") or 0) / int(a.get("total_questions") or 1)) * 100)
            for a in attempts
        )
        strengths.append(
            f"Điểm kiểm tra cao nhất đạt {best_pct}% sau {len(attempts)} lượt làm bài."
            if is_vi
            else f"Your highest quiz score reached {best_pct}% across {len(attempts)} attempts."
        )
    if not strengths:
        strengths.append(
            "Bạn đã sẵn sàng bắt đầu lộ trình ôn tập chủ động ngay trên SylloKite."
            if is_vi
            else "You are all set to build an active recall routine in SylloKite."
        )

    priorities: list[dict[str, str]] = []
    if review > 0:
        target_pack = str(review_cards[0].get("pack_title") or "") if review_cards else ""
        priorities.append(
            {
                "title": (
                    f"Ôn lại {review} thẻ ghi nhớ đang chờ"
                    if is_vi
                    else f"Review your {review} pending flashcards"
                ),
                "reason": (
                    "Lật lại các thẻ khó trước khi ngủ hoặc đầu buổi học giúp tăng tốc độ nhớ lâu rõ rệt."
                    if is_vi
                    else "Revisiting marked cards early strengthens long-term retention fastest."
                ),
                "action_type": "review_cards",
                "target_label": target_pack[:80],
            }
        )

    if weak_attempt is not None and lowest_pct < 75:
        weak_title = str((weak_attempt.get("study_packs") or {}).get("title") or "")[:80]
        priorities.append(
            {
                "title": (
                    f"Làm lại bài kiểm tra để kéo mốc {lowest_pct}% lên trên 75%"
                    if is_vi
                    else f"Retake the quiz to lift {lowest_pct}% above 75%"
                ),
                "reason": (
                    f"Kết quả gần nhất ở “{weak_title}” còn dưới ngưỡng vững 75%."
                    if is_vi
                    else f"Your recent score on “{weak_title}” is still below the 75% mastery mark."
                ),
                "action_type": "retake_quiz",
                "target_label": weak_title,
            }
        )

    if focus_minutes_today < daily_goal_minutes:
        rem = daily_goal_minutes - focus_minutes_today
        priorities.append(
            {
                "title": (
                    f"Hoàn thành thêm {rem} phút tập trung hôm nay"
                    if is_vi
                    else f"Log {rem} more focused minutes today"
                ),
                "reason": (
                    f"Bạn đã học {focus_minutes_today}/{daily_goal_minutes} phút theo mục tiêu ngày."
                    if is_vi
                    else f"You are at {focus_minutes_today}/{daily_goal_minutes} minutes toward today's goal."
                ),
                "action_type": "focus_timer",
                "target_label": "",
            }
        )

    if not priorities:
        ws_name = str(folders[0].get("name") or "")[:80] if folders else (str(packs[0].get("title") or "")[:80] if packs else "")
        priorities.append(
            {
                "title": (
                    "Mở Workspace và làm 1 lượt kiểm tra tính giờ 5 phút"
                    if is_vi
                    else "Open a Workspace and run a 5-minute timed check"
                ),
                "reason": (
                    "Kiểm tra ngắn giúp phát hiện nhanh lỗ hổng kiến thức mà đọc lướt thường bỏ sót."
                    if is_vi
                    else "A short timed check surfaces hidden gaps much faster than passive rereading."
                ),
                "action_type": "open_workspace",
                "target_label": ws_name,
            }
        )

    if weak_attempt is not None and lowest_pct < 75:
        headline = (
            f"Ưu tiên củng cố kiến thức để vượt mốc 75% (hiện {lowest_pct}%)"
            if is_vi
            else f"Focus on lifting your {lowest_pct}% topic above 75%"
        )
    elif review > 0:
        headline = (
            f"Dọn gọn {review} thẻ cần ôn để tăng độ chắc kiến thức"
            if is_vi
            else f"Clear your {review} review cards to lock in mastery"
        )
    else:
        headline = (
            "Giữ vững nhịp học đều và kiểm tra lại định kỳ"
            if is_vi
            else "Keep your study rhythm steady with quick recall checks"
        )

    summary = (
        f"Bạn hiện có {len(attempts)} lượt kiểm tra, {mastered}/{total_fc} thẻ đã nắm vững và {focus_minutes_today}/{daily_goal_minutes} phút tập trung hôm nay. "
        "Hãy ưu tiên xử lý các thẻ cần ôn và làm lại phần điểm thấp trước khi chuyển sang bài mới."
        if is_vi
        else f"You have {len(attempts)} quiz attempts, {mastered}/{total_fc} mastered flashcards, and {focus_minutes_today}/{daily_goal_minutes} focused minutes today. "
        "Focus on clearing pending review cards and reinforcing lower-scoring topics before moving ahead."
    )
    study_tip = (
        "Áp dụng 1 phiên Pomodoro 25 phút: 15 phút ôn thẻ + 10 phút làm kiểm tra tính giờ không nhìn tài liệu."
        if is_vi
        else "Try one 25-minute Pomodoro block: 15 minutes reviewing marked cards, then 10 minutes in timed exam mode without notes."
    )

    return {
        "headline": headline,
        "summary": summary,
        "strengths": strengths[:3],
        "priorities": priorities[:3],
        "study_tip": study_tip,
    }


def generate_study_coach_advice(
    *,
    history: dict[str, Any],
    folders: list[dict[str, Any]],
    focus_minutes_today: int,
    daily_goal_minutes: int,
    streak_days: int,
    focus_days_14d: int,
    language: StudyLanguage,
    api_key: str,
    model: str,
    fallback_model: str = "",
    on_api_call: Callable[[], None] | None = None,
) -> tuple[dict[str, Any], bool, str | None]:
    error_code: str | None = None
    if api_key:
        metrics_text = _build_coach_metrics_text(
            history=history,
            folders=folders,
            focus_minutes_today=focus_minutes_today,
            daily_goal_minutes=daily_goal_minutes,
            streak_days=streak_days,
            focus_days_14d=focus_days_14d,
        )
        prompt = build_study_coach_prompt(progress_summary=metrics_text, locale=language.locale)
        raw, used_fallback, call_error_code = call_gemini_text_with_reason(
            api_key,
            model,
            prompt,
            json_mode=True,
            response_mime_type="application/json",
            temperature=0.35,
            fallback_model=fallback_model,
            on_api_call=on_api_call,
        )
        error_code = call_error_code
        if not used_fallback and raw:
            parsed = _parse_json_payload(raw)
            if isinstance(parsed, dict):
                headline = str(parsed.get("headline") or "").strip()[:160]
                summary = str(parsed.get("summary") or "").strip()[:600]
                strengths = [
                    str(item).strip()[:180]
                    for item in (parsed.get("strengths") or [])
                    if isinstance(item, str) and item.strip()
                ][:3]
                priorities: list[dict[str, str]] = []
                for raw_p in (parsed.get("priorities") or [])[:3]:
                    if not isinstance(raw_p, dict):
                        continue
                    p_title = str(raw_p.get("title") or "").strip()[:160]
                    p_reason = str(raw_p.get("reason") or "").strip()[:260]
                    if not p_title:
                        continue
                    action_type = str(raw_p.get("action_type") or "open_workspace").strip()
                    if action_type not in VALID_COACH_ACTIONS:
                        action_type = "open_workspace"
                    priorities.append(
                        {
                            "title": p_title,
                            "reason": p_reason,
                            "action_type": action_type,
                            "target_label": str(raw_p.get("target_label") or "").strip()[:100],
                        }
                    )
                study_tip = str(parsed.get("study_tip") or "").strip()[:280]
                if headline and summary and priorities:
                    return (
                        {
                            "headline": headline,
                            "summary": summary,
                            "strengths": strengths,
                            "priorities": priorities,
                            "study_tip": study_tip,
                        },
                        False,
                        None,
                    )
            error_code = "invalid_json"
            logger.warning(
                "Gemini model '%s' returned unusable Study Coach JSON; using rule-based fallback.",
                model,
            )

    fallback_data = _fallback_study_coach_advice(
        history=history,
        folders=folders,
        focus_minutes_today=focus_minutes_today,
        daily_goal_minutes=daily_goal_minutes,
        streak_days=streak_days,
        locale=language.locale,
    )
    fallback_reason = format_fallback_reason(error_code, language.locale)
    return fallback_data, True, fallback_reason
