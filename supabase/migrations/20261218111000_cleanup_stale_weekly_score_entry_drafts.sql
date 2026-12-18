-- 清理超過 7 天且沒有任何學生實際成績的未完成週考科目範圍。
-- completed 永不清除；只要該班該科該範圍已有任何 scores 紀錄（包含請假／缺考），
-- 就保留 weekly_score_entries，避免已登錄成績失去範圍索引。
-- 以 updated_at 判斷最近活動時間，避免剛有更新的草稿被過早清除。
create or replace function public.cleanup_stale_weekly_score_entry_drafts()
returns integer
language plpgsql
set search_path = pg_catalog
as $$
declare
  deleted_count integer;
begin
  delete from public.weekly_score_entries as entry
  where entry.status in ('draft', 'in_progress')
    and coalesce(entry.updated_at, entry.created_at) < pg_catalog.now() - interval '7 days'
    and not exists (
      select 1
      from public.scores as score_row
      join public.students as student
        on student.id = score_row.student_id
      where score_row.exam_id = entry.exam_id
        and score_row.subject = entry.subject
        and coalesce(score_row.scope, '') = entry.scope
        and student.class_name = entry.class_name
    );

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.cleanup_stale_weekly_score_entry_drafts() from public, anon, authenticated;
grant execute on function public.cleanup_stale_weekly_score_entry_drafts() to postgres;

comment on function public.cleanup_stale_weekly_score_entry_drafts() is
  'Daily cleanup: delete draft/in_progress weekly score scopes inactive for over 7 days only when no student scores exist; preserve completed entries and all entries with saved scores.';

-- Supabase pg_cron 使用 GMT；18:00 GMT 即台灣時間每日 02:00。
-- 使用 cron.schedule / cron.unschedule，不直接寫入 cron.job。
do $$
declare
  existing_job_id bigint;
begin
  select jobid
    into existing_job_id
  from cron.job
  where jobname = 'cleanup-stale-weekly-score-entries';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'cleanup-stale-weekly-score-entries',
    '0 18 * * *',
    'select public.cleanup_stale_weekly_score_entry_drafts();'
  );
end;
$$;
