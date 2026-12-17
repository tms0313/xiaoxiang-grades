-- PostgreSQL integration harness for record_session_activity_checked().
-- Runs against an isolated disposable PostgreSQL service in GitHub Actions.
\set ON_ERROR_STOP on

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;

CREATE TABLE auth.sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL
);
CREATE TABLE auth.refresh_tokens (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES auth.sessions(id),
  revoked boolean
);

CREATE TABLE public.user_activity (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  last_activity_at timestamptz NOT NULL,
  is_active boolean NOT NULL
);

CREATE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

CREATE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

-- Apply the exact migration under test.
\i supabase/migrations/20261217090000_add_checked_session_activity_rpc.sql

DO $$
DECLARE
  u1 uuid := '11111111-1111-4111-8111-111111111111';
  s1 uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  s2 uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  s3 uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  s4 uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  u2 uuid := '22222222-2222-4222-8222-222222222222';
  result boolean;
BEGIN
  -- Valid session and active refresh token: must write and return true.
  INSERT INTO auth.sessions(id, user_id) VALUES (s1, u1);
  INSERT INTO auth.refresh_tokens(session_id, revoked) VALUES (s1, false);
  PERFORM set_config('request.jwt.claim.sub', u1::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',u1,'session_id',s1)::text, true);
  SELECT public.record_session_activity_checked(true, clock_timestamp()) INTO result;
  IF result IS DISTINCT FROM true OR NOT EXISTS (
    SELECT 1 FROM public.user_activity WHERE session_id=s1 AND user_id=u1 AND is_active
  ) THEN
    RAISE EXCEPTION 'valid session should write activity and return true';
  END IF;

  -- Existing session but revoked refresh token: must return false.
  INSERT INTO auth.sessions(id, user_id) VALUES (s2, u1);
  INSERT INTO auth.refresh_tokens(session_id, revoked) VALUES (s2, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',u1,'session_id',s2)::text, true);
  SELECT public.record_session_activity_checked(true, clock_timestamp()) INTO result;
  IF result IS DISTINCT FROM false OR EXISTS (
    SELECT 1 FROM public.user_activity WHERE session_id=s2
  ) THEN
    RAISE EXCEPTION 'revoked session must not write activity';
  END IF;

  -- JWT session id without an auth.sessions row: must return false.
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',u1,'session_id',s3)::text, true);
  SELECT public.record_session_activity_checked(true, clock_timestamp()) INTO result;
  IF result IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'missing auth session must return false';
  END IF;

  -- Simulate an ownership conflict on the activity primary key: upsert affects 0 rows.
  INSERT INTO auth.sessions(id, user_id) VALUES (s4, u1);
  INSERT INTO auth.refresh_tokens(session_id, revoked) VALUES (s4, false);
  INSERT INTO public.user_activity(session_id, user_id, last_activity_at, is_active)
  VALUES (s4, u2, clock_timestamp(), true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',u1,'session_id',s4)::text, true);
  SELECT public.record_session_activity_checked(true, clock_timestamp()) INTO result;
  IF result IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'conflicting activity owner must return false';
  END IF;
END
$$;

-- Exercise the RPC as the actual authenticated database role.
CREATE FUNCTION public.assert_test_true(value boolean)
RETURNS void
LANGUAGE plpgsql
AS $test$
BEGIN
  IF value IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'authenticated role RPC invocation did not return true';
  END IF;
END
$test$;

INSERT INTO auth.sessions(id, user_id)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '11111111-1111-4111-8111-111111111111');
INSERT INTO auth.refresh_tokens(session_id, revoked)
VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', false);

SET ROLE authenticated;
SELECT set_config(
  'request.jwt.claim.sub',
  '11111111-1111-4111-8111-111111111111',
  false
);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"11111111-1111-4111-8111-111111111111","session_id":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"}',
  false
);
SELECT public.assert_test_true(
  public.record_session_activity_checked(true, clock_timestamp())
);
RESET ROLE;

DROP FUNCTION public.assert_test_true(boolean);

-- Verify grants: authenticated can execute; anon and PUBLIC cannot.
DO $$
BEGIN
  IF NOT has_function_privilege('authenticated',
    'public.record_session_activity_checked(boolean,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated EXECUTE grant missing';
  END IF;
  IF has_function_privilege('anon',
    'public.record_session_activity_checked(boolean,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not have EXECUTE';
  END IF;
END
$$;

SELECT 'record_session_activity_checked integration tests passed' AS result;
