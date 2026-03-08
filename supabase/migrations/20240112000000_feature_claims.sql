-- feature_claims: soft engineer claims on pre-handoff features (Chronicles)

CREATE TABLE IF NOT EXISTS feature_claims (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid        NOT NULL REFERENCES organizations(id),
  feature_id    uuid        NOT NULL REFERENCES chronicles(id),
  engineer_id   uuid        NOT NULL REFERENCES auth.users(id),
  engineer_name text        NOT NULL,
  status        text        NOT NULL DEFAULT 'active',
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT feature_claims_status_check CHECK (status IN ('active', 'cleared'))
);

CREATE UNIQUE INDEX IF NOT EXISTS feature_claims_feature_engineer_uidx
  ON feature_claims (feature_id, engineer_id);

ALTER TABLE feature_claims ENABLE ROW LEVEL SECURITY;

-- Org members may read claims
CREATE POLICY "feature_claims_select_org_members"
  ON feature_claims FOR SELECT
  USING (
    org_id IN (
      SELECT org_id FROM team_members WHERE user_id = auth.uid()
    )
  );

-- Engineers may insert their own claims; admins may insert any
CREATE POLICY "feature_claims_insert_own"
  ON feature_claims FOR INSERT
  WITH CHECK (engineer_id = auth.uid());

-- Claimer may update their own row; admins may update any
CREATE POLICY "feature_claims_update_own_or_admin"
  ON feature_claims FOR UPDATE
  USING (
    engineer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = feature_claims.org_id
        AND role = 'admin'
    )
  );

-- Add to Realtime publication
ALTER PUBLICATION supabase_realtime ADD TABLE feature_claims;

-- Also publish chronicles and prds for WEB_ACTIVITY_UPDATE events
ALTER PUBLICATION supabase_realtime ADD TABLE chronicles;
ALTER PUBLICATION supabase_realtime ADD TABLE prds;
