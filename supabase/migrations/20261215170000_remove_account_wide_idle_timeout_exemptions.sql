-- Apply idle-session enforcement to every tracked parent/teacher session.
-- Automated browser audits are already excluded from activity tracking in app-activity.js;
-- do not exempt entire user accounts, because a real guardian may also use that account.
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
    where ua.is_active is true
      and (
        (p.role = 'parent' and ua.last_activity_at <= clock_timestamp() - interval '30 minutes')
        or
        (p.role = 'teacher' and ua.last_activity_at <= clock_timestamp() - interval '1 hour')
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
