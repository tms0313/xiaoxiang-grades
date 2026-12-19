-- Remove only completely blank student-subject score placeholders after three weeks.
-- The exam end date is the retention clock; interpret "three weeks" in Taiwan calendar days.
-- Any score, correct-count, grade/status, absence, or leave marker protects the row.
create or replace function public.cleanup_stale_unentered_student_subject_scores()
returns integer
language plpgsql
set search_path = public, pg_temp
as $$
declare
  deleted_count integer := 0;
begin
  delete from public.scores as score
  using public.exams as exam
  where exam.id = score.exam_id
    and exam.end_date < ((timezone('Asia/Taipei', now()))::date - 21)
    and score.score is null
    and score.correct_count is null
    and score.grade_level is null;

  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- Scheduler-only function: do not expose a callable cleanup RPC to application roles.
revoke all on function public.cleanup_stale_unentered_student_subject_scores()
  from public, anon, authenticated;

-- Run at 02:15 Taiwan time, separately from the existing 02:00 weekly draft cleanup.
do $$
declare
  existing_job_id bigint;
begin
  select jobid into existing_job_id
  from cron.job
  where jobname = 'xiaoxiang-cleanup-stale-unentered-student-subject-scores';

  if existing_job_id is not null then
    perform cron.unschedule(existing_job_id);
  end if;

  perform cron.schedule(
    'xiaoxiang-cleanup-stale-unentered-student-subject-scores',
    '15 18 * * *',
    'select public.cleanup_stale_unentered_student_subject_scores();'
  );
end;
$$;
