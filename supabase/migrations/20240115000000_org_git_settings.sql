-- ---------------------------------------------------------------------------
-- org_git_settings: per-org branch naming and governance
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS org_git_settings (
  org_id         uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  branch_template text NOT NULL DEFAULT 'cv/{feature}/erd-{erd-id}/v1',
  preset_name    text,
  enforce_pattern boolean NOT NULL DEFAULT false,
  updated_by     uuid REFERENCES auth.users(id),
  updated_at     timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS org_git_settings_org_id_idx ON org_git_settings (org_id);

ALTER TABLE org_git_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_git_settings_admin_all"
  ON org_git_settings
  FOR ALL
  USING (get_user_role(org_id) = 'admin')
  WITH CHECK (get_user_role(org_id) = 'admin');
