-- =============================================================================
-- Org Settings: web_access_mode column on organizations
-- =============================================================================

-- Add web_access_mode to organizations.
-- null  → open access (default, no restriction)
-- 'pm_only' → restricted; only pm and admin roles can access the web app
ALTER TABLE organizations
  ADD COLUMN web_access_mode text DEFAULT NULL;

-- RLS: allow admins of the org to update web_access_mode (and any other org fields)
-- The existing "organizations_update_admin" policy already covers UPDATE using
-- get_user_role(id) = 'admin', so no new policy is needed — the column is
-- automatically covered by the existing UPDATE policy.
