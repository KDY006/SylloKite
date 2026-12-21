from __future__ import annotations

from functools import lru_cache
from typing import Literal

from fastapi import FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.core.config import Settings, get_settings
from app.core.rate_limit import get_trusted_client_ip, has_byok_key
from app.parser.lru_cache import PdfLruCache
from app.parser.pdf_parser import PdfValidationError, normalize_search_text, parse_pdf_bytes
from app.retrieval.highlighter import locate_citation
from app.storage.repository import SAMPLE_DOC_ID, SAMPLE_PACK_ID, WalkingSkeletonRepository


@lru_cache
def get_repository() -> WalkingSkeletonRepository:
    settings = get_settings()
    cache = PdfLruCache(
        cache_dir=settings.pdf_cache_dir or None,
        max_mb=settings.pdf_cache_max_mb,
    )
    return WalkingSkeletonRepository(pdf_cache=cache)


class ChatRequest(BaseModel):
    document_id: str
    question: str = Field(min_length=1, max_length=2000)
    mode: Literal["direct", "socratic"] = "direct"


class GenerateStudyPackRequest(BaseModel):
    document_id: str
    start_page: int = Field(default=1, ge=1)
    end_page: int = Field(default=30, ge=1)
    title: str | None = None
    regenerate: bool = False


class VisionRequest(BaseModel):
    mode: Literal["single", "batch"] = "single"
    pages: list[int] = Field(min_length=1, max_length=15)


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or get_settings()
    app = FastAPI(title="SylloKite API", version="1.0.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "service": "syllokite-api", "stage": "walking-skeleton"}

    @app.get("/api/sample")
    def get_sample_ids() -> dict[str, str]:
        return {"document_id": SAMPLE_DOC_ID, "pack_id": SAMPLE_PACK_ID}

    @app.post("/api/documents/upload")
    async def upload_document(file: UploadFile = File(...)) -> dict:
        raw = await file.read()
        try:
            parsed = parse_pdf_bytes(
                raw,
                filename=file.filename or "lecture.pdf",
                max_bytes=cfg.max_upload_bytes,
                max_pages=cfg.max_pages,
            )
        except PdfValidationError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

        repo = get_repository()
        doc, cached = repo.save_uploaded_document(parsed, raw)
        return {
            "document_id": doc.id,
            "title": doc.title,
            "page_count": doc.page_count,
            "token_estimate": doc.token_estimate,
            "is_scanned_like": doc.is_scanned_like,
            "status": doc.status,
            "cached": cached,
        }

    @app.get("/api/documents/{document_id}")
    def get_document(document_id: str) -> dict:
        repo = get_repository()
        doc = repo.get_document(document_id)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        return {
            "id": doc.id,
            "title": doc.title,
            "page_count": doc.page_count,
            "token_estimate": doc.token_estimate,
            "toc_json": doc.toc_json,
            "is_scanned_like": doc.is_scanned_like,
            "is_sample": doc.is_sample,
            "status": doc.status,
            "created_at": doc.created_at,
        }

    @app.get("/api/documents/{document_id}/pdf")
    def get_document_pdf(document_id: str) -> FileResponse:
        repo = get_repository()
        doc = repo.get_document(document_id)
        pdf_path = repo.get_pdf_path(document_id)
        if not doc or not pdf_path:
            raise HTTPException(status_code=404, detail="PDF file not found.")
        return FileResponse(
            path=pdf_path,
            media_type="application/pdf",
            headers={
                "Cache-Control": "public, max-age=86400, immutable",
                "ETag": f'"{doc.sha256}"',
                "Content-Disposition": f'inline; filename="{doc.id}.pdf"',
            },
        )

    @app.post("/api/documents/{document_id}/vision")
    def extract_vision(document_id: str, body: VisionRequest, request: Request) -> dict:
        repo = get_repository()
        doc = repo.get_document(document_id)
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found.")
        if body.mode == "single" and len(body.pages) != 1:
            raise HTTPException(status_code=400, detail="Single vision mode requires exactly 1 page.")
        if len(body.pages) > 15:
            raise HTTPException(status_code=400, detail="Batch vision supports up to 15 pages per request.")

        # Stage 1 walking skeleton returns cached visual summary or clear Gemini wiring status
        updated = []
        for p in body.pages:
            chunk = next((c for c in doc.chunks if c["page_number"] == p), None)
            if not chunk:
                continue
            if chunk["vision_status"] == "done":
                updated.append(
                    {
                        "page_number": p,
                        "vision_summary": chunk["vision_summary"],
                        "vision_status": "done",
                    }
                )
        if updated:
            return {"updated_pages": updated}

        _ = get_trusted_client_ip(request, cfg.trusted_proxy_count)
        _ = has_byok_key(request)
        raise HTTPException(
            status_code=503,
            detail="Lazy Gemini Vision extraction will be activated in Stage 2 (configure GEMINI_API_KEY or BYOK).",
        )

    @app.post("/api/chat")
    def chat_with_document(body: ChatRequest, request: Request) -> dict:
        repo = get_repository()
        doc = repo.get_document(body.document_id)
        pdf_path = repo.get_pdf_path(body.document_id)
        if not doc or not pdf_path:
            raise HTTPException(status_code=404, detail="Document not found.")

        _ = get_trusted_client_ip(request, cfg.trusted_proxy_count)
        _ = has_byok_key(request)

        # Stage 1 walking skeleton: deterministic page-ranked excerpt retrieval + real 3-tier BBox highlighter
        q_terms = {t for t in normalize_search_text(body.question).split() if len(t) >= 2}
        scored: list[tuple[int, dict]] = []
        for chunk in doc.chunks:
            text_terms = set(chunk["search_text"].split())
            score = len(q_terms & text_terms)
            scored.append((score, chunk))
        scored.sort(key=lambda item: item[0], reverse=True)
        top_score, top_chunk = scored[0] if scored else (0, {"page_number": 1, "content": "", "has_visual": False})

        # Extract a clean 6-12 word quote for Click-to-Highlight verification
        words = " ".join((top_chunk.get("content") or "").split()).split()
        quote = " ".join(words[: min(10, len(words))]) if words else ""
        citation = locate_citation(
            pdf_path=pdf_path,
            page_number=top_chunk["page_number"],
            quote=quote,
            citation_id="cit_1",
            has_visual=bool(top_chunk.get("has_visual", False)),
        )

        if top_score == 0 and not words:
            answer = (
                f"I could not find matching text in **{doc.title}**. "
                f"See slide `[p. {top_chunk['page_number']}]` or run Analyze Slide for visual diagrams."
            )
        elif body.mode == "socratic":
            answer = (
                f"Let's reason through this step by step! Look closely at `[p. {top_chunk['page_number']}]` "
                f"where the lecture mentions: *\"{quote}\"*. "
                "How do you think this mechanism affects convergence when the step size changes?"
            )
        else:
            excerpt = " ".join(words[:32])
            answer = (
                f"Based on **{doc.title}** `[p. {top_chunk['page_number']}]`: {excerpt}"
                f"{'...' if len(words) > 32 else ''}\n\n"
                "*(Walking Skeleton local retrieval — Gemini LLM synthesis connects in Stage 2.)*"
            )

        return {
            "answer": answer,
            "mode": body.mode,
            "citations": [citation],
        }

    @app.post("/api/study-packs/generate")
    def generate_study_pack(body: GenerateStudyPackRequest) -> dict:
        repo = get_repository()
        doc = repo.get_document(body.document_id)
        pdf_path = repo.get_pdf_path(body.document_id)
        if not doc or not pdf_path:
            raise HTTPException(status_code=404, detail="Document not found.")

        end_page = min(body.end_page, doc.page_count)
        if body.start_page > end_page:
            raise HTTPException(status_code=400, detail="start_page cannot exceed end_page.")
        if end_page - body.start_page + 1 > 40:
            raise HTTPException(status_code=400, detail="Each Study Pack is limited to 40 pages max.")

        if not body.regenerate:
            cached_pack = repo.find_pack_by_range(doc.id, body.start_page, end_page)
            if cached_pack:
                return {
                    "id": cached_pack.id,
                    "document_id": cached_pack.document_id,
                    "title": cached_pack.title,
                    "start_page": cached_pack.start_page,
                    "end_page": cached_pack.end_page,
                    "summary_md": cached_pack.summary_md,
                    "flashcards": cached_pack.flashcards,
                    "quizzes": cached_pack.quizzes,
                    "share_url": f"/pack/{cached_pack.id}",
                    "cached": True,
                }

        # Stage 1 walking skeleton fallback builder so UI flows end-to-end before Gemini Stage 2
        scoped_chunks = [
            c for c in doc.chunks if body.start_page <= c["page_number"] <= end_page and c["content"].strip()
        ]
        bullets = []
        flashcards = []
        for idx, ch in enumerate(scoped_chunks[:4]):
            words = " ".join(ch["content"].split()).split()
            snippet = " ".join(words[: min(10, len(words))])
            cit = locate_citation(pdf_path, ch["page_number"], snippet, citation_id=f"fc_{idx + 1}")
            bullets.append(f"- **Page {ch['page_number']}:** {' '.join(words[:24])}...")
            flashcards.append(
                {
                    "q": f"What key concept is introduced on page {ch['page_number']}?",
                    "a": " ".join(words[:22]) + ("..." if len(words) > 22 else ""),
                    "page": ch["page_number"],
                    "citation": cit,
                }
            )

        summary_md = f"## Summary ({body.start_page}–{end_page})\n\n" + (
            "\n".join(bullets) if bullets else "No extractable text found in this page range."
        )
        quizzes = (
            [
                {
                    "question": f"Which page introduces: \"{flashcards[0]['citation']['quote']}\"?",
                    "options": [
                        f"Page {flashcards[0]['page']}",
                        f"Page {min(doc.page_count, flashcards[0]['page'] + 1)}",
                        "Appendix only",
                        "Not covered in this range",
                    ],
                    "answer_idx": 0,
                    "explanation": f"Directly referenced on page {flashcards[0]['page']}.",
                    "page": flashcards[0]["page"],
                    "citation": flashcards[0]["citation"],
                }
            ]
            if flashcards
            else []
        )

        pack = repo.create_study_pack(
            document_id=doc.id,
            title=(body.title or f"{doc.title} (pp. {body.start_page}–{end_page})"),
            start_page=body.start_page,
            end_page=end_page,
            summary_md=summary_md,
            flashcards=flashcards,
            quizzes=quizzes,
        )
        return {
            "id": pack.id,
            "document_id": pack.document_id,
            "title": pack.title,
            "start_page": pack.start_page,
            "end_page": pack.end_page,
            "summary_md": pack.summary_md,
            "flashcards": pack.flashcards,
            "quizzes": pack.quizzes,
            "edit_token": pack.edit_token,
            "share_url": f"/pack/{pack.id}",
            "cached": False,
        }

    @app.get("/api/study-packs/{pack_id}")
    def get_study_pack(pack_id: str) -> dict:
        repo = get_repository()
        pack = repo.get_study_pack(pack_id, increment_view=True)
        if not pack:
            raise HTTPException(status_code=404, detail="Study pack not found.")
        return {
            "id": pack.id,
            "document_id": pack.document_id,
            "title": pack.title,
            "start_page": pack.start_page,
            "end_page": pack.end_page,
            "summary_md": pack.summary_md,
            "flashcards": pack.flashcards,
            "quizzes": pack.quizzes,
            "view_count": pack.view_count,
            "created_at": pack.created_at,
        }

    @app.delete("/api/study-packs/{pack_id}")
    def delete_study_pack(
        pack_id: str,
        x_edit_token: str = Header(default="", alias="X-Edit-Token"),
    ) -> dict:
        repo = get_repository()
        result = repo.delete_study_pack(pack_id, x_edit_token)
        if result is None:
            raise HTTPException(status_code=404, detail="Study pack not found.")
        if result is False:
            raise HTTPException(status_code=403, detail="Invalid or missing X-Edit-Token.")
        return {"deleted": True, "id": pack_id}

    return app


app = create_app()
