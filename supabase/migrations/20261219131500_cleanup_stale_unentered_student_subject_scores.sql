-- Remove only completely blank student-subject score placeholders when the student attended
-- the matching class/subject during the exam period and the exam ended more than 7 Taiwan days ago.
-- Leave/absence markers and any partial or entered score data are always preserved.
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
    and exam.end_date < ((timezone('Asia/Taipei', now()))::date - 7)
    and score.score is null
    and score.correct_count is null
    and score.grade_level is null
    and exists (
      select 1
      from public.students as student
      join public.attendance_records as attendance
        on attendance.student_id = student.id
      join public.attendance_sessions as session
        on session.id = attendance.session_id
      where student.id = score.student_id
        and student.class_name = session.class_name
        and session.subject = score.subject
        and session.session_date between exam.start_date and exam.end_date
        and attendance.attendance_status = 'normal'
    );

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
