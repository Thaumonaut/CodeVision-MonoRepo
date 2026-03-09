-- Add explicit session-to-handoff relationship so feature list rows are built
-- by key-based join instead of positional pairing.
ALTER TABLE feature_sessions
  ADD COLUMN IF NOT EXISTS handoff_id uuid REFERENCES handoff_packages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_feature_sessions_handoff_id ON feature_sessions (handoff_id);
