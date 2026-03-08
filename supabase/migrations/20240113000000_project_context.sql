-- =============================================================================
-- Project Context: brief, constitution, tech stack, personas per project
-- =============================================================================

CREATE TABLE project_context (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  brief        text,
  constitution text,
  tech_stack   text[],
  personas     jsonb,
  version      int NOT NULL DEFAULT 1,
  updated_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ON project_context (project_id);
CREATE INDEX ON project_context (org_id);

ALTER TABLE project_context ENABLE ROW LEVEL SECURITY;

-- SELECT: allow any team member of the same org
CREATE POLICY "project_context_select_own_org"
  ON project_context FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = project_context.org_id
    )
  );

-- INSERT: pm or admin, or service_role (for createProject)
CREATE POLICY "project_context_insert_pm_admin"
  ON project_context FOR INSERT
  WITH CHECK (
    auth.role() = 'service_role'
    OR get_user_role(org_id) IN ('pm', 'admin')
  );

-- UPDATE: pm or admin
CREATE POLICY "project_context_update_pm_admin"
  ON project_context FOR UPDATE
  USING (get_user_role(org_id) IN ('pm', 'admin'));
