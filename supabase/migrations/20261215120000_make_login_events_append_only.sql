-- Login audit history is an append-only security record.
-- Prevent authenticated clients (including admins) from deleting historical login events.
drop policy if exists login_admin_delete on public.login_events;
