"""Create or refresh the dedicated demo account using backend/.env."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import pymupdf
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.core.config import Settings
from app.parser.pdf_parser import parse_pdf_bytes
from app.retrieval.highlighter import locate_citation
from app.storage.cloud import CloudRepository, build_cloud


def build_handout() -> bytes:
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=595, height=842)
        pdf.set_metadata({"title": "Two-column handout: Retrieval practice"})
        page.insert_text((48, 64), "Retrieval practice and spacing", fontsize=20)
        page.insert_textbox(
            (48, 105, 279, 425),
            "Retrieval practice strengthens memory by recalling information before checking notes.\n\n"
            "Write a question about the material and answer it from memory.",
            fontsize=12,
        )
        page.insert_textbox(
            (315, 105, 545, 425),
            "Spacing separates review sessions over time.\n\n"
            "Revisit difficult questions after a delay and compare your answer with the source.",
            fontsize=12,
        )
        return pdf.tobytes(no_new_id=True)


def build_diagram() -> bytes:
    with pymupdf.open() as pdf:
        page = pdf.new_page(width=595, height=420)
        pdf.set_metadata({"title": "Worked diagram: Learning curves"})
        page.insert_text((45, 55), "Reading a learning curve", fontsize=20)
        page.draw_line((85, 100), (85, 313), width=2)
        page.draw_line((85, 313), (510, 313), width=2)
        page.draw_polyline([(85, 120), (150, 195), (230, 245), (330, 270), (490, 281)],
                           color=(0.17, 0.34, 0.74), width=3)
        page.insert_text((44, 114), "Loss", fontsize=11)
        page.insert_text((275, 344), "Training step", fontsize=11)
        page.insert_text((85, 384), "Loss falls quickly at first, then levels off.", fontsize=12)
        return pdf.tobytes(no_new_id=True)


def get_demo_account(repo: CloudRepository, email: str, password: str) -> str:
    admin = repo.client.auth.admin
    page = 1
    while True:
        users = admin.list_users(page=page, per_page=100)
        user = next((user for user in users if (user.email or "").casefold() == email.casefold()), None)
        if user:
            if not repo.profile(str(user.id))["is_demo"]:
                raise ValueError("The configured email belongs to an existing non-demo account.")
            return str(user.id)
        if len(users) < 100:
            break
        page += 1

    new_user = admin.create_user({
        "email": email, "password": password, "email_confirm": True,
        "user_metadata": {"display_name": "SylloKite Demo"},
    }).user
    if new_user is None:
        raise RuntimeError("Supabase did not return the new user.")
    repo.client.table("profiles").update({"is_demo": True}).eq("id", str(new_user.id)).execute()
    return str(new_user.id)


def seed_study_data(repo: CloudRepository, user_id: str, temp: Path) -> None:
    materials = [
        (
            "sample-lecture.pdf", (ROOT / "backend/assets/sample-lecture.pdf").read_bytes(),
            "Which direction does gradient descent update parameters?",
            "Opposite to the gradient of the loss function.", "opposite direction of the gradient",
            ["Opposite to the gradient", "Toward the gradient", "Independent of the gradient"],
        ),
        (
            "retrieval-practice.pdf", build_handout(),
            "What should you do before checking your notes during retrieval practice?",
            "Recall the information from memory.", "recalling information before checking notes",
            ["Recall the information", "Read the notes again", "Highlight the entire paragraph"],
        ),
        (
            "learning-curve.pdf", build_diagram(),
            "How does the loss change over the training steps shown?",
            "Loss falls quickly at first, then levels off.", "Loss falls quickly at first",
            ["Falls, then levels off", "Rises continuously", "Remains constant from the start"],
        ),
    ]
    for index, (filename, content, question, answer, quote, options) in enumerate(materials):
        parsed = parse_pdf_bytes(content, filename)
        doc, _ = repo.save_upload(user_id, parsed, content, protected=True)
        if not doc.is_seed_protected:
            repo.client.table("documents").update({"is_seed_protected": True}).eq(
                "id", doc.id
            ).eq("user_id", user_id).execute()
        local_pdf = temp / filename
        local_pdf.write_bytes(content)
        citation = locate_citation(local_pdf, 1, quote, citation_id=f"demo_{index}")
        if not repo.chat(user_id, doc.id):
            repo.record_turn(user_id, doc, "direct", question, f"{answer} [p. 1]", [citation])
        if index == 2:
            repo.client.table("document_chunks").update({
                "has_visual": True, "vision_status": "done",
                "vision_summary": "Loss falls sharply early in training and decreases more slowly at later steps.",
            }).eq("document_id", doc.id).eq("page_number", 1).execute()
            continue

        pack = repo.find_pack(user_id, doc.id, 1, 1, "en") or repo.create_pack(
            user_id, document_id=doc.id, title=f"{doc.title} — Review",
            start_page=1, end_page=1, locale="en", summary_md=f"{answer} [p. 1]",
            flashcards=[{"q": question, "a": answer, "page": 1, "citation": citation}],
            quizzes=[{
                "question": question, "options": options, "answer_idx": 0,
                "explanation": answer, "page": 1, "citation": citation,
            }],
        )
        if not repo.pack_progress(user_id, pack.id):
            repo.mark_card(user_id, pack.id, 0, "review" if index == 0 else "mastered")
        attempts = repo.client.table("quiz_attempts").select("id").eq(
            "user_id", user_id
        ).eq("pack_id", pack.id).limit(1).execute().data
        if not attempts:
            repo.save_attempt(user_id, pack, [0])


def main() -> None:
    load_dotenv(ROOT / "backend/.env")
    settings = Settings()
    email = os.environ.get("DEMO_ACCOUNT_EMAIL", "").strip()
    password = os.environ.get("DEMO_ACCOUNT_PASSWORD", "")
    if not all((email, password, settings.supabase_url, settings.supabase_service_role_key)):
        raise SystemExit("Set DEMO_ACCOUNT_EMAIL, DEMO_ACCOUNT_PASSWORD and the backend Supabase settings.")
    repo = build_cloud(settings.supabase_url, settings.supabase_service_role_key,
                       settings.supabase_storage_bucket, settings.pdf_cache_dir, settings.pdf_cache_max_mb)
    user_id = get_demo_account(repo, email, password)
    with TemporaryDirectory() as temporary:
        seed_study_data(repo, user_id, Path(temporary))
    print("Demo account and study data are ready.")


if __name__ == "__main__":
    main()
