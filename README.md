# SylloKite

> **"A Digital Study-Journal AI workspace that turns lecture PDFs and textbooks into multi-document cited Q&A, unified summaries, interactive mindmaps, flashcards, quizzes, and collaborative study groups."**

Built by **KDY006** for **Cosmo Hacks 2026** (*College/University Division* — Theme: *Tech for Student & Community Life*).

---

## Why SylloKite?

University students spend hours juggling 50–150 page lecture decks and multi-chapter textbooks, yet generic AI chatbots frequently hallucinate answers without page references, scatter flashcards and quizzes across separate apps, and burn cloud quota on every reload.

**SylloKite** brings the entire single- and multi-document PDF study loop into one calm, tactile **Digital Study-Journal** engineered to run on **100% Free-Tier infrastructure ($0/month)**:

### Core Features

- **Digital Study-Journal UI (80/20 Readability) & Top Binder-Tab Bar:** Warm cream paper (`#FAF7F0`) in Light Mode and warm charcoal (`#1C1A17`) in Dark Mode, paired with `Patrick Hand`, `Be Vietnam Pro`, and `JetBrains Mono`, pastel binder-tab navigation, washi-tape notes, and full **English / Vietnamese (EN/VI)** bilingual parity.
- **100% Workspace-First Multi-Document Architecture (`/dashboard`, `/workspace/folder/[folderId]`):**
  - Organize each course as a **Workspace** containing 1 or many lecture PDFs (`<= 25 MB`, `<= 150 pages`, SHA-256 deduplication, **0 AI calls on upload**). Quick-uploading a PDF from Home or Library automatically wraps it into a fresh Workspace.
  - **Sources Sidebar & Multi-Source Checkboxes:** Click any file to read it in the center stage, or tick **1 to 8 PDFs** to steer AI Q&A, Summary, Mindmap, and Study Pack scope automatically.
  - **Zero-Cost `Resume` Tab:** Remembers up to 5 recently visited Workspaces (exact file & page number) directly in browser `localStorage` so students jump back to their desk in one click.
- **Streamlined Full-Width Virtualized PDF Reader:**
  - **Virtualized Reading Stage:** Uses `IntersectionObserver` to mount only pages near the viewport (keeping memory low on 100–150 page textbooks) while keeping PDF paper clean and light even in Dark Mode.
  - **Inline Ask AI & Chat History Sync:** Highlight text on any PDF to open a compact **Ask AI** sticky-note popover (Explain, Summarize, Make Flashcard, or custom question) right beside the passage — every exchange syncs automatically into full conversation history.
  - **4-Color Highlight Notes (`Notes (N)` Toolbar Drawer):** Highlight text and pin personal or group notes in Yellow, Mint, Blue, or Pink with normalized `[0, 1]` coordinates; manage and jump to notes via the slide-over `Notes (N)` drawer right on the PDF toolbar.
  - **3-Tier PyMuPDF Click-to-Highlight (`[p. X]`):** Clicking any citation badge scrolls smoothly and draws normalized `[0, 1]` bounding boxes on an independent overlay layer (immune to 2-column layouts, rotation, and zoom) with automatic **`exact` → `block` → `page`** fallback.
- **4 Full-Screen Study Modes (Single PDF & Multi-Document 2–8 PDF Synthesis):**
  - **Cited Q&A (`SylloKite AI`):** Collapsible, resizable Q&A panel supporting deep single-document Q&A (Adaptive Context `<= 30k` tokens full text / `> 30k` filtered pages + cross-lingual expansion) and cross-document Q&A across 2–8 checked PDFs (`POST /api/folders/{folder_id}/chat`) with clickable IEEE `[1]` citations.
  - **Summary:** Single-document (whole PDF or custom page range, cached in PostgreSQL `document_insights`) or cross-document synthesis (`POST /api/folders/{folder_id}/summary`) with clickable `[1 · p. X]` file-switching citations.
  - **Interactive SVG Mindmap:** Pan/zoom pastel concept map for 1 PDF or synthesized across 2–8 PDFs (`POST /api/folders/{folder_id}/mindmap`) where tagged nodes (`File · p. X`) switch documents and jump directly to the source page.
  - **Study Pack & Public Read-Only Links (`/pack/[id]`):** Generate single-document packs (`<= 40` pages, publishable read-only link for classmates without sign-in, Anki `.csv` export, Print/PDF) or synthesized multi-document Study Packs (`POST /api/folders/{folder_id}/study-pack` with 6–8 flashcards, 5–6 randomized quizzes, and `View source [File · p. X]` buttons). Multi-document synthesis results are cached locally in `localStorage` (up to 10 recent entries, 0 DB bytes).
- **Study Groups & Slide Notes (`/groups`, `/groups/[id]`):**
  - Create small study groups (up to **8 members**) with **4-digit numeric invite codes** (join rate-limited) and **reference-only PDF sharing** (0 Storage duplication; read-only access to shared PDFs, cached insights, and study packs).
  - Optionally share personal highlight notes per file (`share_owner_notes`) and collaborate via REST-synced group slide notes.
- **Focus Tools, Progress Charts, Settings & Built-In User Guide:**
  - **Persistent Pomodoro Timer & Notification Center:** Global `5–45 min` focus timer + `5 min` break with 3 synthesized Web Audio API ~15s melodies (with preview & instant stop), daily study goals, bell history, and paper toasts.
  - **Study Progress (`/history`):** Pure-SVG quiz score trend charts, flashcard mastery breakdown, and *Continue Studying* strip.
  - **4-Tab Account Settings (`/settings`) & Student Guide (`/guide`):** Manage profile, preferences, personal Gemini API key (BYOK), transparent AI quota usage, security, and a searchable bilingual handbook accessible via the `?` button.

---

## Architecture & Free-Tier ($0/mo) Engineering

```text
[ Browser → Next.js 16 App Router + react-pdf (Virtualized + Light-Isolated) ]
         │  HTTPS + Supabase JWT (ES256/JWKS) + optional X-Gemini-Api-Key (BYOK)
         ▼
[ FastAPI Backend (512 MB Free-Tier Safe: 50 MB PDF LRU Cache, PyMuPDF, Rate Limit) ]
         ├──▶ [ Google Gemini API (gemini-3.5-flash-lite → 3.1-flash-lite fallback) ]
         ├──▶ [ Supabase PostgreSQL + RLS ] (profiles, folders, documents, chunks,
         │                                   insights cache, packs, study groups, notes)
         └──▶ [ Supabase Private Storage ] (owner-scoped PDFs, 0 duplication on share)
```

Key design choices that keep SylloKite fast and **100% Free-Tier viable**:
- **Zero indexing latency & 0 upload AI calls:** PDFs are parsed locally page-by-page with resilient per-page `try/except` error handling (broken math fonts never crash uploads) and **zero server-side image rendering**.
- **512 MB RAM protection:** Disk/memory PDF LRU cache capped at **`50 MB`**, single-handle PyMuPDF lookup across citation batches, **0 `pymupdf.open` calls** on all multi-document endpoints (reading strictly from pre-extracted `document_chunks` within a `32,000`-char budget), and browser-side PDF virtualization.
- **AI reliability & quota protection:** Enforces `response_mime_type="application/json"` on structured Gemini calls, auto-switches from `gemini-3.5-flash-lite` to `gemini-3.1-flash-lite` on `429/503/5xx/timeout` (+ 1s retry), rescues plain-text replies, caches single-doc insights in PostgreSQL and multi-doc synthesis in `localStorage`, and protects the shared key via `usage_counters` rate limits (`500 RPD / 15 RPM`) while **BYOK (`X-Gemini-Api-Key`)** bypasses server limits.
- **Zero paid realtime infrastructure:** Study Groups & Slide Notes use pure REST + manual refresh (no WebSockets, Redis, or background queues) and reference-only document sharing (0 duplicated Storage bytes).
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
   - `supabase/migrations/006_highlight_notes_and_groups.sql`
   - See [supabase/README.md](supabase/README.md) for bucket setup (`syllokite-pdfs`, private).
2. **Backend (`backend/`):**
   - Create a virtual environment `.venv` and install dependencies (`pip install -r requirements.txt`).
   - Copy `backend/.env.example` to `backend/.env` and fill in `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `PDF_TICKET_SECRET` (32+ random chars), `GEMINI_API_KEY`, `GEMINI_MODEL_FAST=gemini-3.5-flash-lite`, and `GEMINI_MODEL_FALLBACK=gemini-3.1-flash-lite`.
3. **Frontend (`frontend/`):**
   - Run `npm ci`.
   - Copy `frontend/.env.example` to `frontend/.env.local` and set `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. **Run locally:**
   - **Windows:** run `.\dev.ps1` from the repository root.
   - **macOS / Linux:** run `.venv/bin/python -m uvicorn app.main:app --reload --port 8000 --no-access-log` in `backend/` and `npm run dev` in `frontend/`.
   - Open `http://localhost:3000`.

### Verification Commands

- **Backend tests (59 tests):** `backend/.venv/Scripts/python.exe -m pytest -q` (from `backend/`)
- **Frontend checks:** `npm run lint`, `npx tsc --noEmit`, `npm run build` (from `frontend/`)

---

## AI Disclosure

Per **Cosmo Hacks 2026** guidelines:
- **Development Assistance:** **Antigravity** was used to assist with architecture design, UI/UX iteration, refactoring, and automated test generation.
- **Runtime AI:** SylloKite uses **Google Gemini (`gemini-3.5-flash-lite` with `gemini-3.1-flash-lite` fallback)** via `google-genai` for single- and multi-document page-cited Q&A, summaries, interactive mindmaps, and study pack generation, with deterministic offline fallbacks when no API key is configured.

---

## Future Roadmap (v2.0)

- Enable `pgvector` (`vector(768)` via `gemini-embedding-001`, schema slot pre-reserved in `document_chunks`) for semantic retrieval on large multi-textbook corpora.
- Agentic Study Planner & Spaced Repetition (FSRS) scheduling.
- Timed Exam Simulator mode with per-topic mastery diagnostics.
