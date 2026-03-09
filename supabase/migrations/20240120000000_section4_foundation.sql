-- =============================================================================
-- Section 4 Foundation: wizard enum, FK CASCADE, user_google_tokens, delete guard
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Block 1: Add wizard to chronicle_status
-- ---------------------------------------------------------------------------
ALTER TYPE chronicle_status ADD VALUE IF NOT EXISTS 'wizard';

-- ---------------------------------------------------------------------------
-- Block 2: FK CASCADE changes (idempotent: DROP IF EXISTS then ADD)
-- ---------------------------------------------------------------------------
ALTER TABLE prds
  DROP CONSTRAINT IF EXISTS prds_chronicle_id_fkey,
  ADD CONSTRAINT prds_chronicle_id_fkey
    FOREIGN KEY (chronicle_id) REFERENCES chronicles(id) ON DELETE CASCADE;

ALTER TABLE handoff_packages
  DROP CONSTRAINT IF EXISTS handoff_packages_chronicle_id_fkey,
  ADD CONSTRAINT handoff_packages_chronicle_id_fkey
    FOREIGN KEY (chronicle_id) REFERENCES chronicles(id) ON DELETE CASCADE;

ALTER TABLE handoff_packages
  DROP CONSTRAINT IF EXISTS handoff_packages_prd_id_fkey,
  ADD CONSTRAINT handoff_packages_prd_id_fkey
    FOREIGN KEY (prd_id) REFERENCES prds(id) ON DELETE CASCADE;

ALTER TABLE erds
  DROP CONSTRAINT IF EXISTS erds_handoff_id_fkey,
  ADD CONSTRAINT erds_handoff_id_fkey
    FOREIGN KEY (handoff_id) REFERENCES handoff_packages(id) ON DELETE CASCADE;

ALTER TABLE specs
  DROP CONSTRAINT IF EXISTS specs_erd_id_fkey,
  ADD CONSTRAINT specs_erd_id_fkey
    FOREIGN KEY (erd_id) REFERENCES erds(id) ON DELETE CASCADE;

ALTER TABLE tasks
  DROP CONSTRAINT IF EXISTS tasks_spec_id_fkey,
  ADD CONSTRAINT tasks_spec_id_fkey
    FOREIGN KEY (spec_id) REFERENCES specs(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- Block 3: user_google_tokens table (idempotent)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_google_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
  access_token  text NOT NULL,
  refresh_token text,
  token_expiry  timestamptz NOT NULL,
  scopes        text[],
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE user_google_tokens ENABLE ROW LEVEL SECURITY;

-- Policies: drop if exists then create (idempotent)
DROP POLICY IF EXISTS "user_google_tokens_select_own" ON user_google_tokens;
CREATE POLICY "user_google_tokens_select_own"
  ON user_google_tokens FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "user_google_tokens_insert_own" ON user_google_tokens;
CREATE POLICY "user_google_tokens_insert_own"
  ON user_google_tokens FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_google_tokens_update_own" ON user_google_tokens;
CREATE POLICY "user_google_tokens_update_own"
  ON user_google_tokens FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "user_google_tokens_select_service_role" ON user_google_tokens;
CREATE POLICY "user_google_tokens_select_service_role"
  ON user_google_tokens FOR SELECT
  USING (auth.role() = 'service_role');

-- ---------------------------------------------------------------------------
-- Block 4: Chronicle delete guard trigger (idempotent)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION check_chronicle_delete_allowed()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM handoff_packages
    WHERE chronicle_id = OLD.id
      AND status IN ('queued', 'activating', 'active', 'reconciling')
  ) THEN
    RAISE EXCEPTION 'Cannot delete chronicle: an active handoff package exists. Cancel or archive the handoff first.';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS chronicle_delete_guard ON chronicles;
CREATE TRIGGER chronicle_delete_guard
  BEFORE DELETE ON chronicles
  FOR EACH ROW
  EXECUTE FUNCTION check_chronicle_delete_allowed();
