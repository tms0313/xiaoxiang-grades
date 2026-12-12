-- Track each authenticated browser session independently.
CREATE TABLE IF NOT EXISTS public.user_activity (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS user_activity_user_id_last_activity_idx
  ON public.user_activity (user_id, last_activity_at DESC);

ALTER TABLE public.user_activity ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.user_activity TO authenticated;

DROP POLICY IF EXISTS user_activity_read_own ON public.user_activity;
CREATE POLICY user_activity_read_own
  ON public.user_activity FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_activity_insert_own ON public.user_activity;
CREATE POLICY user_activity_insert_own
  ON public.user_activity FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_activity_update_own ON public.user_activity;
CREATE POLICY user_activity_update_own
  ON public.user_activity FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS user_activity_admin_read ON public.user_activity;
CREATE POLICY user_activity_admin_read
  ON public.user_activity FOR SELECT TO authenticated
  USING (is_admin());
