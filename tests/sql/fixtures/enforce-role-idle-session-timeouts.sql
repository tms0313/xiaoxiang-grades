-- Exact production definition mirrored from:
-- SELECT pg_get_functiondef('public.enforce_role_idle_session_timeouts()'::regprocedure)
-- Verified against the live Supabase function on 2026-12-17.
-- Keep this fixture synchronized whenever the production function changes.
CREATE OR REPLACE FUNCTION public.enforce_role_idle_session_timeouts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_deleted_session_ids uuid[] := '{}'::uuid[];
  v_deleted_count integer := 0;
BEGIN
  WITH terminated_sessions AS (
    SELECT s.id
    FROM auth.sessions s
    WHERE EXISTS (
      SELECT 1
      FROM auth.refresh_tokens rt
      WHERE rt.session_id = s.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM auth.refresh_tokens rt
      WHERE rt.session_id = s.id
        AND COALESCE(rt.revoked, false) = false
    )
    UNION
    SELECT s.id
    FROM auth.sessions s
    JOIN public.profiles p ON p.id = s.user_id
    JOIN public.user_activity ua
      ON ua.session_id = s.id AND ua.user_id = s.user_id
    WHERE ua.is_active IS TRUE
      AND (
        (p.role = 'parent' AND ua.last_activity_at <= clock_timestamp() - interval '30 minutes')
        OR
        (p.role = 'teacher' AND ua.last_activity_at <= clock_timestamp() - interval '1 hour')
      )
  ),
  deleted_sessions AS (
    DELETE FROM auth.sessions s
    USING terminated_sessions t
    WHERE s.id = t.id
    RETURNING s.id
  )
  SELECT COALESCE(array_agg(id), '{}'::uuid[]), count(*)::integer
    INTO v_deleted_session_ids, v_deleted_count
  FROM deleted_sessions;

  DELETE FROM public.user_activity
  WHERE session_id = ANY(v_deleted_session_ids);

  DELETE FROM public.user_activity ua
  WHERE NOT EXISTS (
    SELECT 1 FROM auth.sessions s WHERE s.id = ua.session_id
  );

  RETURN v_deleted_count;
END;
$function$;

ALTER FUNCTION public.enforce_role_idle_session_timeouts() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.enforce_role_idle_session_timeouts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_role_idle_session_timeouts() TO postgres;
