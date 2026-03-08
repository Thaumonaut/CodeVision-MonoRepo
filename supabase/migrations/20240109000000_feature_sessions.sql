-- Feature Sessions table for tracking PM-side pipeline stage progression.
CREATE TABLE feature_sessions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                  uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  project_id              uuid NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  current_stage           text NOT NULL DEFAULT 'chronicle',
  stage_statuses          jsonb NOT NULL DEFAULT '{}',
  policy_profile_snapshot text NOT NULL,
  created_by              uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ON feature_sessions (org_id);
CREATE INDEX ON feature_sessions (project_id);
CREATE INDEX ON feature_sessions (created_by);

ALTER TABLE feature_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "feature_sessions_select_own_org"
  ON feature_sessions FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = feature_sessions.org_id
    )
  );

CREATE POLICY "feature_sessions_insert_engineer_admin"
  ON feature_sessions FOR INSERT
  WITH CHECK (get_user_role(org_id) IN ('engineer', 'admin'));

CREATE POLICY "feature_sessions_update_engineer_admin"
  ON feature_sessions FOR UPDATE
  USING (get_user_role(org_id) IN ('engineer', 'admin'));

ALTER PUBLICATION supabase_realtime ADD TABLE feature_sessions;
