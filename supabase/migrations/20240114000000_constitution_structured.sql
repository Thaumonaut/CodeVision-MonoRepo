-- =============================================================================
-- Constitution: migrate from text to jsonb (5 keys: architectural, security,
-- design_system, testing, immutability). Heuristic mapping of legacy content.
-- =============================================================================

ALTER TABLE project_context
  ALTER COLUMN constitution TYPE jsonb
  USING (
    CASE
      WHEN constitution IS NULL OR constitution = '' THEN '{}'::jsonb
      WHEN constitution ~* 'security|auth|permission|access.?control' THEN
        jsonb_build_object('security', constitution)
      WHEN constitution ~* 'design|ui|component|style|design.?system' THEN
        jsonb_build_object('design_system', constitution)
      WHEN constitution ~* 'test|qa|coverage|testing' THEN
        jsonb_build_object('testing', constitution)
      WHEN constitution ~* 'immutab|immutable|read.?only|mutat' THEN
        jsonb_build_object('immutability', constitution)
      ELSE
        jsonb_build_object('architectural', constitution)
    END
  );
