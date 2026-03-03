-- Allow users to read session_revocations rows targeting themselves.
-- This is required for Realtime postgres_changes subscriptions to receive
-- INSERT events filtered by user_id=eq.<userId> on the client side.

DROP POLICY IF EXISTS "session_revocations_select_service_role" ON public.session_revocations;

CREATE POLICY "session_revocations_select_service_role"
  ON public.session_revocations
  FOR SELECT
  USING (auth.role() = 'service_role');

CREATE POLICY "session_revocations_select_own_user"
  ON public.session_revocations
  FOR SELECT
  USING (user_id = auth.uid());
