-- Join links table for invite-by-link functionality
CREATE TABLE join_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  default_role text NOT NULL CHECK (default_role IN ('pm', 'engineer', 'admin')),
  token       uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  created_by  uuid NOT NULL REFERENCES auth.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz,
  is_active   bool NOT NULL DEFAULT true
);

ALTER TABLE join_links ENABLE ROW LEVEL SECURITY;

-- Any org member can view join links for their org
CREATE POLICY "join_links_select_member" ON join_links
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM team_members
      WHERE user_id = auth.uid()
        AND org_id = join_links.org_id
    )
  );

-- Only org admins can insert join links
CREATE POLICY "join_links_insert_admin" ON join_links
  FOR INSERT
  WITH CHECK (get_user_role(org_id) = 'admin');

-- Only org admins can update join links
CREATE POLICY "join_links_update_admin" ON join_links
  FOR UPDATE
  USING (get_user_role(org_id) = 'admin');

-- Only org admins can delete join links
CREATE POLICY "join_links_delete_admin" ON join_links
  FOR DELETE
  USING (get_user_role(org_id) = 'admin');

CREATE INDEX join_links_org_id_idx ON join_links (org_id);
CREATE INDEX join_links_token_idx ON join_links (token);
