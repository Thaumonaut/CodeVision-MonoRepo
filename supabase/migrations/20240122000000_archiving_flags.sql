-- =============================================================================
-- Archiving flags for projects, chronicles, and PRDs
-- =============================================================================

-- Projects: soft-archive support
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_projects_archived_at ON projects (archived_at);

-- Chronicles: soft-archive support
ALTER TABLE chronicles
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_chronicles_archived_at ON chronicles (archived_at);

-- PRDs: soft-archive support
ALTER TABLE prds
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_prds_archived_at ON prds (archived_at);

