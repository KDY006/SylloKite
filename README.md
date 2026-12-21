# SylloKite

> **"An AI study assistant that turns PDFs and slides into cited Q&A, quizzes, and shareable study packs."**

Built for **Cosmo Hacks 2026** (*College/University division* — Theme: *Tech for Student & Community Life*).

---

## Overview

University students often study from lengthy textbooks and dense lecture slide PDFs. General AI chatbots frequently hallucinate answers without page references, force learners to copy-paste between disconnected tools for flashcards/quizzes, and require accounts just to share notes with classmates.

**SylloKite** solves this in one streamlined, zero-login web workspace:
- **Instant Upload & Local Parsing (0 AI Calls):** Validates PDFs (`<= 25 MB`, `<= 150 pages`), deduplicates via `SHA-256`, builds page-indexed chunks + Vietnamese-normalized PostgreSQL Full-Text Search, and flags visual/scanned slides.
- **Page-Cited Q&A & Click-to-Highlight:** Click any `[p. X]` citation badge to smoothly scroll the PDF viewer and draw a normalized bounding-box overlay (`exact` -> `block` -> `page` fallback) directly on the slide or textbook.
- **Socratic Tutor Mode:** Toggle between **Direct Answer** and **Socratic Hint** for guided step-by-step reasoning.
- **Scoped Study Packs & Zero-Auth Sharing (`/pack/<id>`):** Generate focused summaries, flashcards, and quizzes (`<= 40` pages per pack), share via a public read-only link with lazy-loaded PDF citation previews, and export to **Anki `.csv`** or **Markdown / Print PDF**.
- **Try Sample Deck:** One-click pre-seeded sample lecture that works offline from LLM quotas (`0` API calls).

---

## Architecture

```text
[ User Browser (Next.js App Router + Tailwind CSS + react-pdf) ]
         │  HTTPS (syllokite.xyz) + optional X-Gemini-Api-Key (sessionStorage BYOK)
         ▼
[ Backend: FastAPI (Python 3.12, Uvicorn, starlette >= 0.49.1) ]
   ├── app/parser/       PyMuPDF chunking, TOC extraction, NFKD search_text, 180 MB /tmp LRU cache
   ├── app/retrieval/    Adaptive Hybrid (Full-Context <=30k tokens / PostgreSQL FTS >30k) + 3-tier BBox highlighter
   ├── app/study_tools/  Socratic/Direct prompts, Lazy Vision, Scoped Flashcards/Quizzes/Summaries
   └── app/storage/      Supabase Postgres & Object Storage adapters, usage_counters rate-limiter
         │
         ├──▶ [ Gemini API ] (gemini-3.8-flash / gemini-4-hydrogen — Q&A, Study Tools, Lazy Vision)
         └──▶ [ Supabase ]   (PostgreSQL + Object Storage)
```

### Technical Decisions (v1.0)
- **Adaptive Hybrid Retrieval (No Upload Embeddings):** Documents `<= 30,000` tokens use full page-tagged context; longer textbooks (`> 30,000` tokens) use PostgreSQL `GIN` FTS with Python-normalized `search_text` + adjacent page windows + `toc_json`. Schema reserves `vector(768)` in `document_chunks` for `gemini-embedding-001` in v2.0.
- **Backend-Normalized BBox Overlay:** PyMuPDF locates exact quotes (`rect * page.rotation_matrix`) normalized to `[0, 1]` coordinates and renders an independent percentage-based overlay above `<canvas>`, avoiding `pdf.js` TextLayer column-ordering glitches and supporting dark-background slides.
- **100% Lazy Vision:** Uploads consume `0` Gemini API calls; visual slides are analyzed on-demand (`POST /api/documents/{id}/vision`) either per slide or in batches of `<= 15` pages for scanned PDFs.

---

## Tech Stack

- **Frontend:** Next.js (App Router, `output: "standalone"`), TypeScript, Tailwind CSS, `react-pdf` (`pdfjs-dist`), Lucide Icons
- **Backend:** FastAPI, Uvicorn, Starlette (`>= 0.49.1`), PyMuPDF (`fitz`), Pydantic Settings, `google-genai`
- **Database & Storage:** Supabase (PostgreSQL + Object Storage)
- **Deployment:** Deployxa (`syllokite.xyz` & `api.syllokite.xyz`)

---

## Local Development

### 1. Database Setup (Supabase / PostgreSQL)
Run the migration in [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql).

### 2. Backend (`backend/`)
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend (`frontend/`)
```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```
Open `http://localhost:3000`.

---

## AI Disclosure

Per Cosmo Hacks 2026 guidelines:
- **Development Assistance:** **Antigravity** was used to assist with architecture refinement, modular scaffolding, and code generation.
- **Runtime AI Engine:** **Google Gemini API** powers document Q&A, Socratic tutoring, lazy slide vision analysis, and structured study pack generation.

---

## Future Roadmap (v2.0)

- Enable `pgvector` (`vector(768)` via `gemini-embedding-001`) for semantic cross-document retrieval.
- Multi-Document Course Workspaces & LangGraph Agentic Study Planner.
- Web/Academic Grounding via Firecrawl, OAuth Cloud Library, and FSRS Spaced Repetition.
