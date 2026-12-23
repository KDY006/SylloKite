# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

University students studying from dense lecture slides and textbooks (PDFs up to 150 pages / 25 MB), as well as classmates reviewing shared study packs and Cosmo Hacks 2026 judges evaluating the product.

## Product Purpose

SylloKite turns static lecture PDFs and slide decks into an integrated study workspace with page-cited Q&A, guided Socratic hints, interactive flashcards, quick quizzes, and one-click shareable study packs.

## Positioning

Unlike generic AI chatbots that answer without page grounding or force copy-pasting between note apps, SylloKite pins every citation (`[p. X]`) to normalized PDF bounding boxes with a 3-tier fallback (`exact`, `block`, `page`) and publishes read-only study packs (`/pack/<id>`) that work for classmates with zero login.

## Operating Context

Split-screen desktop study sessions (`PDF` on the left, `Q&A` / `Study Pack` on the right), narrow mobile tab-switched study on 390px viewports, light and dark ambient environments (`data-theme`), and bilingual English/Vietnamese interfaces (defaulting to English per Cosmo Hacks 2026 rules).

## Capabilities and Constraints

- Sync local PDF parsing via PyMuPDF (0 AI calls on upload, SHA-256 deduplication, up to 25 MB / 150 pages).
- Guided/Direct Q&A with clickable page citations, plus a pre-seeded sample lecture deck that runs without external API keys.
- Scoped Study Pack generation (up to 40 pages per pack), Anki `.csv` and Markdown/Print export, Supabase Auth library (`/dashboard`) and history (`/history`), and optional session-only BYOK Gemini key (`sessionStorage`).
- Gemini live LLM synthesis and lazy slide vision are pending full connection (sample deck and local retrieval run deterministically today).

## Brand Commitments

- Name: **SylloKite** (`v1.0`).
- Language default: **English (`en`)** with runtime **Vietnamese (`vi`)** toggle.
- Themes: **Light** (default) and **Dark** (`data-theme`), with light high-contrast print output and original PDF page colors preserved.

## Evidence on Hand

- Pre-seeded 3-page sample lecture (`backend/assets/sample-lecture.pdf`) with single-column text, two-column text, and a vector diagram slide.
- Working routes: `/`, `/workspace/[id]`, `/pack/[id]`, `/login`, `/signup`, `/dashboard`, `/history`.

## Product Principles

- Keep the primary citation mechanism visible and verifiable without guessing.
- Never block evaluation or sample exploration behind forced sign-in walls.
- Maintain bilingual parity (`en` / `vi`) and readable contrast across Light, Dark, and Print modes.
- Label sample previews and in-development integrations honestly without inventing metrics.

## Accessibility & Inclusion

Full keyboard navigation (`Esc` modal dismissal, visible focus rings, logical tab order), WCAG AA contrast in both Light and Dark themes, bilingual English/Vietnamese support, and reduced-motion support.
