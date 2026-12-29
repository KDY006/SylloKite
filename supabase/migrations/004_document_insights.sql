BEGIN;

CREATE TABLE IF NOT EXISTS public.document_insights (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id uuid NOT NULL UNIQUE REFERENCES public.documents(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    toc_json jsonb NULL,
    summary_md text NULL,
    mindmap_json jsonb NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_insights_user_document_idx
    ON public.document_insights (user_id, document_id);

ALTER TABLE public.document_insights ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.document_insights FROM anon, authenticated;
GRANT ALL ON public.document_insights TO service_role;
GRANT SELECT ON public.document_insights TO authenticated;

DROP POLICY IF EXISTS document_insights_owner ON public.document_insights;
CREATE POLICY document_insights_owner ON public.document_insights FOR SELECT TO authenticated
USING ((SELECT auth.uid()) = user_id);

COMMIT;
