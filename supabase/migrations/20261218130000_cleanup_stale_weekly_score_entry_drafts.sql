-- Keep incomplete weekly score-entry scopes for one week after the exam week.
-- Completed entries and any scope with at least one saved score are retained.
create or replace function public.cleanup_stale_weekly_score_entry_drafts()
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  deleted_count integer := 0;
begin
  delete from public.weekly_score_entries as entry
  using public.exams as exam
  where exam.id = entry.exam_id
    and exam.end_date < ((timezone('Asia/Taipei', now()))::date - 7)
    and entry.status in ('draft', 'in_progress')
    and not exists (
      select 1
      from public.scores as score
      join public.students as student
        on student.id = score.student_id
      where score.exam_id = entry.exam_id
        and student.class_name = entry.class_name
        and score.subject = entry.subject
        and coalesce(score.scope, '') = entry.scope
    );

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$;

-- This cleanup is scheduler-only; prevent callers from invoking it through RPC.
revoke all on function public.cleanup_stale_weekly_score_entry_drafts() from public, anon, authenticated;

-- Run daily at 02:00 Taiwan time (18:00 UTC).
do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'xiaoxiang-cleanup-stale-weekly-score-entry-drafts';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'xiaoxiang-cleanup-stale-weekly-score-entry-drafts',
    '0 18 * * *',
    'select public.cleanup_stale_weekly_score_entry_drafts();'
  );
end;
$$;
