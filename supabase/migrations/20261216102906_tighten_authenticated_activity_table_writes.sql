-- Activity writes must go through the SECURITY DEFINER RPC, which validates
-- the caller's auth session and active refresh token before recording activity.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.user_activity FROM authenticated;

-- Client roles need row-level data operations only; they must not manage
-- table structure, triggers, truncation, or maintenance operations.
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;
