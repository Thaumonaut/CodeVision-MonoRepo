-- ai_generation_jobs: async LLM generation jobs (ERD, Spec)
-- Also relaxes erds.handoff_id nullability for web-path ERD creation.

CREATE TABLE IF NOT EXISTS ai_generation_jobs (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid        NOT NULL REFERENCES organizations(id),
  project_id     uuid        NOT NULL REFERENCES projects(id),
  chronicle_id   uuid        REFERENCES chronicles(id),
  prd_id         uuid        REFERENCES prds(id),
  job_type       text        NOT NULL,
  status         text        NOT NULL DEFAULT 'queued',
  input_json     jsonb,
  result_json    jsonb,
  error_message  text,
  claimed_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ai_generation_jobs_job_type_check CHECK (job_type IN ('erd', 'spec')),
  CONSTRAINT ai_generation_jobs_status_check   CHECK (status  IN ('queued', 'running', 'succeeded', 'failed'))
);

CREATE INDEX IF NOT EXISTS ai_generation_jobs_org_id_idx        ON ai_generation_jobs (org_id);
CREATE INDEX IF NOT EXISTS ai_generation_jobs_project_id_idx    ON ai_generation_jobs (project_id);
CREATE INDEX IF NOT EXISTS ai_generation_jobs_chronicle_id_idx  ON ai_generation_jobs (chronicle_id);
CREATE INDEX IF NOT EXISTS ai_generation_jobs_prd_id_idx        ON ai_generation_jobs (prd_id);
CREATE INDEX IF NOT EXISTS ai_generation_jobs_status_idx        ON ai_generation_jobs (status);

ALTER TABLE ai_generation_jobs ENABLE ROW LEVEL SECURITY;

-- Org members may read jobs
CREATE POLICY "ai_generation_jobs_select_org_members"
  ON ai_generation_jobs FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM team_members WHERE user_id = auth.uid()
    )
  );

-- PM, engineer, or admin may insert jobs
CREATE POLICY "ai_generation_jobs_insert_org_members"
  ON ai_generation_jobs FOR INSERT
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM team_members
      WHERE user_id = auth.uid()
        AND role IN ('pm', 'engineer', 'admin')
    )
  );

-- Only service role or admin may update jobs (service role bypasses RLS)
CREATE POLICY "ai_generation_jobs_update_admin"
  ON ai_generation_jobs FOR UPDATE
  USING (
    org_id IN (
      SELECT org_id FROM team_members
      WHERE user_id = auth.uid()
        AND role = 'admin'
    )
  );

-- Publish to Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE ai_generation_jobs;

-- Also publish erds and specs (VS Code subscribes to these per spec)
ALTER PUBLICATION supabase_realtime ADD TABLE erds;
ALTER PUBLICATION supabase_realtime ADD TABLE specs;

-- Relax erds.handoff_id to allow web-path ERD creation (not linked to a handoff)
ALTER TABLE erds ALTER COLUMN handoff_id DROP NOT NULL;

-- Add chronicle_id and prd_id columns to erds for web-path association
ALTER TABLE erds
  ADD COLUMN IF NOT EXISTS chronicle_id uuid REFERENCES chronicles(id),
  ADD COLUMN IF NOT EXISTS prd_id       uuid REFERENCES prds(id);
