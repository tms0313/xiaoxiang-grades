-- Direct client writes are revoked; activity updates are handled by the
-- SECURITY DEFINER record_session_activity() RPC, owned by postgres.
-- These client-write policies are therefore unreachable and no longer needed.
DROP POLICY IF EXISTS user_activity_insert_own ON public.user_activity;
DROP POLICY IF EXISTS user_activity_update_own ON public.user_activity;
