BEGIN;

CREATE TABLE IF NOT EXISTS public.study_groups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    subject text NULL CHECK (subject IS NULL OR char_length(btrim(subject)) <= 80),
    invite_code text NOT NULL UNIQUE CHECK (char_length(invite_code) BETWEEN 6 AND 12),
    max_members int NOT NULL DEFAULT 6 CHECK (max_members BETWEEN 2 AND 6),
    owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS study_groups_owner_created_idx
    ON public.study_groups (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.study_group_members (
    group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS study_group_members_user_group_idx
    ON public.study_group_members (user_id, group_id);

CREATE TABLE IF NOT EXISTS public.study_group_documents (
    group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
    document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    shared_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    shared_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, document_id)
);

CREATE INDEX IF NOT EXISTS study_group_documents_doc_group_idx
    ON public.study_group_documents (document_id, group_id);

CREATE TABLE IF NOT EXISTS public.slide_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
    document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    page_number int NOT NULL CHECK (page_number >= 1),
    author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    author_name text NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 80),
    content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 500),
    color text NOT NULL DEFAULT 'yellow' CHECK (color IN ('yellow', 'mint', 'sky')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS slide_notes_group_doc_page_created_idx
    ON public.slide_notes (group_id, document_id, page_number, created_at DESC);

-- Helper function with SECURITY DEFINER to check membership without recursive RLS checks.
CREATE OR REPLACE FUNCTION public.syllokite_is_group_member(p_group uuid, p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.study_group_members
        WHERE group_id = p_group
          AND user_id = p_user
    );
$$;

REVOKE EXECUTE ON FUNCTION public.syllokite_is_group_member(uuid, uuid)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.syllokite_is_group_member(uuid, uuid)
    TO authenticated, service_role;

ALTER TABLE public.study_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_group_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.slide_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.study_groups, public.study_group_members,
    public.study_group_documents, public.slide_notes
    FROM anon, authenticated;
GRANT ALL ON public.study_groups, public.study_group_members,
    public.study_group_documents, public.slide_notes
    TO service_role;
GRANT SELECT ON public.study_groups, public.study_group_members,
    public.study_group_documents, public.slide_notes
    TO authenticated;

DROP POLICY IF EXISTS study_groups_member_select ON public.study_groups;
CREATE POLICY study_groups_member_select ON public.study_groups
FOR SELECT TO authenticated
USING (
    owner_id = (SELECT auth.uid())
    OR public.syllokite_is_group_member(id, (SELECT auth.uid()))
);

DROP POLICY IF EXISTS study_group_members_member_select ON public.study_group_members;
CREATE POLICY study_group_members_member_select ON public.study_group_members
FOR SELECT TO authenticated
USING (
    user_id = (SELECT auth.uid())
    OR public.syllokite_is_group_member(group_id, (SELECT auth.uid()))
);

DROP POLICY IF EXISTS study_group_documents_member_select ON public.study_group_documents;
CREATE POLICY study_group_documents_member_select ON public.study_group_documents
FOR SELECT TO authenticated
USING (public.syllokite_is_group_member(group_id, (SELECT auth.uid())));

DROP POLICY IF EXISTS slide_notes_member_select ON public.slide_notes;
CREATE POLICY slide_notes_member_select ON public.slide_notes
FOR SELECT TO authenticated
USING (public.syllokite_is_group_member(group_id, (SELECT auth.uid())));

-- Supplementary read-only SELECT policies for group members on shared documents,
-- their cached insights, and study packs (existing owner policies remain intact).
DROP POLICY IF EXISTS documents_group_member_read ON public.documents;
CREATE POLICY documents_group_member_read ON public.documents
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.study_group_documents sgd
        WHERE sgd.document_id = public.documents.id
          AND public.syllokite_is_group_member(sgd.group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS document_insights_group_member_read ON public.document_insights;
CREATE POLICY document_insights_group_member_read ON public.document_insights
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.study_group_documents sgd
        WHERE sgd.document_id = public.document_insights.document_id
          AND public.syllokite_is_group_member(sgd.group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS study_packs_group_member_read ON public.study_packs;
CREATE POLICY study_packs_group_member_read ON public.study_packs
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.study_group_documents sgd
        WHERE sgd.document_id = public.study_packs.document_id
          AND public.syllokite_is_group_member(sgd.group_id, (SELECT auth.uid()))
    )
);

COMMIT;
