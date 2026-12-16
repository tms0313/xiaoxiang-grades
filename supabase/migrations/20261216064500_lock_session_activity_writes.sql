-- Prevent late activity heartbeats from recreating rows after a session is revoked or deleted.
-- Lock ordering is intentional: auth.sessions first, then auth.refresh_tokens.
create or replace function public.record_session_activity(
  p_is_active boolean default true,
  p_activity_at timestamp with time zone default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $function$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_session_user_id uuid;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null or v_session_id is null then
    return;
  end if;

  -- Serialize activity writes against the timeout job's DELETE from auth.sessions.
  select s.user_id
    into v_session_user_id
  from auth.sessions s
  where s.id = v_session_id
    and s.user_id = v_user_id
  for update;

  if not found then
    return;
  end if;

  -- A revoked session must not be made active again by a late browser request.
  -- The row lock also serializes this check against refresh-token revocation.
  perform rt.id
  from auth.refresh_tokens rt
  where rt.session_id = v_session_id
    and rt.revoked is null
  limit 1
  for share;

  if not found then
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
    set last_activity_at = greatest(public.user_activity.last_activity_at, excluded.last_activity_at),
        is_active = excluded.is_active
    where public.user_activity.user_id = v_user_id;
end;
$function$;

alter function public.record_session_activity(boolean, timestamptz) owner to postgres;
revoke all on function public.record_session_activity(boolean, timestamptz) from public;
revoke all on function public.record_session_activity(boolean, timestamptz) from anon;
revoke all on function public.record_session_activity(boolean, timestamptz) from authenticated;
grant execute on function public.record_session_activity(boolean, timestamptz) to authenticated;
