CREATE OR REPLACE FUNCTION public.record_session_activity(
  p_is_active boolean DEFAULT true,
  p_activity_at timestamp with time zone DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_session_user_id uuid;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_user_id IS NULL OR v_session_id IS NULL THEN
    RETURN;
  END IF;

  SELECT s.user_id
    INTO v_session_user_id
  FROM auth.sessions s
  WHERE s.id = v_session_id
    AND s.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  PERFORM rt.id
  FROM auth.refresh_tokens rt
  WHERE rt.session_id = v_session_id
    AND COALESCE(rt.revoked, false) = false
  LIMIT 1
  FOR SHARE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO public.user_activity (
    session_id, user_id, last_activity_at, is_active
  )
  VALUES (
    v_session_id,
    v_user_id,
    LEAST(COALESCE(p_activity_at, v_now), v_now),
    COALESCE(p_is_active, true)
  )
  ON CONFLICT (session_id) DO UPDATE
    SET last_activity_at = GREATEST(public.user_activity.last_activity_at, EXCLUDED.last_activity_at),
        is_active = EXCLUDED.is_active
    WHERE public.user_activity.user_id = v_user_id;
END;
$function$;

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
