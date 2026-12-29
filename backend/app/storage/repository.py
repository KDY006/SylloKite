from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pymupdf

from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import ParsedDocument, parse_pdf_bytes
from app.retrieval.highlighter import locate_citation

SAMPLE_DOC_ID = "00000000-0000-4000-8000-000000000101"
SAMPLE_PACK_ID = "00000000-0000-4000-8000-000000000201"
ASSETS_DIR = Path(__file__).resolve().parents[2] / "assets"


@dataclass
class StoredDocument:
    id: str
    sha256: str
    title: str
    page_count: int
    token_estimate: int
    toc_json: list[dict[str, Any]]
    storage_path: str
    is_scanned_like: bool
    is_sample: bool
    status: str
    chunks: list[dict[str, Any]]
    created_at: str
    last_accessed_at: str
    user_id: str | None = None
    is_seed_protected: bool = False
    folder_id: str | None = None


@dataclass
class StoredStudyPack:
    id: str
    document_id: str
    title: str
    start_page: int
    end_page: int
    summary_md: str
    flashcards: list[dict[str, Any]]
    quizzes: list[dict[str, Any]]
    is_public: bool
    edit_token: str
    view_count: int
    created_at: str
    locale: str = "en"
    user_id: str | None = None


@dataclass
class WalkingSkeletonRepository:
    """
    Stage 1 repository keeping local state + LRU PDF cache in sync while
    preserving exact Supabase schema contracts for Stage 2/3 cloud wiring.
    """

    pdf_cache: PdfLruCache
    documents: dict[str, StoredDocument] = field(default_factory=dict)
    sha256_index: dict[str, str] = field(default_factory=dict)
    study_packs: dict[str, StoredStudyPack] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self._seed_sample_deck()

    def _now_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def _seed_sample_deck(self) -> None:
        sample_pdf = ASSETS_DIR / "sample-lecture.pdf"
        if not sample_pdf.exists():
            return

        pdf_bytes = sample_pdf.read_bytes()
        parsed: ParsedDocument = parse_pdf_bytes(pdf_bytes, "sample-lecture.pdf")
        cached_path = self.pdf_cache.put(parsed.sha256, pdf_bytes)
        now = self._now_iso()

        chunks = [
            {
                "page_number": c.page_number,
                "chunk_index": c.chunk_index,
                "content": c.content,
                "vision_summary": (
                    "Diagram showing gradient descent trajectory converging from high loss down to the global minimum on a convex bowl surface."
                    if c.page_number == 3
                    else ""
                ),
                "vision_status": "done" if c.page_number == 3 else "none",
                "search_text": c.search_text,
                "token_count": c.token_count,
                "has_visual": c.has_visual,
            }
            for c in parsed.chunks
        ]

        doc = StoredDocument(
            id=SAMPLE_DOC_ID,
            sha256=parsed.sha256,
            title="CS229 Lecture 1: Gradient Descent & Optimization",
            page_count=parsed.page_count,
            token_estimate=parsed.token_estimate,
            toc_json=parsed.toc_json,
            storage_path=f"samples/{parsed.sha256}.pdf",
            is_scanned_like=parsed.is_scanned_like,
            is_sample=True,
            status="ready",
            chunks=chunks,
            created_at=now,
            last_accessed_at=now,
        )
        self.documents[doc.id] = doc
        self.sha256_index[doc.sha256] = doc.id

        with pymupdf.open(str(cached_path)) as pdf_doc:
            cit1 = locate_citation(
                cached_path,
                1,
                "gradient descent updates parameters in the opposite direction of the gradient",
                citation_id="fc_1",
                pdf_doc=pdf_doc,
            )
            cit2 = locate_citation(
                cached_path,
                2,
                "learning rate controls the step size taken during each parameter update",
                citation_id="fc_2",
                pdf_doc=pdf_doc,
            )
            cit3 = locate_citation(
                cached_path,
                3,
                "",
                citation_id="fc_3",
                has_visual=True,
                pdf_doc=pdf_doc,
            )

        pack = StoredStudyPack(
            id=SAMPLE_PACK_ID,
            document_id=SAMPLE_DOC_ID,
            title="CS229 Lecture 1 — Core Optimization Pack",
            start_page=1,
            end_page=parsed.page_count,
            summary_md=(
                "## Key Takeaways\n\n"
                "- **Gradient Descent `[p. 1]`:** Iterative optimization algorithm that updates model parameters opposite to the gradient of the loss function.\n"
                "- **Learning Rate & Convergence `[p. 2]`:** Selecting an appropriate step size prevents divergence while ensuring steady convergence.\n"
                "- **Loss Surface Intuition `[p. 3]`:** Visual slides illustrate smooth descent along convex contours toward the global minimum."
            ),
            flashcards=[
                {
                    "q": "Which direction does gradient descent update model parameters?",
                    "a": "In the opposite direction of the loss gradient to minimize error.",
                    "page": 1,
                    "citation": cit1,
                },
                {
                    "q": "What does the learning rate (alpha) control in gradient descent?",
                    "a": "It controls the step size taken during each parameter update.",
                    "page": 2,
                    "citation": cit2,
                },
                {
                    "q": "What does the convex loss curve diagram on slide 3 demonstrate?",
                    "a": "How iterative steps descend smoothly along loss contours to the minimum.",
                    "page": 3,
                    "citation": cit3,
                },
            ],
            quizzes=[
                {
                    "question": "If the learning rate is set too large, what commonly happens during training?",
                    "options": [
                        "The optimizer immediately finds the exact global minimum",
                        "Updates overshoot the minimum and the loss may diverge",
                        "Gradients automatically become zero",
                        "Training skips backpropagation altogether",
                    ],
                    "answer_idx": 1,
                    "explanation": "Oversized step sizes push parameters past the valley and cause oscillation or divergence.",
                    "page": 2,
                    "citation": cit2,
                },
                {
                    "question": "Why does gradient descent move opposite to the gradient vector?",
                    "options": [
                        "The gradient points in the direction of steepest ascent, so its negative gives steepest descent",
                        "The gradient is always negative for convex functions",
                        "Parameters must stay strictly positive",
                        "It maximizes the loss function",
                    ],
                    "answer_idx": 0,
                    "explanation": "Moving opposite to the gradient decreases the loss function locally at the fastest rate.",
                    "page": 1,
                    "citation": cit1,
                },
            ],
            is_public=True,
            edit_token="sample-readonly-token",
            view_count=1,
            created_at=now,
        )
        self.study_packs[pack.id] = pack

    def save_uploaded_document(self, parsed: ParsedDocument, raw_bytes: bytes) -> tuple[StoredDocument, bool]:
        existing_id = self.sha256_index.get(parsed.sha256)
        if existing_id and existing_id in self.documents:
            existing = self.documents[existing_id]
            if existing.status == "ready":
                existing.last_accessed_at = self._now_iso()
                self.pdf_cache.put(parsed.sha256, raw_bytes)
                return existing, True

        doc_id = str(uuid.uuid4())
        now = self._now_iso()
        self.pdf_cache.put(parsed.sha256, raw_bytes)

        chunks = [
            {
                "page_number": c.page_number,
                "chunk_index": c.chunk_index,
                "content": c.content,
                "vision_summary": "",
                "vision_status": "none",
                "search_text": c.search_text,
                "token_count": c.token_count,
                "has_visual": c.has_visual,
            }
            for c in parsed.chunks
        ]

        doc = StoredDocument(
            id=doc_id,
            sha256=parsed.sha256,
            title=parsed.title,
            page_count=parsed.page_count,
            token_estimate=parsed.token_estimate,
            toc_json=parsed.toc_json,
            storage_path=f"uploads/{parsed.sha256}.pdf",
            is_scanned_like=parsed.is_scanned_like,
            is_sample=False,
            status="ready",
            chunks=chunks,
            created_at=now,
            last_accessed_at=now,
        )
        self.documents[doc_id] = doc
        self.sha256_index[parsed.sha256] = doc_id
        return doc, False

    def get_document(self, document_id: str) -> StoredDocument | None:
        doc = self.documents.get(document_id)
        if doc:
            doc.last_accessed_at = self._now_iso()
        return doc

    def get_pdf_path(self, document_id: str) -> Path | None:
        doc = self.documents.get(document_id)
        if not doc:
            return None
        path = self.pdf_cache.get(doc.sha256)
        if path and path.exists():
            return path
        if doc.is_sample:
            sample_pdf = ASSETS_DIR / "sample-lecture.pdf"
            if sample_pdf.exists():
                return self.pdf_cache.put(doc.sha256, sample_pdf.read_bytes())
        return None

    def get_study_pack(self, pack_id: str, increment_view: bool = True) -> StoredStudyPack | None:
        pack = self.study_packs.get(pack_id)
        if not pack or not pack.is_public:
            return None
        if increment_view:
            pack.view_count += 1
        return pack

    def find_pack_by_range(
        self, document_id: str, start_page: int, end_page: int, locale: str = "en"
    ) -> StoredStudyPack | None:
        for pack in self.study_packs.values():
            if (
                pack.document_id == document_id
                and pack.start_page == start_page
                and pack.end_page == end_page
                and (pack.locale == locale or pack.id == SAMPLE_PACK_ID)
            ):
                return pack
        return None

    def create_study_pack(
        self,
        document_id: str,
        title: str,
        start_page: int,
        end_page: int,
        summary_md: str,
        flashcards: list[dict[str, Any]],
        quizzes: list[dict[str, Any]],
        locale: str = "en",
    ) -> StoredStudyPack:
        pack = StoredStudyPack(
            id=str(uuid.uuid4()),
            document_id=document_id,
            title=title,
            start_page=start_page,
            end_page=end_page,
            summary_md=summary_md,
            flashcards=flashcards,
            quizzes=quizzes,
            is_public=True,
            edit_token=secrets.token_urlsafe(32),
            view_count=0,
            created_at=self._now_iso(),
            locale=locale,
        )
        self.study_packs[pack.id] = pack
        return pack

    def delete_study_pack(self, pack_id: str, provided_token: str) -> bool | None:
        pack = self.study_packs.get(pack_id)
        if not pack:
            return None
        if not provided_token or not secrets.compare_digest(pack.edit_token, provided_token):
            return False
        del self.study_packs[pack_id]
        return True
