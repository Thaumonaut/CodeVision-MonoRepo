-- Migration: tasks_delete_policy
-- Purpose: Allow authenticated org members to delete tasks by traversing the
-- join chain tasks → specs → erds → handoff_packages → team_members.
-- This mirrors the sequential ownership checks performed at the application
-- layer in WebviewBridge.handleDeleteTask before issuing the DELETE.

CREATE POLICY "tasks_delete_org_member"
  ON tasks FOR DELETE
  USING (
    EXISTS (
      SELECT 1
      FROM specs s
      JOIN erds e ON e.id = s.erd_id
      JOIN handoff_packages hp ON hp.id = e.handoff_id
      JOIN team_members tm ON tm.org_id = hp.org_id
      WHERE s.id = tasks.spec_id
        AND tm.user_id = auth.uid()
    )
  );
