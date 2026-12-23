BEGIN;

CREATE TABLE public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name text NOT NULL DEFAULT 'Student',
    is_demo boolean NOT NULL DEFAULT false,
    preferred_locale text NOT NULL DEFAULT 'en' CHECK (preferred_locale IN ('en', 'vi')),
    preferred_theme text NOT NULL DEFAULT 'light' CHECK (preferred_theme IN ('light', 'dark'))
);

INSERT INTO public.profiles (id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;

CREATE FUNCTION public.syllokite_create_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    INSERT INTO public.profiles (id, display_name)
    VALUES (NEW.id, COALESCE(NULLIF(left(btrim(NEW.raw_user_meta_data ->> 'display_name'), 80), ''), 'Student'))
    ON CONFLICT DO NOTHING;
    RETURN NEW;
END;
$$;

CREATE TRIGGER syllokite_create_profile AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.syllokite_create_profile();

CREATE FUNCTION public.syllokite_guard_demo_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = OLD.id AND is_demo) THEN
        IF TG_OP = 'DELETE' THEN
            RAISE EXCEPTION 'Demo account cannot be deleted' USING ERRCODE = '42501';
        END IF;
        IF NEW.email IS DISTINCT FROM OLD.email
            OR NEW.email_change IS DISTINCT FROM OLD.email_change
            OR NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password
            OR (NEW.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at) THEN
            RAISE EXCEPTION 'Demo account credentials cannot be changed' USING ERRCODE = '42501';
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER syllokite_guard_demo_identity
BEFORE UPDATE OF email, email_change, encrypted_password, deleted_at OR DELETE ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.syllokite_guard_demo_identity();

ALTER TABLE public.documents
    ADD COLUMN user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
    ADD COLUMN is_seed_protected boolean NOT NULL DEFAULT false,
    DROP CONSTRAINT IF EXISTS documents_sha256_key,
    ADD CONSTRAINT documents_user_sha256_key UNIQUE (user_id, sha256);
CREATE INDEX documents_user_created_idx ON public.documents (user_id, created_at DESC);

ALTER TABLE public.study_packs
    ADD COLUMN user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
    ADD COLUMN locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'vi')),
    ALTER COLUMN is_public SET DEFAULT false;
CREATE INDEX study_packs_user_created_idx ON public.study_packs (user_id, created_at DESC);
CREATE INDEX study_packs_user_range_idx
    ON public.study_packs (user_id, document_id, start_page, end_page, locale);

CREATE TABLE public.chat_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    title text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, document_id),
    UNIQUE (id, user_id)
);
CREATE INDEX chat_sessions_user_updated_idx ON public.chat_sessions (user_id, updated_at DESC);

CREATE TABLE public.chat_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('user', 'assistant')),
    mode text NOT NULL CHECK (mode IN ('direct', 'socratic')),
    content text NOT NULL,
    citations jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(citations) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (session_id, user_id) REFERENCES public.chat_sessions(id, user_id) ON DELETE CASCADE
);
CREATE INDEX chat_messages_user_session_created_idx
    ON public.chat_messages (user_id, session_id, created_at);

CREATE TABLE public.flashcard_progress (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    pack_id uuid NOT NULL REFERENCES public.study_packs(id) ON DELETE CASCADE,
    card_index integer NOT NULL CHECK (card_index >= 0),
    status text NOT NULL CHECK (status IN ('review', 'mastered')),
    review_count integer NOT NULL DEFAULT 1 CHECK (review_count > 0),
    last_reviewed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, pack_id, card_index)
);

CREATE TABLE public.quiz_attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    pack_id uuid NOT NULL REFERENCES public.study_packs(id) ON DELETE CASCADE,
    total_questions integer NOT NULL CHECK (total_questions > 0),
    score integer NOT NULL CHECK (score BETWEEN 0 AND total_questions),
    answers_json jsonb NOT NULL CHECK (jsonb_typeof(answers_json) = 'array'),
    completed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quiz_attempts_user_completed_idx ON public.quiz_attempts (user_id, completed_at DESC);

-- Stable IDs refer to the bundled, localized sample content served by FastAPI.
INSERT INTO public.documents (id, sha256, title, page_count, storage_path, is_sample, is_seed_protected, status)
VALUES ('00000000-0000-4000-8000-000000000101',
    'da1d7a0e4eeebd038ec4b067bb99eb0928447d515f4eb1ba7efe4edc4816ae44',
    'CS229 Lecture 1: Gradient Descent & Optimization', 3, 'bundled/sample-lecture.pdf', true, true, 'ready')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.study_packs (id, document_id, title, start_page, end_page, is_public, edit_token)
VALUES ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000101',
    'CS229 Lecture 1 — Core Optimization Pack', 1, 3, true, gen_random_uuid()::text)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flashcard_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_counters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles, public.documents, public.document_chunks, public.study_packs,
    public.chat_sessions, public.chat_messages, public.flashcard_progress, public.quiz_attempts,
    public.usage_counters FROM anon, authenticated;
GRANT ALL ON public.profiles, public.documents, public.document_chunks, public.study_packs,
    public.chat_sessions, public.chat_messages, public.flashcard_progress, public.quiz_attempts,
    public.usage_counters TO service_role;

GRANT SELECT ON public.profiles, public.document_chunks, public.chat_sessions, public.chat_messages,
    public.flashcard_progress, public.quiz_attempts TO authenticated;
GRANT SELECT (id, title, page_count, toc_json, token_estimate, is_scanned_like, is_sample, status, created_at)
    ON public.documents TO anon, authenticated;
GRANT SELECT (id, document_id, title, start_page, end_page, summary_md, flashcards, quizzes,
    is_public, view_count, created_at, locale) ON public.study_packs TO anon, authenticated;

CREATE POLICY profiles_owner ON public.profiles FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id);
CREATE POLICY documents_visible ON public.documents FOR SELECT TO anon, authenticated
USING (is_sample OR (SELECT auth.uid()) = user_id);
GRANT SELECT (user_id) ON public.documents TO authenticated;
CREATE POLICY document_chunks_owner ON public.document_chunks FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.documents d WHERE d.id = document_id AND d.user_id = (SELECT auth.uid())));
CREATE POLICY study_packs_visible ON public.study_packs FOR SELECT TO anon, authenticated
USING (is_public OR (SELECT auth.uid()) = user_id);
CREATE POLICY chat_sessions_owner ON public.chat_sessions FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY chat_messages_owner ON public.chat_messages FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY flashcard_progress_owner ON public.flashcard_progress FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY quiz_attempts_owner ON public.quiz_attempts FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

-- Reserve the default bucket for server-side access even if other permissive
-- storage policies exist. The application must use the server-only key.
INSERT INTO storage.buckets (id, name, public)
VALUES ('syllokite-pdfs', 'syllokite-pdfs', false)
ON CONFLICT (id) DO UPDATE SET public = false;

CREATE POLICY syllokite_private_storage ON storage.objects AS RESTRICTIVE
FOR ALL TO anon, authenticated
USING (bucket_id <> 'syllokite-pdfs') WITH CHECK (bucket_id <> 'syllokite-pdfs');

CREATE TABLE public.pdf_deletions (
    document_id uuid PRIMARY KEY,
    user_id uuid NOT NULL,
    storage_path text NOT NULL
);
ALTER TABLE public.pdf_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pdf_deletions FROM anon, authenticated;
GRANT ALL ON public.pdf_deletions TO service_role;

CREATE FUNCTION public.syllokite_queue_pdf_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF OLD.user_id IS NOT NULL THEN
        INSERT INTO public.pdf_deletions (document_id, user_id, storage_path)
        VALUES (OLD.id, OLD.user_id, OLD.storage_path);
    END IF;
    RETURN OLD;
END;
$$;

CREATE TRIGGER syllokite_queue_pdf_deletion AFTER DELETE ON public.documents
FOR EACH ROW EXECUTE FUNCTION public.syllokite_queue_pdf_deletion();

CREATE FUNCTION public.syllokite_store_document(p_doc jsonb, p_chunks jsonb)
RETURNS SETOF public.documents LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE saved public.documents;
BEGIN
    INSERT INTO public.documents (id, user_id, sha256, title, page_count, token_estimate,
        toc_json, storage_path, is_scanned_like, status, is_seed_protected)
    SELECT d.id, d.user_id, d.sha256, d.title, d.page_count, d.token_estimate,
        d.toc_json, d.storage_path, d.is_scanned_like, 'ready', COALESCE(d.is_seed_protected, false)
    FROM jsonb_populate_record(NULL::public.documents, p_doc) d
    ON CONFLICT (user_id, sha256) DO NOTHING
    RETURNING * INTO saved;

    IF FOUND THEN
        INSERT INTO public.document_chunks (document_id, page_number, chunk_index, content,
            search_text, token_count, has_visual)
        SELECT saved.id, c.page_number, c.chunk_index, c.content, c.search_text, c.token_count, c.has_visual
        FROM jsonb_populate_recordset(NULL::public.document_chunks, p_chunks) c;
        RETURN NEXT saved;
    END IF;
END;
$$;

CREATE FUNCTION public.syllokite_record_turn(p_user uuid, p_document uuid, p_title text,
    p_mode text, p_question text, p_reply text, p_citations jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE session uuid;
BEGIN
    INSERT INTO public.chat_sessions (user_id, document_id, title) VALUES (p_user, p_document, p_title)
    ON CONFLICT (user_id, document_id) DO UPDATE SET updated_at = clock_timestamp()
    RETURNING id INTO session;

    INSERT INTO public.chat_messages (session_id, user_id, role, mode, content, citations, created_at)
    VALUES (session, p_user, 'user', p_mode, p_question, '[]'::jsonb, clock_timestamp()),
           (session, p_user, 'assistant', p_mode, p_reply, p_citations, clock_timestamp() + interval '1 microsecond');
END;
$$;

CREATE FUNCTION public.syllokite_mark_card(p_user uuid, p_pack uuid, p_index integer, p_status text)
RETURNS SETOF public.flashcard_progress LANGUAGE sql SET search_path = '' AS $$
    INSERT INTO public.flashcard_progress AS f (user_id, pack_id, card_index, status)
    VALUES (p_user, p_pack, p_index, p_status)
    ON CONFLICT (user_id, pack_id, card_index) DO UPDATE SET status = EXCLUDED.status,
        review_count = f.review_count + (f.status <> EXCLUDED.status)::integer,
        last_reviewed_at = CASE WHEN f.status <> EXCLUDED.status THEN now() ELSE f.last_reviewed_at END
    RETURNING *;
$$;

CREATE FUNCTION public.syllokite_read_shared_pack(p_pack uuid)
RETURNS SETOF public.study_packs LANGUAGE sql SET search_path = '' AS $$
    UPDATE public.study_packs SET view_count = view_count + 1
    WHERE id = p_pack AND is_public
    RETURNING *;
$$;

REVOKE EXECUTE ON FUNCTION public.syllokite_create_profile(), public.syllokite_guard_demo_identity(),
    public.syllokite_queue_pdf_deletion(), public.syllokite_store_document(jsonb, jsonb),
    public.syllokite_record_turn(uuid, uuid, text, text, text, text, jsonb),
    public.syllokite_mark_card(uuid, uuid, integer, text), public.syllokite_read_shared_pack(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.syllokite_store_document(jsonb, jsonb),
    public.syllokite_record_turn(uuid, uuid, text, text, text, text, jsonb),
    public.syllokite_mark_card(uuid, uuid, integer, text), public.syllokite_read_shared_pack(uuid)
    TO service_role;

COMMIT;
