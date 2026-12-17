-- Disposable PostgreSQL integration test for role-based idle session enforcement.
\set ON_ERROR_STOP on

-- The preceding integration script uses the same disposable database; reset its fixtures.
DROP SCHEMA IF EXISTS auth CASCADE;
DROP TABLE IF EXISTS public.user_activity CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;
DROP TABLE IF EXISTS public.login_events CASCADE;
DROP FUNCTION IF EXISTS public.enforce_role_idle_session_timeouts() CASCADE;

CREATE SCHEMA auth;
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL);
CREATE TABLE auth.refresh_tokens(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,session_id uuid NOT NULL,revoked boolean);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,role text NOT NULL);
CREATE TABLE public.user_activity(session_id uuid PRIMARY KEY,user_id uuid NOT NULL,last_activity_at timestamptz NOT NULL,is_active boolean NOT NULL);
CREATE TABLE public.login_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id uuid NOT NULL,event_type text NOT NULL);

-- Same enforcement logic as the production function.
CREATE OR REPLACE FUNCTION public.enforce_role_idle_session_timeouts()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth'
AS $function$
DECLARE v_deleted_session_ids uuid[] := '{}'::uuid[]; v_deleted_count integer := 0;
BEGIN
  WITH terminated_sessions AS (
    SELECT s.id FROM auth.sessions s
    WHERE EXISTS (SELECT 1 FROM auth.refresh_tokens rt WHERE rt.session_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM auth.refresh_tokens rt WHERE rt.session_id=s.id AND COALESCE(rt.revoked,false)=false)
    UNION
    SELECT s.id FROM auth.sessions s
    JOIN public.profiles p ON p.id=s.user_id
    JOIN public.user_activity ua ON ua.session_id=s.id AND ua.user_id=s.user_id
    WHERE ua.is_active IS TRUE AND (
      (p.role='parent' AND ua.last_activity_at <= clock_timestamp()-interval '30 minutes')
      OR (p.role='teacher' AND ua.last_activity_at <= clock_timestamp()-interval '1 hour')
    )
  ), deleted_sessions AS (
    DELETE FROM auth.sessions s USING terminated_sessions t WHERE s.id=t.id RETURNING s.id
  )
  SELECT COALESCE(array_agg(id),'{}'::uuid[]),count(*)::integer INTO v_deleted_session_ids,v_deleted_count FROM deleted_sessions;
  DELETE FROM public.user_activity WHERE session_id=ANY(v_deleted_session_ids);
  DELETE FROM public.user_activity ua WHERE NOT EXISTS (SELECT 1 FROM auth.sessions s WHERE s.id=ua.session_id);
  RETURN v_deleted_count;
END;
$function$;
ALTER FUNCTION public.enforce_role_idle_session_timeouts() OWNER TO postgres;

INSERT INTO public.profiles(id,role) VALUES
('10000000-0000-4000-8000-000000000001','parent'),
('10000000-0000-4000-8000-000000000002','teacher'),
('10000000-0000-4000-8000-000000000003','admin'),
('10000000-0000-4000-8000-000000000004','parent');
INSERT INTO auth.sessions(id,user_id) VALUES
('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001'),
('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002'),
('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002'),
('20000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000003'),
('20000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000004'),
('20000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000004');
INSERT INTO auth.refresh_tokens(session_id,revoked) VALUES
('20000000-0000-4000-8000-000000000001',false),('20000000-0000-4000-8000-000000000002',false),
('20000000-0000-4000-8000-000000000003',false),('20000000-0000-4000-8000-000000000004',false),
('20000000-0000-4000-8000-000000000005',false),('20000000-0000-4000-8000-000000000006',false),
('20000000-0000-4000-8000-000000000007',true);
INSERT INTO public.user_activity(session_id,user_id,last_activity_at,is_active) VALUES
('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',clock_timestamp()-interval '31 minutes',true),
('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',clock_timestamp()-interval '29 minutes',true),
('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002',clock_timestamp()-interval '61 minutes',true),
('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002',clock_timestamp()-interval '59 minutes',true),
('20000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000003',clock_timestamp()-interval '5 hours',true),
('20000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000004',clock_timestamp()-interval '1 minute',true),
('29999999-0000-4000-8000-000000000099','10000000-0000-4000-8000-000000000004',clock_timestamp(),true);
INSERT INTO public.login_events(user_id,event_type) VALUES('10000000-0000-4000-8000-000000000001','login');

DO $test$
DECLARE v_deleted integer;
BEGIN
  SELECT public.enforce_role_idle_session_timeouts() INTO v_deleted;
  IF v_deleted<>3 THEN RAISE EXCEPTION 'expected 3 deleted sessions, got %',v_deleted; END IF;
  IF EXISTS(SELECT 1 FROM auth.sessions WHERE id IN (
    '20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000007'
  )) THEN RAISE EXCEPTION 'expired or revoked sessions remain'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='20000000-0000-4000-8000-000000000002')
     OR NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='20000000-0000-4000-8000-000000000004')
  THEN RAISE EXCEPTION 'sessions below timeout were deleted'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='20000000-0000-4000-8000-000000000005')
  THEN RAISE EXCEPTION 'admin session was deleted'; END IF;
  IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id='20000000-0000-4000-8000-000000000006')
  THEN RAISE EXCEPTION 'session without activity was deleted based on age'; END IF;
  IF EXISTS(SELECT 1 FROM public.user_activity WHERE session_id IN (
    '20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003',
    '20000000-0000-4000-8000-000000000007','29999999-0000-4000-8000-000000000099'
  )) THEN RAISE EXCEPTION 'terminated/orphan activity rows remain'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_activity WHERE session_id='20000000-0000-4000-8000-000000000002')
     OR NOT EXISTS(SELECT 1 FROM public.user_activity WHERE session_id='20000000-0000-4000-8000-000000000004')
  THEN RAISE EXCEPTION 'active device activity rows were removed'; END IF;
  IF (SELECT count(*) FROM public.login_events)<>1 THEN RAISE EXCEPTION 'login_events were modified'; END IF;
END
$test$;
SELECT 'role_idle_session_timeout integration tests passed' AS result;
