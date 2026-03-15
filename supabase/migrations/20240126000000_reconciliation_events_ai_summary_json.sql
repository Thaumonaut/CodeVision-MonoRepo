-- Add ai_summary_json column to reconciliation_events for caching LLM diff summaries
ALTER TABLE reconciliation_events ADD COLUMN IF NOT EXISTS ai_summary_json jsonb DEFAULT NULL;

-- Allow org members to update ai_summary_json (used to cache AI-generated diff summaries from the extension host)
CREATE POLICY "reconciliation_events_update_ai_summary_member"
  ON reconciliation_events FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM team_members
    WHERE user_id = auth.uid() AND org_id = reconciliation_events.org_id
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM team_members
    WHERE user_id = auth.uid() AND org_id = reconciliation_events.org_id
  ));
