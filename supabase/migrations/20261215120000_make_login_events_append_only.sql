-- Login audit history is an append-only security record.
-- Prevent authenticated clients (including admins) from deleting historical login events.
-- The production pg_policies inventory was checked; this is the only DELETE policy on this table.
drop policy if exists login_admin_delete on public.login_events;
