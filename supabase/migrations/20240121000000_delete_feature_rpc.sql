-- =============================================================================
-- RPC: delete_feature_by_chronicle — atomic pre-check, document cleanup, chronicle delete
-- =============================================================================

CREATE OR REPLACE FUNCTION delete_feature_by_chronicle(p_chronicle_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_document_ids uuid[];
BEGIN
  -- Pre-check: block if any active handoff exists
  IF EXISTS (
    SELECT 1 FROM handoff_packages
    WHERE chronicle_id = p_chronicle_id
      AND status IN ('queued', 'activating', 'active', 'reconciling')
  ) THEN
    RAISE EXCEPTION 'Cannot delete: an active handoff exists. Cancel or archive the handoff first.';
  END IF;

  -- Chronicle + all PRD ids for this chronicle (document-scoped tables reference these)
  SELECT array_agg(id) INTO v_document_ids FROM prds WHERE chronicle_id = p_chronicle_id;
  v_document_ids := array_prepend(p_chronicle_id, COALESCE(v_document_ids, ARRAY[]::uuid[]));

  -- Document-scoped cleanup; each delete is validated (any failure aborts transaction)
  DELETE FROM document_review_requests WHERE document_id = ANY(v_document_ids);
  DELETE FROM document_export_jobs WHERE document_id = ANY(v_document_ids);
  DELETE FROM document_patch_conflicts WHERE document_id = ANY(v_document_ids);
  DELETE FROM chat_sessions WHERE document_id = ANY(v_document_ids);

  -- Chronicle delete (CASCADE will remove prds, handoff_packages, etc.)
  DELETE FROM chronicles WHERE id = p_chronicle_id;
END;
$$;

REVOKE ALL ON FUNCTION delete_feature_by_chronicle(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION delete_feature_by_chronicle(uuid) TO service_role;
