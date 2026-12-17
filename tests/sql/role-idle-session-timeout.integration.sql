-- Integration test for the exact production idle-session enforcement function.
-- Runs only in the disposable PostgreSQL 17 GitHub Actions service.
\\set ON_ERROR_STOP on

DROP SCHEMA IF EXISTS auth CASCADE;
DROP TABLE IF EXISTS public.user_activity CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;
DROP TABLE IF EXISTS public.login_events CASCADE;
DROP FUNCTION IF EXISTS public.enforce_role_idle_session_timeouts() CASCADE;

CREATE SCHEMA auth;
CREATE TABLE auth.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL
);
CREATE TABLE auth.refresh_tokens (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL,
  revoked boolean
);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  role text NOT NULL
);
CREATE TABLE public.user_activity (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  last_activity_at timestamptz NOT NULL,
  is_active boolean NOT NULL
);
CREATE TABLE public.login_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL,
  event_type text NOT NULL
);

-- Load the same function definition currently deployed in production.
\\ir fixtures/enforce-role-idle-session-timeouts.sql

INSERT INTO public.profiles(id, role) VALUES
('10000000-0000-4000-8000-000000000001', 'parent'),
('10000000-0000-4000-8000-000000000002', 'teacher'),
('10000000-0000-4000-8000-000000000003', 'admin'),
('10000000-0000-4000-8000-000000000004', 'parent');

INSERT INTO auth.sessions(id, user_id) VALUES
-- Parent: expired device and still-active second device.
('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001'),
('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001'),
-- Teacher: expired and still-active devices.
('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002'),
('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002'),
-- Admin session must remain exempt.
('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000003'),
-- Parent session with no activity row must not be expired by age.
('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000004'),
-- Session whose only refresh token is revoked.
('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000004'),
-- NULL revoked flag is treated as not revoked by COALESCE(..., false).
('20000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000004'),
-- Session with no refresh-token rows is not classified as revoked.
('20000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000004');

INSERT INTO auth.refresh_tokens(session_id, revoked) VALUES
('20000000-0000-4000-8000-000000000001', false),
('20000000-0000-4000-8000-000000000002', false),
('20000000-0000-4000-8000-000000000003', false),
('20000000-0000-4000-8000-000000000004', false),
('20000000-0000-4000-8000-000000000005', false),
('20000000-0000-4000-8000-000000000006', false),
('20000000-0000-4000-8000-000000000007', true),
('20000000-0000-4000-8000-000000000008', NULL);

INSERT INTO public.user_activity(session_id, user_id, last_activity_at, is_active) VALUES
('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', clock_timestamp() - interval '31 minutes', true),
('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', clock_timestamp() - interval '29 minutes', true),
('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000002', clock_timestamp() - interval '61 minutes', true),
('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', clock_timestamp() - interval '59 minutes', true),
('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000003', clock_timestamp() - interval '5 hours', true),
('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000004', clock_timestamp() - interval '1 minute', true),
('20000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000004', clock_timestamp() - interval '1 minute', true),
('29999999-0000-4000-8000-000000000099', '10000000-0000-4000-8000-000000000004', clock_timestamp(), true);

INSERT INTO public.login_events(user_id, event_type)
VALUES ('10000000-0000-4000-8000-000000000001', 'login');

DO $test$
DECLARE
  v_deleted integer;
BEGIN
  SELECT public.enforce_role_idle_session_timeouts() INTO v_deleted;
  IF v_deleted <> 3 THEN
    RAISE EXCEPTION 'expected 3 deleted sessions (2 idle + 1 revoked), got %', v_deleted;
  END IF;

  IF EXISTS (
    SELECT 1 FROM auth.sessions WHERE id IN (
      '20000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000003',
      '20000000-0000-4000-8000-000000000007'
    )
  ) THEN
    RAISE EXCEPTION 'expired or revoked sessions remain';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '20000000-0000-4000-8000-000000000002')
     OR NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '20000000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'sessions below timeout were deleted';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '20000000-0000-4000-8000-000000000005') THEN
    RAISE EXCEPTION 'admin session was deleted';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '20000000-0000-4000-8000-000000000006') THEN
    RAISE EXCEPTION 'session without activity was deleted based on age';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '20000000-0000-4000-8000-000000000008') THEN
    RAISE EXCEPTION 'session with NULL revoked flag was incorrectly deleted';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id = '20000000-0000-4000-8000-000000000009') THEN
    RAISE EXCEPTION 'session without refresh-token rows was incorrectly deleted';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_activity WHERE session_id IN (
      '20000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000003',
      '20000000-0000-4000-8000-000000000007',
      '29999999-0000-4000-8000-000000000099'
    )
  ) THEN
    RAISE EXCEPTION 'terminated or orphan activity rows remain';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.user_activity WHERE session_id = '20000000-0000-4000-8000-000000000002')
     OR NOT EXISTS (SELECT 1 FROM public.user_activity WHERE session_id = '20000000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'active device activity rows were removed';
  END IF;

  IF (SELECT count(*) FROM public.login_events) <> 1 THEN
    RAISE EXCEPTION 'login_events were modified';
  END IF;
END
$test$;

SELECT 'production role idle session timeout integration tests passed' AS result;
