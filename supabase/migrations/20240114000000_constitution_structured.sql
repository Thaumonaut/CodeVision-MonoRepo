-- =============================================================================
-- Constitution: migrate from text to jsonb (5 keys: architectural, security,
-- design_system, testing, immutability). Heuristic mapping of legacy content.
-- Every row yields all five keys; unmatched sections set to ''; fallback to architectural.
-- =============================================================================

ALTER TABLE project_context
  ALTER COLUMN constitution TYPE jsonb
  USING (
    CASE
      WHEN constitution IS NULL OR trim(constitution::text) = '' THEN
        jsonb_build_object(
          'architectural', '',
          'security', '',
          'design_system', '',
          'testing', '',
          'immutability', ''
        )
      WHEN constitution::text ~* 'security|auth|permission|access.?control' THEN
        jsonb_build_object(
          'architectural', '',
          'security', trim(constitution::text),
          'design_system', '',
          'testing', '',
          'immutability', ''
        )
      WHEN constitution::text ~* 'design|ui|component|style|design.?system' THEN
        jsonb_build_object(
          'architectural', '',
          'security', '',
          'design_system', trim(constitution::text),
          'testing', '',
          'immutability', ''
        )
      WHEN constitution::text ~* 'test|qa|coverage|testing' THEN
        jsonb_build_object(
          'architectural', '',
          'security', '',
          'design_system', '',
          'testing', trim(constitution::text),
          'immutability', ''
        )
      WHEN constitution::text ~* 'immutab|immutable|read.?only|mutat' THEN
        jsonb_build_object(
          'architectural', '',
          'security', '',
          'design_system', '',
          'testing', '',
          'immutability', trim(constitution::text)
        )
      ELSE
        jsonb_build_object(
          'architectural', trim(constitution::text),
          'security', '',
          'design_system', '',
          'testing', '',
          'immutability', ''
        )
    END
  );
