# SylloKite

> **"A Digital Study-Journal AI workspace that turns lecture PDFs and textbooks into page-pinned Q&A, interactive mindmaps, flashcards, quizzes, and collaborative study groups."**

Built by **KDY006** for **Cosmo Hacks 2026** (*College/University Division* — Theme: *Tech for Student & Community Life*).

---

## Why SylloKite?

University students spend hours reading 50–150 page slide decks and dense textbooks, yet generic AI chatbots frequently hallucinate answers without page references, scatter flashcards and quizzes across separate apps, and burn cloud quota on every reload.

**SylloKite** brings the entire PDF study loop into one calm, tactile **Digital Study-Journal** engineered to run on **100% Free-Tier infrastructure ($0/month)**:

### Core Features

- **Digital Study-Journal UI (80/20 Readability):** Warm cream paper (`#FAF7F0`) in Light Mode and warm charcoal (`#1C1A17`) in Dark Mode, paired with `Patrick Hand`, `Be Vietnam Pro`, and `JetBrains Mono`, pastel highlight tabs, washi-tape notes, and full **English / Vietnamese (EN/VI)** bilingual parity.
- **Subject Folder Library (`/dashboard`):** Organize lecture PDFs into color-coded course folders (Windows Explorer-style navigation, breadcrumbs, context menus) with **drag-and-drop PDF upload** directly into any folder (`<= 25 MB`, `<= 150 pages`, SHA-256 deduplication, **0 AI calls on upload**).
- **Full-Window Virtualized PDF Reader (`/workspace/[id]`):**
  - **Virtualized Reading Stage:** Uses `IntersectionObserver` to mount only pages near the viewport (keeping memory low on 100–150 page textbooks) while isolating PDF pages in crisp light-paper rendering even in Dark Mode.
  - **Hybrid Smart TOC & Lazy Minimap:** Extracts native PDF bookmarks directly in the browser (`pdf.js`, 0 AI tokens) with an on-demand AI Table of Contents fallback, alongside a lazy-loaded thumbnail minimap.
  - **Select-to-Ask:** Highlight any text in the PDF to trigger one-click **Explain**, **Summarize**, or **Make Flashcard** prompts pinned to that page.
- **3-Tier PyMuPDF Click-to-Highlight (`[p. X]`):** Clicking any citation badge smoothly scrolls the PDF and draws normalized `[0, 1]` bounding boxes on an independent overlay layer (immune to 2-column layouts, rotation, zoom, and dark slide backgrounds) with automatic **`exact` → `block` → `page`** fallback.
- **Floating / Docked SylloKite AI Assistant (`gemini-2.5-flash` + BYOK):**
  - **Cited Document Q&A (IEEE `[1]` Citations & Hybrid Grounding):** Uses **Adaptive Hybrid Context** (full document context for `<= 30k` tokens to handle cross-lingual VI ↔ EN questions seamlessly; keyword-filtered top pages + cross-lingual expansion + TOC for thick textbooks `> 30k` tokens) with answer-first responses and clickable IEEE citation badges.
  - **Cached Insights (TOC, Summary & Interactive SVG Mindmap):** Generates whole-document or single-page exam summaries and an interactive zoom/pan pastel **SVG Mindmap** (click any node to jump to its source page), persisted in PostgreSQL (`document_insights`) so classmates and repeat sessions reuse results at **0 extra tokens**.
  - **Scoped Study Packs & Public Read-Only Links (`/pack/[id]`):** Generates summaries, 4–6 grounded flashcards, and 4–5 randomized-option quizzes (`<= 40` pages per pack). Publish a read-only link so classmates can review cards, take quizzes, and inspect cited PDF pages **without logging in**, or export to **Anki `.csv`** and **Print / PDF**.
- **Study Groups & Slide Notes (`/groups`, `/groups/[id]`):**
  - Create small study groups (up to **6 members**) with `KITE-XXXX` invite codes and **reference-only PDF sharing** (0 file duplication on Storage; members get read-only access to shared PDFs, cached insights, and study packs).
  - Pin color-coded sticky **Group Slide Notes** to specific PDF pages directly inside `/workspace/[id]` (auto-detects shared groups even when opened from `/dashboard` or `/history`), synced on demand via lightweight REST.
- **Study Progress, Focus Tools & Account Management:**
  - **Study Progress (`/history`):** Pure-SVG quiz score trend charts, flashcard mastery breakdown, and a *Continue Studying* strip.
  - **Persistent Clock / Pomodoro Timer & Notification Center:** Global `5–45 min` focus timer + `5 min` break with synthesized Web Audio API chimes (no external audio files), daily focus goals, bell history, and bottom-right paper toasts.
  - **4-Tab Account Settings (`/settings`):** Profile (`display_name`), Preferences & BYOK Gemini API Key, Security (email/password), and Account management.

---

## Architecture & Free-Tier ($0/mo) Engineering

```text
[ Browser → Next.js 16 App Router + react-pdf (Virtualized + Light-Isolated) ]
         │  HTTPS + Supabase JWT (ES256/JWKS) + optional X-Gemini-Api-Key (BYOK)
         ▼
[ FastAPI Backend (512 MB Free-Tier Safe: 50 MB PDF LRU Cache, PyMuPDF, Rate Limit) ]
         ├──▶ [ Google Gemini API (gemini-2.5-flash) ] (on-demand + offline fallback)
         ├──▶ [ Supabase PostgreSQL + RLS ] (profiles, folders, documents, chunks,
         │                                   insights cache, packs, study groups, notes)
         └──▶ [ Supabase Private Storage ] (owner-scoped PDFs, 0 duplication on share)
```

Key design choices that keep SylloKite fast and **100% Free-Tier viable**:
- **Zero indexing latency & 0 upload AI calls:** PDFs are parsed locally page-by-page with resilient per-page `try/except` error handling (broken math fonts never crash uploads) and **zero server-side image rendering**.
- **512 MB RAM protection:** Disk/memory PDF LRU cache capped at **`50 MB`**, single-handle PyMuPDF lookup across flashcard/quiz citation batches, and browser-side PDF virtualization.
- **AI quota protection:** `document_insights` caches TOC, summaries, and mindmaps in PostgreSQL; server-key rate limits (`usage_counters` + in-memory fallback) prevent abuse on Chat, Study Packs, and forced regenerations while **BYOK (`X-Gemini-Api-Key`)** bypasses server limits cleanly.
- **Zero paid realtime infrastructure:** Study Groups & Slide Notes use pure REST + manual refresh (no WebSockets, Redis, or Celery workers) and reference-only document sharing (0 duplicated Storage bytes).
- **Defense-in-depth security:** Supabase Row Level Security (RLS) across all user/group tables (with non-recursive `SECURITY DEFINER` membership helper), private PDF bucket accessed via short-lived signed tickets, and `Referrer-Policy: no-referrer`.

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router, Turbopack, `output: "standalone"`), React 19, TypeScript, Tailwind CSS 4, `react-pdf` (`pdfjs-dist`), Lucide Icons
- **Backend:** FastAPI, Uvicorn, PyMuPDF (`pymupdf`), Pydantic Settings, `google-genai`, `supabase-py`, `httpx`
- **Database, Auth & Storage:** Supabase Cloud (PostgreSQL + RLS + Auth ES256/JWKS + Private Storage)

---

## Local Development

### Prerequisites
- Python 3.11+ and Node.js 20+
- A free [Supabase](https://supabase.com/) project and a free [Google AI Studio](https://aistudio.google.com/) Gemini API key

### Setup

1. **Apply database migrations** in your Supabase Dashboard → **SQL Editor**, in order:
   - `supabase/migrations/001_init.sql`
   - `supabase/migrations/002_auth_history.sql`
   - `supabase/migrations/003_folders.sql`
   - `supabase/migrations/004_document_insights.sql`
   - `supabase/migrations/005_study_groups.sql`
   - See [supabase/README.md](supabase/README.md) for bucket setup (`syllokite-pdfs`, private).
2. **Backend (`backend/`):**
   - Create a virtual environment `.venv` and install dependencies (`pip install -r requirements.txt`).
   - Copy `backend/.env.example` to `backend/.env` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `PDF_TICKET_SECRET` (32+ random chars), `GEMINI_API_KEY`, and `GEMINI_MODEL_FAST=gemini-2.5-flash`.
3. **Frontend (`frontend/`):**
   - Run `npm ci`.
   - Copy `frontend/.env.example` to `frontend/.env.local` and set `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. **Run locally:**
   - **Windows:** run `.\dev.ps1` from the repository root.
   - **macOS / Linux:** run `.venv/bin/python -m uvicorn app.main:app --reload --port 8000 --no-access-log` in `backend/` and `npm run dev` in `frontend/`.
   - Open `http://localhost:3000`.

### Verification Commands

- **Backend tests:** `backend/.venv/Scripts/python.exe -m pytest -q` (from `backend/`)
- **Frontend checks:** `npm run lint`, `npx tsc --noEmit`, `npm run build` (from `frontend/`)

---

## AI Disclosure

Per **Cosmo Hacks 2026** guidelines:
- **Development Assistance:** **Antigravity** was used to assist with architecture design, UI/UX iteration, refactoring, and automated test generation.
- **Runtime AI:** SylloKite uses **Google Gemini (`gemini-3.5-flash-lite` with `gemini-3.1-flash-lite` fallback)** via `google-genai` for page-cited document Q&A, document/range summaries, AI Table of Contents, interactive mindmaps, and study pack generation, with a deterministic offline fallback when no API key is configured.

---

## Future Roadmap (v2.0)

- Enable `pgvector` (`vector(768)` via `gemini-embedding-001`, schema slot pre-reserved in `document_chunks`) for semantic cross-document retrieval.
- Multi-Document Course Workspaces & Agentic Study Planner.
- Spaced Repetition (FSRS) scheduling and Exam Simulator mode.
