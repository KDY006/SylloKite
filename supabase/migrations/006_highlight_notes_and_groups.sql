BEGIN;

-- 1. Study groups: raise default & max_members cap to 8 and allow 4-digit numeric invite codes (keeping legacy 6-12 char codes valid)
DO $$
DECLARE
    con_name text;
BEGIN
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        WHERE c.conrelid = 'public.study_groups'::regclass
          AND c.contype = 'c'
          AND (
              pg_get_constraintdef(c.oid) ILIKE '%max_members%'
              OR pg_get_constraintdef(c.oid) ILIKE '%invite_code%'
          )
    LOOP
        EXECUTE format('ALTER TABLE public.study_groups DROP CONSTRAINT IF EXISTS %I', con_name);
    END LOOP;
END;
$$;

ALTER TABLE public.study_groups
    ALTER COLUMN max_members SET DEFAULT 8,
    ADD CONSTRAINT study_groups_max_members_check CHECK (max_members BETWEEN 2 AND 8),
    ADD CONSTRAINT study_groups_invite_code_check CHECK (char_length(invite_code) BETWEEN 4 AND 12);

-- 2. Study group documents: optional sharing of document owner's personal highlight notes
ALTER TABLE public.study_group_documents
    ADD COLUMN IF NOT EXISTS share_owner_notes BOOLEAN NOT NULL DEFAULT false;

-- 3. Slide notes: support personal notes (group_id NULL), highlighted text & normalized rects, and expanded colors
ALTER TABLE public.slide_notes
    ALTER COLUMN group_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS selected_text TEXT NULL,
    ADD COLUMN IF NOT EXISTS rects_json JSONB NULL;

DO $$
DECLARE
    con_name text;
BEGIN
    FOR con_name IN
        SELECT c.conname
        FROM pg_constraint c
        WHERE c.conrelid = 'public.slide_notes'::regclass
          AND c.contype = 'c'
          AND pg_get_constraintdef(c.oid) ILIKE '%color%'
    LOOP
        EXECUTE format('ALTER TABLE public.slide_notes DROP CONSTRAINT IF EXISTS %I', con_name);
    END LOOP;
END;
$$;

ALTER TABLE public.slide_notes
    ADD CONSTRAINT slide_notes_color_check
    CHECK (color IN ('yellow', 'mint', 'blue', 'pink', 'sky'));

CREATE INDEX IF NOT EXISTS idx_slide_notes_personal
    ON public.slide_notes (document_id, author_id, page_number)
    WHERE group_id IS NULL;

-- 4. Update non-recursive RLS policies on public.slide_notes using public.syllokite_is_group_member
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
              )
        )
    )
    OR (
        author_id = (SELECT auth.uid())
        AND group_id IS NOT NULL
        AND public.syllokite_is_group_member(group_id, (SELECT auth.uid()))
    )
);

DROP POLICY IF EXISTS slide_notes_author_or_owner_update ON public.slide_notes;
CREATE POLICY slide_notes_author_or_owner_update ON public.slide_notes
FOR UPDATE TO authenticated
USING (
    (group_id IS NULL AND author_id = (SELECT auth.uid()))
    OR (
        group_id IS NOT NULL
        AND (
            author_id = (SELECT auth.uid())
            OR EXISTS (
                SELECT 1
                FROM public.study_groups sg
                WHERE sg.id = public.slide_notes.group_id
                  AND sg.owner_id = (SELECT auth.uid())
            )
        )
    )
)
WITH CHECK (
    (group_id IS NULL AND author_id = (SELECT auth.uid()))
    OR (
        group_id IS NOT NULL
        AND (
            author_id = (SELECT auth.uid())
            OR EXISTS (
                SELECT 1
                FROM public.study_groups sg
                WHERE sg.id = public.slide_notes.group_id
                  AND sg.owner_id = (SELECT auth.uid())
            )
        )
    )
);

DROP POLICY IF EXISTS slide_notes_author_or_owner_delete ON public.slide_notes;
CREATE POLICY slide_notes_author_or_owner_delete ON public.slide_notes
FOR DELETE TO authenticated
USING (
    (group_id IS NULL AND author_id = (SELECT auth.uid()))
    OR (
        group_id IS NOT NULL
        AND (
            author_id = (SELECT auth.uid())
            OR EXISTS (
                SELECT 1
                FROM public.study_groups sg
                WHERE sg.id = public.slide_notes.group_id
                  AND sg.owner_id = (SELECT auth.uid())
            )
        )
    )
);

COMMIT;
