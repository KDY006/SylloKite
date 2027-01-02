BEGIN;

-- 1. Optimize usage_counters cleanup by indexing expires_at (prevents expired bucket accumulation)
CREATE INDEX IF NOT EXISTS idx_usage_counters_expires_at
    ON public.usage_counters (expires_at);

-- 2. Reference-only shared Workspaces inside Study Groups (0 duplicated PDF files)
CREATE TABLE IF NOT EXISTS public.study_group_folders (
    group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
    folder_id uuid NOT NULL REFERENCES public.folders(id) ON DELETE CASCADE,
    shared_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    share_owner_notes boolean NOT NULL DEFAULT false,
    shared_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, folder_id)
);

CREATE INDEX IF NOT EXISTS idx_study_group_folders_folder_group
    ON public.study_group_folders (folder_id, group_id);

-- 3. Single-row cached synthesized insights per Workspace (1 Workspace = 1 row max)
CREATE TABLE IF NOT EXISTS public.folder_insights (
    folder_id uuid PRIMARY KEY REFERENCES public.folders(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    summary_json jsonb NULL,
    mindmap_json jsonb NULL,
    study_pack_json jsonb NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Enable non-recursive RLS & minimal privileges on new tables
ALTER TABLE public.study_group_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folder_insights ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.study_group_folders, public.folder_insights
    FROM anon, authenticated;
GRANT ALL ON public.study_group_folders, public.folder_insights
    TO service_role;
GRANT SELECT ON public.study_group_folders
    TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.folder_insights
    TO authenticated;

DROP POLICY IF EXISTS study_group_folders_member_select ON public.study_group_folders;
CREATE POLICY study_group_folders_member_select ON public.study_group_folders
FOR SELECT TO authenticated
USING (public.syllokite_is_group_member(group_id, (SELECT auth.uid())));

DROP POLICY IF EXISTS folder_insights_owner_all ON public.folder_insights;
CREATE POLICY folder_insights_owner_all ON public.folder_insights
FOR ALL TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS folder_insights_group_member_read ON public.folder_insights;
CREATE POLICY folder_insights_group_member_read ON public.folder_insights
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.study_group_folders sgf
        WHERE sgf.folder_id = public.folder_insights.folder_id
          AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
    )
);

-- 5. Supplementary read-only SELECT policies for group members on shared Workspaces & their contents
DROP POLICY IF EXISTS folders_group_member_read ON public.folders;
CREATE POLICY folders_group_member_read ON public.folders
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.study_group_folders sgf
        WHERE sgf.folder_id = public.folders.id
          AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS documents_folder_group_member_read ON public.documents;
CREATE POLICY documents_folder_group_member_read ON public.documents
FOR SELECT TO authenticated
USING (
    public.documents.folder_id IS NOT NULL
    AND EXISTS (
        SELECT 1
        FROM public.study_group_folders sgf
        WHERE sgf.folder_id = public.documents.folder_id
          AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS document_chunks_folder_group_member_read ON public.document_chunks;
CREATE POLICY document_chunks_folder_group_member_read ON public.document_chunks
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.documents d
        JOIN public.study_group_folders sgf ON sgf.folder_id = d.folder_id
        WHERE d.id = public.document_chunks.document_id
          AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS document_insights_folder_group_member_read ON public.document_insights;
CREATE POLICY document_insights_folder_group_member_read ON public.document_insights
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.documents d
        JOIN public.study_group_folders sgf ON sgf.folder_id = d.folder_id
        WHERE d.id = public.document_insights.document_id
          AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS study_packs_folder_group_member_read ON public.study_packs;
CREATE POLICY study_packs_folder_group_member_read ON public.study_packs
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.documents d
        JOIN public.study_group_folders sgf ON sgf.folder_id = d.folder_id
        WHERE d.id = public.study_packs.document_id
          AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
    )
);

-- 6. Extend slide_notes RLS policies to include files inside shared Workspaces
DROP POLICY IF EXISTS slide_notes_member_select ON public.slide_notes;
CREATE POLICY slide_notes_member_select ON public.slide_notes
FOR SELECT TO authenticated
USING (
    (group_id IS NULL AND author_id = (SELECT auth.uid()))
    OR (
        group_id IS NOT NULL
        AND public.syllokite_is_group_member(group_id, (SELECT auth.uid()))
    )
    OR (
        group_id IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.study_group_documents sgd
            JOIN public.documents d ON d.id = sgd.document_id
            WHERE sgd.document_id = public.slide_notes.document_id
              AND sgd.share_owner_notes = true
              AND d.user_id = public.slide_notes.author_id
              AND public.syllokite_is_group_member(sgd.group_id, (SELECT auth.uid()))
        )
    )
    OR (
        group_id IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.documents d
            JOIN public.study_group_folders sgf ON sgf.folder_id = d.folder_id
            WHERE d.id = public.slide_notes.document_id
              AND sgf.share_owner_notes = true
              AND d.user_id = public.slide_notes.author_id
              AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
        )
    )
);

DROP POLICY IF EXISTS slide_notes_member_insert ON public.slide_notes;
CREATE POLICY slide_notes_member_insert ON public.slide_notes
FOR INSERT TO authenticated
WITH CHECK (
    (
        author_id = (SELECT auth.uid())
        AND group_id IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.documents d
            WHERE d.id = public.slide_notes.document_id
              AND (
                  d.user_id = (SELECT auth.uid())
                  OR EXISTS (
                      SELECT 1
                      FROM public.study_group_documents sgd
                      WHERE sgd.document_id = d.id
                        AND public.syllokite_is_group_member(sgd.group_id, (SELECT auth.uid()))
                  )
                  OR (
                      d.folder_id IS NOT NULL
                      AND EXISTS (
                          SELECT 1
                          FROM public.study_group_folders sgf
                          WHERE sgf.folder_id = d.folder_id
                            AND public.syllokite_is_group_member(sgf.group_id, (SELECT auth.uid()))
                      )
                  )
              )
        )
    )
    OR (
        author_id = (SELECT auth.uid())
        AND group_id IS NOT NULL
        AND public.syllokite_is_group_member(group_id, (SELECT auth.uid()))
    )
);

COMMIT;
