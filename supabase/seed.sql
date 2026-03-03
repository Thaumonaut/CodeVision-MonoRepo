-- =============================================================================
-- CodeVision Dev Seed Data
-- Idempotent: safe to re-run. All inserts use ON CONFLICT DO NOTHING.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Organization
-- ---------------------------------------------------------------------------

INSERT INTO organizations (id, name, created_at)
VALUES (
  'a1000000-0000-0000-0000-000000000001',
  'CodeVision Dev Org',
  now()
)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Auth Users
-- ---------------------------------------------------------------------------

INSERT INTO auth.users (
  id,
  email,
  email_confirmed_at,
  created_at,
  updated_at,
  raw_app_meta_data,
  raw_user_meta_data,
  is_super_admin,
  encrypted_password,
  aud,
  role
)
VALUES
  (
    'b1000000-0000-0000-0000-000000000001',
    'admin@codevision.dev',
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"name":"Dev Admin"}',
    false,
    '',
    'authenticated',
    'authenticated'
  ),
  (
    'b1000000-0000-0000-0000-000000000002',
    'pm@codevision.dev',
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"name":"Dev PM"}',
    false,
    '',
    'authenticated',
    'authenticated'
  ),
  (
    'b1000000-0000-0000-0000-000000000003',
    'engineer@codevision.dev',
    now(),
    now(),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"name":"Dev Engineer"}',
    false,
    '',
    'authenticated',
    'authenticated'
  )
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Team Members
-- ---------------------------------------------------------------------------

INSERT INTO team_members (id, org_id, user_id, role, invited_at)
VALUES
  (
    'c1000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000001',
    'b1000000-0000-0000-0000-000000000001',
    'admin',
    now()
  ),
  (
    'c1000000-0000-0000-0000-000000000002',
    'a1000000-0000-0000-0000-000000000001',
    'b1000000-0000-0000-0000-000000000002',
    'pm',
    now()
  ),
  (
    'c1000000-0000-0000-0000-000000000003',
    'a1000000-0000-0000-0000-000000000001',
    'b1000000-0000-0000-0000-000000000003',
    'engineer',
    now()
  )
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------

INSERT INTO projects (id, org_id, name, policy_profile, status, created_at)
VALUES
  (
    'd1000000-0000-0000-0000-000000000001',
    'a1000000-0000-0000-0000-000000000001',
    'Alpha MVP',
    'balanced',
    'active',
    now()
  ),
  (
    'd1000000-0000-0000-0000-000000000002',
    'a1000000-0000-0000-0000-000000000001',
    'Beta Platform',
    'balanced',
    'active',
    now()
  )
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Project Approval Config
-- PMs can self-approve chronicles; admin required for PRDs; peer review on PRDs.
-- ---------------------------------------------------------------------------

INSERT INTO project_approval_config (
  id,
  project_id,
  chronicle_self_approve_roles,
  chronicle_peer_review_required,
  prd_self_approve_roles,
  prd_peer_review_required,
  reviewer_user_ids
)
VALUES
  (
    'e1000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001',
    ARRAY['pm'],
    false,
    ARRAY['admin'],
    true,
    ARRAY['b1000000-0000-0000-0000-000000000001'::uuid]
  ),
  (
    'e1000000-0000-0000-0000-000000000002',
    'd1000000-0000-0000-0000-000000000002',
    ARRAY['pm'],
    false,
    ARRAY['admin'],
    true,
    ARRAY['b1000000-0000-0000-0000-000000000001'::uuid]
  )
ON CONFLICT DO NOTHING;

COMMIT;
