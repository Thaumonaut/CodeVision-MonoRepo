-- =============================================================================
-- Fix self-referential RLS policies on team_members and organizations.
--
-- Problem: the original "team_members_select_own_org" policy checks
--
--   EXISTS (SELECT 1 FROM team_members tm WHERE tm.user_id = auth.uid() ...)
--
-- That inner subquery hits the same table, which triggers the same policy
-- again. Supabase's PostgREST layer treats this as an unresolvable loop and
-- evaluates the USING clause to false for every row — so NO authenticated
-- user can read their own memberships via the anon client.
--
-- The "organizations_select_members" policy has the same pattern:
--   EXISTS (SELECT 1 FROM team_members WHERE ...)
-- Under self-referential evaluation, team_members returns nothing, so the
-- outer EXISTS also returns false and no orgs are visible.
--
-- Fix: introduce is_org_member(), a SECURITY DEFINER function that bypasses
-- RLS when checking membership. SECURITY DEFINER functions run as the
-- function owner (postgres superuser) so the inner team_members query is
-- not subject to the policy being evaluated, breaking the loop cleanly.
-- =============================================================================

-- Helper: returns true if the calling user is a member of p_org_id.
-- SECURITY DEFINER bypasses RLS on the inner team_members query.
CREATE OR REPLACE FUNCTION is_org_member(p_org_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM team_members
    WHERE user_id = auth.uid()
      AND org_id   = p_org_id
  );
$$;

-- team_members: replace self-referential policy with is_org_member()
DROP POLICY IF EXISTS "team_members_select_own_org" ON public.team_members;

CREATE POLICY "team_members_select_own_org"
  ON public.team_members
  FOR SELECT
  USING (is_org_member(org_id));

-- organizations: replace the team_members subquery with is_org_member()
DROP POLICY IF EXISTS "organizations_select_members" ON public.organizations;

CREATE POLICY "organizations_select_members"
  ON public.organizations
  FOR SELECT
  USING (is_org_member(id));
