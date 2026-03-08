-- =============================================================================
-- Approval Workflow Migration
-- =============================================================================

-- ---------------------------------------------------------------------------
-- STEP 1: Add author_id to document_review_requests
-- ---------------------------------------------------------------------------

ALTER TABLE document_review_requests
  ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- STEP 2: RLS for project_approval_config
-- ---------------------------------------------------------------------------

ALTER TABLE project_approval_config ENABLE ROW LEVEL SECURITY;

-- Org admin can manage approval config
CREATE POLICY "approval_config_admin_all" ON project_approval_config
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM projects p
      JOIN team_members tm ON tm.org_id = p.org_id
      WHERE p.id = project_approval_config.project_id
        AND tm.user_id = auth.uid()
        AND tm.role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM projects p
      JOIN team_members tm ON tm.org_id = p.org_id
      WHERE p.id = project_approval_config.project_id
        AND tm.user_id = auth.uid()
        AND tm.role = 'admin'
    )
  );

-- All org members can SELECT approval config
CREATE POLICY "approval_config_members_select" ON project_approval_config
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM projects p
      JOIN team_members tm ON tm.org_id = p.org_id
      WHERE p.id = project_approval_config.project_id
        AND tm.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- STEP 3: RLS for document_review_requests
-- ---------------------------------------------------------------------------

ALTER TABLE document_review_requests ENABLE ROW LEVEL SECURITY;

-- Org members can see requests they are the requester or reviewer for
CREATE POLICY "review_requests_member_select" ON document_review_requests
  FOR SELECT
  USING (
    reviewer_id = auth.uid()
    OR requester_id = auth.uid()
    OR author_id = auth.uid()
  );

-- Org members can insert review requests (service role bypasses this)
CREATE POLICY "review_requests_member_insert" ON document_review_requests
  FOR INSERT
  WITH CHECK (
    requester_id = auth.uid()
  );

-- Reviewers can update their assigned requests
CREATE POLICY "review_requests_reviewer_update" ON document_review_requests
  FOR UPDATE
  USING (reviewer_id = auth.uid())
  WITH CHECK (reviewer_id = auth.uid());

-- ---------------------------------------------------------------------------
-- STEP 4: RLS for document_export_jobs
-- ---------------------------------------------------------------------------

ALTER TABLE document_export_jobs ENABLE ROW LEVEL SECURITY;

-- Org members can SELECT export jobs for their org's documents
CREATE POLICY "export_jobs_member_select" ON document_export_jobs
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM chronicles c
      JOIN team_members tm ON tm.org_id = c.org_id
      WHERE c.id = document_export_jobs.document_id
        AND tm.user_id = auth.uid()
      UNION ALL
      SELECT 1 FROM prds p
      JOIN team_members tm ON tm.org_id = p.org_id
      WHERE p.id = document_export_jobs.document_id
        AND tm.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- STEP 5: Indexes for idempotency and performance
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_export_jobs_approval_attempt_id
  ON document_export_jobs (approval_attempt_id);

CREATE INDEX IF NOT EXISTS idx_review_requests_document_id
  ON document_review_requests (document_id, status);

CREATE INDEX IF NOT EXISTS idx_review_requests_reviewer_id
  ON document_review_requests (reviewer_id, status);

-- ---------------------------------------------------------------------------
-- STEP 6: Enable Realtime on approval tables
-- ---------------------------------------------------------------------------

ALTER TABLE document_review_requests REPLICA IDENTITY FULL;
ALTER TABLE document_export_jobs REPLICA IDENTITY FULL;

-- Add tables to supabase_realtime publication (safe to run multiple times)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND tablename = 'document_review_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE document_review_requests;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND tablename = 'document_export_jobs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE document_export_jobs;
  END IF;
END $$;
