-- SylloKite v1.0 Initial Schema (Cosmo Hacks 2026)
-- v2.0 (Creative AIFest 2027): enable pgvector and vector(768) column
-- CREATE EXTENSION IF NOT EXISTS vector;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Processed PDF documents (deduplicated by sha256)
CREATE TABLE IF NOT EXISTS documents (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sha256            TEXT NOT NULL UNIQUE,
    title             TEXT NOT NULL,
    page_count        INT NOT NULL CHECK (page_count BETWEEN 1 AND 150),
    token_estimate    INT NOT NULL DEFAULT 0,
    toc_json          JSONB NOT NULL DEFAULT '[]'::jsonb,
    storage_path      TEXT NOT NULL,
    is_scanned_like   BOOLEAN NOT NULL DEFAULT false,
    is_sample         BOOLEAN NOT NULL DEFAULT false,
    status            TEXT NOT NULL DEFAULT 'processing'
                      CHECK (status IN ('processing', 'ready', 'failed')),
    last_accessed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Page-level chunks (single source of truth for Adaptive Context, FTS & Lazy Vision)
CREATE TABLE IF NOT EXISTS document_chunks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_number     INT NOT NULL,
    chunk_index     INT NOT NULL DEFAULT 0,
    content         TEXT NOT NULL,
    vision_summary  TEXT NOT NULL DEFAULT '',
    vision_status   TEXT NOT NULL DEFAULT 'none'
                    CHECK (vision_status IN ('none', 'done')),
    search_text     TEXT NOT NULL,
    token_count     INT NOT NULL DEFAULT 0,
    has_visual      BOOLEAN NOT NULL DEFAULT false,
    search_vector   TSVECTOR GENERATED ALWAYS AS (
                        to_tsvector('simple', coalesce(search_text, ''))
                    ) STORED,
    -- embedding    vector(768), -- v2.0: gemini-embedding-001 (output_dimensionality=768)
    UNIQUE (document_id, page_number, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_doc_page ON document_chunks (document_id, page_number);
CREATE INDEX IF NOT EXISTS idx_chunks_search   ON document_chunks USING gin (search_vector);

-- 3. Shareable Study Packs (includes precomputed citation rects for 0ms highlight on /pack/<id>)
CREATE TABLE IF NOT EXISTS study_packs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    start_page      INT NOT NULL,
    end_page        INT NOT NULL,
    summary_md      TEXT,
    flashcards      JSONB NOT NULL DEFAULT '[]'::jsonb,
    quizzes         JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_public       BOOLEAN NOT NULL DEFAULT true,
    edit_token      VARCHAR(64) NOT NULL,
    view_count      INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_study_packs_doc_range ON study_packs (document_id, start_page, end_page);

-- 4. Persistent rate-limit counters across container restarts
CREATE TABLE IF NOT EXISTS usage_counters (
    bucket_key      TEXT PRIMARY KEY,
    count           INT NOT NULL DEFAULT 0,
    expires_at      TIMESTAMPTZ NOT NULL
);
