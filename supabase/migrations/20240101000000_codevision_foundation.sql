-- =============================================================================
-- CodeVision Foundation Migration
-- =============================================================================

-- ---------------------------------------------------------------------------
-- STEP 1: Custom ENUM Types
-- ---------------------------------------------------------------------------

CREATE TYPE team_role AS ENUM ('pm', 'engineer', 'admin');
CREATE TYPE policy_profile AS ENUM ('strict', 'balanced', 'relaxed');
CREATE TYPE document_type AS ENUM ('chronicle', 'prd');
CREATE TYPE chronicle_status AS ENUM ('draft', 'review', 'approving_pending_export', 'approved');
CREATE TYPE prd_status AS ENUM ('draft', 'review', 'approving_pending_export', 'approved', 'implemented');
CREATE TYPE handoff_status AS ENUM ('queued', 'activating', 'active', 'reconciling', 'archived', 'failed');
CREATE TYPE erd_status AS ENUM ('draft', 'approved', 'in_progress', 'complete');
CREATE TYPE spec_status AS ENUM ('draft', 'approved', 'implementing', 'validating', 'done');
CREATE TYPE task_status AS ENUM ('todo', 'in_progress', 'done', 'blocked', 'needs_reconciliation');
CREATE TYPE consent_tier AS ENUM ('green', 'yellow', 'red');
CREATE TYPE assignee_type AS ENUM ('ai', 'human');
CREATE TYPE conflict_status AS ENUM ('pending', 'accepted', 'rejected');
CREATE TYPE export_job_status AS ENUM ('pending', 'in_progress', 'succeeded', 'failed');
CREATE TYPE review_request_status AS ENUM ('pending', 'approved', 'returned');
CREATE TYPE reconciliation_status AS ENUM ('pending', 'in_progress', 'resolved');
CREATE TYPE loop_phase AS ENUM (
  'intent',
  'dialogue',
  'assumption_extraction',
  'constraint_validation',
  'artifact_draft',
  'human_review',
  'approved'
);

-- ---------------------------------------------------------------------------
-- STEP 2: Table Definitions
-- ---------------------------------------------------------------------------

CREATE TABLE organizations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE team_members (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  role        team_role NOT NULL,
  project_ids uuid[],
  invited_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);

CREATE TABLE projects (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name           text NOT NULL,
  repo_url       text,
  policy_profile policy_profile NOT NULL DEFAULT 'balanced',
  status         text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE project_approval_config (
  id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id                   uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE RESTRICT,
  document_type                document_type,
  chronicle_self_approve_roles text[],
  chronicle_peer_review_required boolean DEFAULT false,
  prd_self_approve_roles       text[],
  prd_peer_review_required     boolean DEFAULT false,
  reviewer_user_ids            uuid[],
  self_approve_roles           text[],
  peer_review_roles            text[]
);

CREATE TABLE chronicles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  author_id   uuid,
  reviewer_id uuid,
  title       text NOT NULL,
  content_json jsonb,
  revision    int NOT NULL DEFAULT 1,
  status      chronicle_status NOT NULL DEFAULT 'draft',
  gdoc_id     text,
  gdoc_url    text,
  version     text,
  reviewed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE prds (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  chronicle_id uuid NOT NULL REFERENCES chronicles(id) ON DELETE RESTRICT,
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  author_id    uuid,
  reviewer_id  uuid,
  title        text NOT NULL,
  content_json jsonb,
  revision     int NOT NULL DEFAULT 1,
  status       prd_status NOT NULL DEFAULT 'draft',
  version      text,
  gdoc_id      text,
  gdoc_url     text,
  reviewed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE handoff_packages (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id              uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  org_id                  uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  prd_id                  uuid NOT NULL REFERENCES prds(id) ON DELETE RESTRICT,
  chronicle_id            uuid NOT NULL REFERENCES chronicles(id) ON DELETE RESTRICT,
  status                  handoff_status NOT NULL DEFAULT 'queued',
  version                 text,
  sequence                text,
  normalized_chr_markdown text,
  normalized_prd_markdown text,
  branch_name             text,
  git_commit_sha          text,
  error_message           text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  activated_at            timestamptz,
  activated_by            uuid
);

CREATE TABLE erds (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handoff_id  uuid NOT NULL REFERENCES handoff_packages(id) ON DELETE RESTRICT,
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title       text NOT NULL,
  content_dsv text,
  status      erd_status NOT NULL DEFAULT 'draft',
  branch_name text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE specs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  erd_id      uuid NOT NULL REFERENCES erds(id) ON DELETE RESTRICT,
  project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title       text NOT NULL,
  content_dsv text,
  dsl_content text,
  status      spec_status NOT NULL DEFAULT 'draft',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tasks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  spec_id       uuid NOT NULL REFERENCES specs(id) ON DELETE RESTRICT,
  project_id    uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title         text NOT NULL,
  description   text,
  status        task_status NOT NULL DEFAULT 'todo',
  action_type   text,
  consent_tier  consent_tier NOT NULL DEFAULT 'green',
  assignee_type assignee_type NOT NULL DEFAULT 'ai',
  patch_summary text,
  commit_sha    text,
  persona       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz
);

CREATE TABLE chat_sessions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id    uuid NOT NULL,
  document_type  document_type NOT NULL,
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  messages_json  jsonb NOT NULL DEFAULT '[]',
  loop_phase     loop_phase,
  open_assumptions jsonb DEFAULT '[]',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE document_patch_conflicts (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id        uuid NOT NULL,
  document_type      document_type NOT NULL,
  org_id             uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  patch_id           text,
  patch_payload_json jsonb,
  base_revision      int,
  current_revision   int,
  section            text,
  field              text,
  value              text,
  status             conflict_status NOT NULL DEFAULT 'pending',
  resolved_by        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  resolved_at        timestamptz
);

CREATE TABLE document_export_jobs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id         uuid NOT NULL,
  document_type       document_type NOT NULL,
  org_id              uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  approval_attempt_id text,
  status              export_job_status NOT NULL DEFAULT 'pending',
  retry_count         int DEFAULT 0,
  last_error          text,
  error_message       text,
  gdoc_id             text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  completed_at        timestamptz
);

CREATE TABLE document_review_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id   uuid NOT NULL,
  document_type document_type NOT NULL,
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  requester_id  uuid,
  reviewer_id   uuid,
  status        review_request_status NOT NULL DEFAULT 'pending',
  comments      text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz
);

CREATE TABLE reconciliation_events (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handoff_package_id    uuid NOT NULL REFERENCES handoff_packages(id) ON DELETE RESTRICT,
  org_id                uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  triggering_handoff_id uuid,
  triggered_by_version  text,
  affected_task_ids     uuid[],
  affected_erd_ids      uuid[],
  status                reconciliation_status NOT NULL DEFAULT 'pending',
  policy_resolution     text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  resolved_at           timestamptz
);

CREATE TABLE session_revocations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL,
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  reason         text,
  revoked_at     timestamptz NOT NULL DEFAULT now(),
  propagated_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE context_cache (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id      uuid NOT NULL,
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  source_hash      text NOT NULL,
  digest_hash      text,
  last_injected_at timestamptz,
  changed_sections text[]
);

-- ---------------------------------------------------------------------------
-- STEP 3: Indexes
-- ---------------------------------------------------------------------------

CREATE INDEX ON team_members (org_id);
CREATE INDEX ON team_members (user_id);

CREATE INDEX ON projects (org_id);

CREATE INDEX ON chronicles (project_id);
CREATE INDEX ON chronicles (org_id);
CREATE INDEX ON chronicles (status);

CREATE INDEX ON prds (project_id);
CREATE INDEX ON prds (org_id);
CREATE INDEX ON prds (chronicle_id);
CREATE INDEX ON prds (status);

CREATE INDEX ON handoff_packages (project_id);
CREATE INDEX ON handoff_packages (org_id);
CREATE INDEX ON handoff_packages (prd_id);
CREATE INDEX ON handoff_packages (chronicle_id);
CREATE INDEX ON handoff_packages (status);

CREATE INDEX ON erds (project_id);
CREATE INDEX ON erds (org_id);
CREATE INDEX ON erds (handoff_id);

CREATE INDEX ON specs (project_id);
CREATE INDEX ON specs (org_id);
CREATE INDEX ON specs (erd_id);

CREATE INDEX ON tasks (project_id);
CREATE INDEX ON tasks (org_id);
CREATE INDEX ON tasks (spec_id);
CREATE INDEX ON tasks (status);

CREATE INDEX ON chat_sessions (document_id);
CREATE INDEX ON chat_sessions (org_id);

CREATE INDEX ON document_patch_conflicts (document_id);
CREATE INDEX ON document_patch_conflicts (org_id);
CREATE INDEX ON document_patch_conflicts (status);

CREATE INDEX ON document_export_jobs (document_id);
CREATE INDEX ON document_export_jobs (org_id);
CREATE INDEX ON document_export_jobs (status);

CREATE INDEX ON document_review_requests (document_id);
CREATE INDEX ON document_review_requests (org_id);
CREATE INDEX ON document_review_requests (reviewer_id);
CREATE INDEX ON document_review_requests (status);

CREATE INDEX ON reconciliation_events (handoff_package_id);
CREATE INDEX ON reconciliation_events (org_id);
CREATE INDEX ON reconciliation_events (status);

CREATE INDEX ON session_revocations (user_id);
CREATE INDEX ON session_revocations (org_id);

CREATE INDEX ON context_cache (document_id);
CREATE INDEX ON context_cache (org_id);

-- ---------------------------------------------------------------------------
-- STEP 4: RLS Helper Functions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION get_user_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT org_id
  FROM team_members
  WHERE user_id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION get_user_role(p_org_id uuid)
RETURNS team_role
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT role
  FROM team_members
  WHERE user_id = auth.uid()
    AND org_id = p_org_id
  LIMIT 1;
$$;

-- ---------------------------------------------------------------------------
-- STEP 4: RLS Enable
-- ---------------------------------------------------------------------------

ALTER TABLE organizations            ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_members             ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_approval_config  ENABLE ROW LEVEL SECURITY;
ALTER TABLE chronicles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE prds                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE handoff_packages         ENABLE ROW LEVEL SECURITY;
ALTER TABLE erds                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE specs                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_sessions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_patch_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_export_jobs     ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_review_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE reconciliation_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_revocations      ENABLE ROW LEVEL SECURITY;
ALTER TABLE context_cache            ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- STEP 4: RLS Policies
-- ---------------------------------------------------------------------------

-- organizations
CREATE POLICY "organizations_select_members"
  ON organizations FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = organizations.id
    )
  );

CREATE POLICY "organizations_insert_admin"
  ON organizations FOR INSERT
  WITH CHECK (get_user_role(id) = 'admin');

CREATE POLICY "organizations_update_admin"
  ON organizations FOR UPDATE
  USING (get_user_role(id) = 'admin');

-- team_members
CREATE POLICY "team_members_select_own_org"
  ON team_members FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members tm
      WHERE tm.user_id = auth.uid()
        AND tm.org_id = team_members.org_id
    )
  );

CREATE POLICY "team_members_insert_admin"
  ON team_members FOR INSERT
  WITH CHECK (get_user_role(org_id) = 'admin');

CREATE POLICY "team_members_update_admin"
  ON team_members FOR UPDATE
  USING (get_user_role(org_id) = 'admin');

CREATE POLICY "team_members_delete_admin"
  ON team_members FOR DELETE
  USING (get_user_role(org_id) = 'admin');

-- projects
CREATE POLICY "projects_select_own_org"
  ON projects FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = projects.org_id
    )
  );

CREATE POLICY "projects_insert_admin"
  ON projects FOR INSERT
  WITH CHECK (get_user_role(org_id) = 'admin');

CREATE POLICY "projects_update_admin"
  ON projects FOR UPDATE
  USING (get_user_role(org_id) = 'admin');

-- project_approval_config
CREATE POLICY "project_approval_config_select_own_org"
  ON project_approval_config FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id
        AND EXISTS (
          SELECT 1 FROM team_members
          WHERE user_id = auth.uid()
            AND org_id = p.org_id
        )
    )
  );

CREATE POLICY "project_approval_config_insert_admin"
  ON project_approval_config FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id
        AND get_user_role(p.org_id) = 'admin'
    )
  );

CREATE POLICY "project_approval_config_update_admin"
  ON project_approval_config FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM projects p
      WHERE p.id = project_id
        AND get_user_role(p.org_id) = 'admin'
    )
  );

-- chronicles
CREATE POLICY "chronicles_select_own_org"
  ON chronicles FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = chronicles.org_id
    )
  );

CREATE POLICY "chronicles_insert_pm_admin"
  ON chronicles FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('pm', 'admin'));

CREATE POLICY "chronicles_update_pm_admin"
  ON chronicles FOR UPDATE
  USING (get_user_role(org_id) IN ('pm', 'admin'));

-- prds
CREATE POLICY "prds_select_own_org"
  ON prds FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = prds.org_id
    )
  );

CREATE POLICY "prds_insert_pm_admin"
  ON prds FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('pm', 'admin'));

CREATE POLICY "prds_update_pm_admin"
  ON prds FOR UPDATE
  USING (get_user_role(org_id) IN ('pm', 'admin'));

-- handoff_packages
CREATE POLICY "handoff_packages_select_own_org"
  ON handoff_packages FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = handoff_packages.org_id
    )
  );

CREATE POLICY "handoff_packages_insert_pm_admin"
  ON handoff_packages FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

CREATE POLICY "handoff_packages_update_admin"
  ON handoff_packages FOR UPDATE
  USING (get_user_role(org_id) = 'admin');

-- erds
CREATE POLICY "erds_select_own_org"
  ON erds FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = erds.org_id
    )
  );

CREATE POLICY "erds_insert_engineer_admin"
  ON erds FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('engineer', 'admin'));

CREATE POLICY "erds_update_engineer_admin"
  ON erds FOR UPDATE
  USING (get_user_role(org_id) IN ('engineer', 'admin'));

-- specs
CREATE POLICY "specs_select_own_org"
  ON specs FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = specs.org_id
    )
  );

CREATE POLICY "specs_insert_engineer_admin"
  ON specs FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('engineer', 'admin'));

CREATE POLICY "specs_update_engineer_admin"
  ON specs FOR UPDATE
  USING (get_user_role(org_id) IN ('engineer', 'admin'));

-- tasks
CREATE POLICY "tasks_select_own_org"
  ON tasks FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = tasks.org_id
    )
  );

CREATE POLICY "tasks_insert_engineer_admin"
  ON tasks FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('engineer', 'admin'));

CREATE POLICY "tasks_update_engineer_admin"
  ON tasks FOR UPDATE
  USING (get_user_role(org_id) IN ('engineer', 'admin'));

-- chat_sessions
CREATE POLICY "chat_sessions_select_own_org"
  ON chat_sessions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = chat_sessions.org_id
    )
  );

CREATE POLICY "chat_sessions_insert_pm_engineer_admin"
  ON chat_sessions FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('pm', 'engineer', 'admin'));

CREATE POLICY "chat_sessions_update_pm_engineer_admin"
  ON chat_sessions FOR UPDATE
  USING (get_user_role(org_id) IN ('pm', 'engineer', 'admin'));

-- document_patch_conflicts
CREATE POLICY "document_patch_conflicts_select_own_org"
  ON document_patch_conflicts FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = document_patch_conflicts.org_id
    )
  );

CREATE POLICY "document_patch_conflicts_insert_pm_engineer_admin"
  ON document_patch_conflicts FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('pm', 'engineer', 'admin'));

CREATE POLICY "document_patch_conflicts_update_pm_admin"
  ON document_patch_conflicts FOR UPDATE
  USING (get_user_role(org_id) IN ('pm', 'admin'));

-- document_export_jobs
CREATE POLICY "document_export_jobs_select_own_org"
  ON document_export_jobs FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = document_export_jobs.org_id
    )
  );

CREATE POLICY "document_export_jobs_insert_service_role"
  ON document_export_jobs FOR INSERT
  WITH CHECK (auth.role() = 'service_role' OR get_user_role(org_id) = 'admin');

CREATE POLICY "document_export_jobs_update_service_role"
  ON document_export_jobs FOR UPDATE
  USING (auth.role() = 'service_role' OR get_user_role(org_id) = 'admin');

-- document_review_requests
CREATE POLICY "document_review_requests_select_own_org"
  ON document_review_requests FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = document_review_requests.org_id
    )
  );

CREATE POLICY "document_review_requests_insert_pm_admin"
  ON document_review_requests FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('pm', 'admin'));

CREATE POLICY "document_review_requests_update_pm_admin"
  ON document_review_requests FOR UPDATE
  USING (get_user_role(org_id) IN ('pm', 'admin'));

-- reconciliation_events
CREATE POLICY "reconciliation_events_select_own_org"
  ON reconciliation_events FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = reconciliation_events.org_id
    )
  );

CREATE POLICY "reconciliation_events_insert_service_role"
  ON reconciliation_events FOR INSERT
  WITH CHECK (auth.role() = 'service_role' OR get_user_role(org_id) = 'admin');

CREATE POLICY "reconciliation_events_update_service_role"
  ON reconciliation_events FOR UPDATE
  USING (auth.role() = 'service_role' OR get_user_role(org_id) = 'admin');

-- session_revocations
CREATE POLICY "session_revocations_select_service_role"
  ON session_revocations FOR SELECT
  USING (auth.role() = 'service_role');

CREATE POLICY "session_revocations_insert_admin"
  ON session_revocations FOR INSERT
  WITH CHECK (get_user_role(org_id) = 'admin');

-- context_cache
CREATE POLICY "context_cache_select_own_org"
  ON context_cache FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = context_cache.org_id
    )
  );

CREATE POLICY "context_cache_insert_own_org"
  ON context_cache FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = context_cache.org_id
    )
  );

CREATE POLICY "context_cache_update_own_org"
  ON context_cache FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = context_cache.org_id
    )
  );

-- ---------------------------------------------------------------------------
-- STEP 5: Supabase Realtime
-- ---------------------------------------------------------------------------

ALTER PUBLICATION supabase_realtime ADD TABLE handoff_packages;
ALTER PUBLICATION supabase_realtime ADD TABLE tasks;
ALTER PUBLICATION supabase_realtime ADD TABLE document_review_requests;
ALTER PUBLICATION supabase_realtime ADD TABLE document_export_jobs;
ALTER PUBLICATION supabase_realtime ADD TABLE session_revocations;
