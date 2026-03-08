-- ---------------------------------------------------------------------------
-- Migration: engineer activation RLS on handoff_packages
-- Allows engineers (and admins) in the same org to update the activation-
-- related columns on handoff packages. Without this policy the engineer
-- user-session client is blocked by the existing admin-only UPDATE policy.
-- ---------------------------------------------------------------------------

CREATE POLICY "handoff_packages_update_engineer_activation"
  ON handoff_packages
  FOR UPDATE
  USING (get_user_role(org_id) IN ('engineer', 'admin'));

-- Ensure the handoff_packages table is added to the Realtime publication
-- so project-scoped filters work correctly for the VS Code extension.
-- Guard against duplicate ADD TABLE (handoff_packages was already added in the
-- foundation migration; Postgres errors if the relation is already a member).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND tablename = 'handoff_packages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE handoff_packages;
  END IF;
END $$;
