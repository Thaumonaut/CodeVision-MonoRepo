-- Engineer session state: per-org, per-engineer active feature session.
-- Used by the extension to persist and restore the selected feature context.
CREATE TABLE engineer_session_state (
  org_id                     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  engineer_id                 uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  active_feature_session_id   uuid REFERENCES feature_sessions(id) ON DELETE SET NULL,
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, engineer_id)
);

CREATE INDEX idx_engineer_session_state_engineer_org
  ON engineer_session_state (engineer_id, org_id);

ALTER TABLE engineer_session_state ENABLE ROW LEVEL SECURITY;

-- Engineers can only select/insert/update their own row within an org.
CREATE POLICY "engineer_session_state_select_own"
  ON engineer_session_state FOR SELECT
  USING (engineer_id = auth.uid());

CREATE POLICY "engineer_session_state_insert_own"
  ON engineer_session_state FOR INSERT
  WITH CHECK (engineer_id = auth.uid());

CREATE POLICY "engineer_session_state_update_own"
  ON engineer_session_state FOR UPDATE
  USING (engineer_id = auth.uid())
  WITH CHECK (engineer_id = auth.uid());
