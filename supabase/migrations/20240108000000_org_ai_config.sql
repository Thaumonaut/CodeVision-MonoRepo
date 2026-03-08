-- ---------------------------------------------------------------------------
-- org_ai_config: per-org LLM provider configuration
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS org_ai_config (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider      text NOT NULL DEFAULT 'openrouter',
  model         text NOT NULL DEFAULT 'anthropic/claude-3-5-sonnet',
  -- TODO: encrypt with AES-256-GCM using ENCRYPTION_KEY env var before production
  api_key_encrypted text,
  base_url      text,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id)
);

CREATE INDEX IF NOT EXISTS org_ai_config_org_id_idx ON org_ai_config (org_id);

ALTER TABLE org_ai_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_ai_config_admin_all"
  ON org_ai_config
  FOR ALL
  USING (get_user_role(org_id) = 'admin')
  WITH CHECK (get_user_role(org_id) = 'admin');
