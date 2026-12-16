-- Add a checked variant without changing the existing RPC signature.
-- This preserves compatibility while allowing the browser to fail closed if
-- the session row or refresh-token validation prevents an activity upsert.
CREATE OR REPLACE FUNCTION public.record_session_activity_checked(
  p_is_active boolean DEFAULT true,
  p_activity_at timestamp with time zone DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_session_user_id uuid;
  v_now timestamptz := clock_timestamp();
  v_rows integer := 0;
BEGIN
  IF v_user_id IS NULL OR v_session_id IS NULL THEN
    RETURN false;
  END IF;

  -- Keep the established lock order: auth.sessions, then auth.refresh_tokens.
  SELECT s.user_id
    INTO v_session_user_id
  FROM auth.sessions s
  WHERE s.id = v_session_id
    AND s.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  PERFORM rt.id
  FROM auth.refresh_tokens rt
  WHERE rt.session_id = v_session_id
    AND COALESCE(rt.revoked, false) = false
  LIMIT 1
  FOR SHARE;

  IF NOT FOUND THEN
    RETURN false;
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

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows = 1;
END;
$function$;

ALTER FUNCTION public.record_session_activity_checked(boolean, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.record_session_activity_checked(boolean, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_session_activity_checked(boolean, timestamptz) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_session_activity_checked(boolean, timestamptz) TO authenticated;
