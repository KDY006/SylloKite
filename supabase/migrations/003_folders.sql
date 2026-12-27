BEGIN;

CREATE TABLE IF NOT EXISTS public.folders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    color text NOT NULL DEFAULT 'yellow' CHECK (color IN ('yellow', 'mint', 'pink', 'sky')),
    parent_id uuid NULL REFERENCES public.folders(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS folders_user_parent_idx ON public.folders (user_id, parent_id);
CREATE INDEX IF NOT EXISTS folders_user_name_idx ON public.folders (user_id, name);

ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.folders FROM anon, authenticated;
GRANT ALL ON public.folders TO service_role;
GRANT SELECT ON public.folders TO authenticated;

DROP POLICY IF EXISTS folders_owner ON public.folders;
CREATE POLICY folders_owner ON public.folders FOR SELECT TO authenticated
USING ((SELECT auth.uid()) = user_id);

ALTER TABLE public.documents
    ADD COLUMN IF NOT EXISTS folder_id uuid NULL REFERENCES public.folders(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS documents_user_folder_idx ON public.documents (user_id, folder_id);
GRANT SELECT (folder_id) ON public.documents TO authenticated;

CREATE OR REPLACE FUNCTION public.syllokite_store_document(p_doc jsonb, p_chunks jsonb)
RETURNS SETOF public.documents LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE saved public.documents;
BEGIN
    INSERT INTO public.documents (id, user_id, sha256, title, page_count, token_estimate,
        toc_json, storage_path, is_scanned_like, status, is_seed_protected, folder_id)
    SELECT d.id, d.user_id, d.sha256, d.title, d.page_count, d.token_estimate,
        d.toc_json, d.storage_path, d.is_scanned_like, 'ready', COALESCE(d.is_seed_protected, false), d.folder_id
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

REVOKE EXECUTE ON FUNCTION public.syllokite_store_document(jsonb, jsonb)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.syllokite_store_document(jsonb, jsonb)
    TO service_role;

COMMIT;
