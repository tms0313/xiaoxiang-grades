-- Delete activity rows whenever their associated Auth session is removed.
-- This keeps the activity table limited to sessions that still exist.
create or replace function public.enforce_role_idle_session_timeouts()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_deleted_session_ids uuid[] := '{}'::uuid[];
  v_deleted_count integer := 0;
begin
  with terminated_sessions as (
    -- Explicit sign-out: only remove sessions whose refresh tokens are all revoked.
    select s.id
    from auth.sessions s
    where exists (
      select 1
      from auth.refresh_tokens rt
      where rt.session_id = s.id
    )
    and not exists (
      select 1
      from auth.refresh_tokens rt
      where rt.session_id = s.id
        and rt.revoked is null
    )

    union

    -- Server-side idle timeout: parent 30 minutes; teacher 60 minutes; admin excluded.
    select s.id
    from auth.sessions s
    join public.profiles p
      on p.id = s.user_id
    join public.user_activity ua
      on ua.session_id = s.id
     and ua.user_id = s.user_id
    where ua.is_active is true
      and (
        (p.role = 'parent' and ua.last_activity_at <= clock_timestamp() - interval '30 minutes')
        or
        (p.role = 'teacher' and ua.last_activity_at <= clock_timestamp() - interval '1 hour')
      )
  ),
  deleted_sessions as (
    delete from auth.sessions s
    using terminated_sessions t
    where s.id = t.id
    returning s.id
  )
  select
    coalesce(array_agg(id), '{}'::uuid[]),
    count(*)::integer
  into v_deleted_session_ids, v_deleted_count
  from deleted_sessions;

  -- Activity is operational timeout metadata, not a permanent audit log.
  -- Remove it with the session; preserve login_events separately.
  delete from public.user_activity
   where session_id = any(v_deleted_session_ids);

  return v_deleted_count;
end;
$$;

-- Keep the enforcement function callable only by the postgres-owned cron job.
revoke all on function public.enforce_role_idle_session_timeouts() from public, anon, authenticated;
grant execute on function public.enforce_role_idle_session_timeouts() to postgres;
