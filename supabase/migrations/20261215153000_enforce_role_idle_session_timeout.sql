-- Server-side idle enforcement complements the browser timer.
-- Activity timestamps are assigned by Postgres, not by the device clock.
create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.record_session_activity(
  p_is_active boolean default true,
  p_activity_at timestamptz default null
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null or v_session_id is null then
    return;
  end if;

  insert into public.user_activity (
    session_id,
    user_id,
    last_activity_at,
    is_active
  )
  values (
    v_session_id,
    v_user_id,
    least(coalesce(p_activity_at, v_now), v_now),
    coalesce(p_is_active, true)
  )
  on conflict (session_id) do update
    set last_activity_at = excluded.last_activity_at,
        is_active = excluded.is_active
    where public.user_activity.user_id = v_user_id;
end;
$$;

revoke all on function public.record_session_activity(boolean, timestamptz) from public, anon;
grant execute on function public.record_session_activity(boolean, timestamptz) to authenticated;

-- The scheduled job only touches a session when a matching activity row exists.
-- The two dedicated visual-audit accounts are intentionally excluded.
create or replace function public.enforce_role_idle_session_timeouts()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_revoked_count integer := 0;
begin
  with expired_sessions as (
    select s.id
    from auth.sessions s
    join public.profiles p
      on p.id = s.user_id
    join public.user_activity ua
      on ua.session_id = s.id
     and ua.user_id = s.user_id
    join auth.users u
      on u.id = s.user_id
    where ua.is_active is true
      and lower(coalesce(u.email, '')) not in (
        'abc12345@yahoo.com',
        'abc1234@yahoo.com'
      )
      and (
        (p.role = 'parent' and ua.last_activity_at <= clock_timestamp() - interval '1 hour')
        or
        (p.role = 'teacher' and ua.last_activity_at <= clock_timestamp() - interval '2 hours')
      )
  ),
  deleted_sessions as (
    delete from auth.sessions s
    using expired_sessions e
    where s.id = e.id
    returning s.id
  )
  update public.user_activity ua
     set is_active = false
    from deleted_sessions d
   where ua.session_id = d.id;

  get diagnostics v_revoked_count = row_count;
  return v_revoked_count;
end;
$$;

revoke all on function public.enforce_role_idle_session_timeouts() from public, anon, authenticated;
grant execute on function public.enforce_role_idle_session_timeouts() to postgres;

do $$
declare
  v_job_id bigint;
begin
  select jobid
    into v_job_id
    from cron.job
   where jobname = 'xiaoxiang-role-idle-session-timeout';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'xiaoxiang-role-idle-session-timeout',
    '* * * * *',
    'select public.enforce_role_idle_session_timeouts();'
  );
end;
$$;
