# SylloKite

> **"An AI study assistant that turns PDFs and slides into cited Q&A, quizzes, and shareable study packs."**

Built for **Cosmo Hacks 2026** (*College/University division* — Theme: *Tech for Student & Community Life*).

---

## Overview

University students often study from lengthy textbooks and dense lecture slide PDFs. General AI chatbots frequently hallucinate answers without page references, force learners to copy-paste between disconnected tools for flashcards/quizzes, and require accounts just to share notes with classmates.

**SylloKite** brings these workflows together in a personal workspace:
- **Sign in to keep a library and study history:** Supabase Auth, PostgreSQL and Private Storage keep uploaded PDFs, citations, flashcard progress and quiz scores available across sessions.
- **Upload & Local Parsing (0 AI Calls):** Validates PDFs (`<= 25 MB`, `<= 150 pages`), deduplicates uploads within each account, indexes chunks by page and flags visual or scanned documents.
- **Page-Cited Q&A & Click-to-Highlight:** Click any `[p. X]` citation badge to smoothly scroll the PDF viewer and draw a normalized bounding-box overlay (`exact` -> `block` -> `page` fallback) directly on the slide or textbook.
- **Socratic Tutor Mode:** Toggle between **Direct Answer** and **Socratic Hint** for guided step-by-step reasoning.
- **Scoped Study Packs (`/pack/<id>`):** Create summaries, flashcards and quizzes (`<= 40` pages per pack), publish a read-only link with source PDF previews, and export to **Anki `.csv`** or **Markdown / Print PDF**.
- **Try Sample Deck:** Explore the bundled lecture and its study pack without an account or an LLM request.

---

## Architecture

```text
[ Browser → Next.js 16 App Router + Supabase SSR session ]
         │  HTTPS + Supabase access token for personal API requests
         ▼
[ FastAPI (ES256/JWKS validation, PyMuPDF, 180 MB PDF cache) ]
         ├──▶ [ Supabase PostgreSQL ] (profiles, documents, packs and study history)
         └──▶ [ Supabase Private Storage ] (owner-scoped PDF objects)
```

- **Citations:** FastAPI uses local keyword retrieval and extracts source passages. PyMuPDF resolves exact, block or page-level highlights.
- **Access:** New packs start private. Publishing a pack grants read access to its PDF through the shared link. Private workspaces use a short-lived document ticket for PDF range requests.

---

## Tech Stack

- **Frontend:** Next.js (App Router, `output: "standalone"`), TypeScript, Tailwind CSS, `react-pdf` (`pdfjs-dist`), Lucide Icons
- **Backend:** FastAPI, Uvicorn, Starlette (`>= 0.49.1`), PyMuPDF (`fitz`), Pydantic Settings, `google-genai`
- **Database & Storage:** Supabase (PostgreSQL + Object Storage)
- **Deployment:** Deployxa (`syllokite.xyz` & `api.syllokite.xyz`)

---

## Local Development

1. In `backend/`, create a Python virtual environment named `.venv` and install `requirements.txt`. Copy `.env.example` to `.env` if needed.
2. In `frontend/`, run `npm ci` and copy `.env.example` to `.env.local` if needed.
3. On Windows, run `.\dev.ps1` from the repository root. On macOS or Linux, run `.venv/bin/python -m uvicorn app.main:app --reload --port 8000 --no-access-log` from `backend/` and `npm run dev` from `frontend/` in separate terminals.
4. Open `http://localhost:3000`. Try Sample Deck works with empty Supabase settings.

For account workflows, configure both environment files for the same Supabase Cloud project. Follow the [Supabase setup](supabase/README.md) when creating a new project, and keep the secret API key and an independent random `PDF_TICKET_SECRET` of at least 32 characters in the backend environment.

---

## AI Disclosure

Per Cosmo Hacks 2026 guidelines:
- **Development Assistance:** **Antigravity** was used to assist with architecture refinement, modular scaffolding, and code generation.
- **Runtime:** The current chat and study packs use local PDF excerpts and templates. Gemini integration is planned.

---

## Future Roadmap (v2.0)

- Enable `pgvector` (`vector(768)` via `gemini-embedding-001`) for semantic cross-document retrieval.
- Multi-Document Course Workspaces & LangGraph Agentic Study Planner.
- Web/Academic Grounding via Firecrawl, OAuth Cloud Library, and FSRS Spaced Repetition.
