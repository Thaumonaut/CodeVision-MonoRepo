-- -----------------------------------------------------------------------------
-- Fix circular INSERT policies on organizations and team_members.
--
-- Problem: the original "organizations_insert_admin" policy checks
-- get_user_role(id) on the brand-new org's UUID. Because no team_members row
-- exists yet, get_user_role() always returns NULL, making the policy an
-- accidental blanket-deny for all authenticated users. It worked only because
-- the onboarding server action uses createServiceRoleClient(), which bypasses
-- RLS entirely.
--
-- Similarly, "team_members_insert_admin" has the same circular issue for the
-- bootstrapping case (inserting the very first member of a new org).
--
-- Fix:
--   organizations INSERT → only service_role (org creation is always server-side)
--   team_members  INSERT → service_role OR existing admin of the target org
--                          (covers bootstrapping AND future invite flows)
-- -----------------------------------------------------------------------------

-- organizations: replace circular policy with explicit service-role-only guard
DROP POLICY IF EXISTS "organizations_insert_admin" ON public.organizations;

CREATE POLICY "organizations_insert_service_role"
  ON public.organizations
  FOR INSERT
  WITH CHECK (auth.role() = 'service_role');

-- team_members: add service_role as an explicit OR branch so bootstrapping
-- (first member of a new org) is always allowed, while existing-admin invites
-- continue to work via the authenticated path.
DROP POLICY IF EXISTS "team_members_insert_admin" ON public.team_members;

CREATE POLICY "team_members_insert_admin"
  ON public.team_members
  FOR INSERT
  WITH CHECK (
    auth.role() = 'service_role'
    OR get_user_role(org_id) = 'admin'
  );
