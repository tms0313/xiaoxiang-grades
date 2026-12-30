-- PostgreSQL integration test for the seven-day unentered-score cleanup migration.
-- Runs only against the disposable PostgreSQL service created by GitHub Actions.

create schema if not exists cron;
create table if not exists cron.job (
  jobid bigserial primary key,
  jobname text not null,
  schedule text not null,
  command text not null
);
create or replace function cron.unschedule(job_id bigint)
returns boolean
language plpgsql
as $$
begin
  delete from cron.job where jobid = job_id;
  return found;
end;
$$;
create or replace function cron.schedule(job_name text, job_schedule text, job_command text)
returns bigint
language plpgsql
as $$
declare
  new_job_id bigint;
begin
  insert into cron.job(jobname, schedule, command)
  values (job_name, job_schedule, job_command)
  returning jobid into new_job_id;
  return new_job_id;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
end;
$$;

create table public.exams (
  id text primary key,
  start_date date not null,
  end_date date not null
);
create table public.students (
  id text primary key,
  class_name text not null
);
create table public.attendance_sessions (
  id text primary key,
  session_date date not null,
  class_name text not null,
  subject text not null
);
create table public.attendance_records (
  id text primary key,
  session_id text not null references public.attendance_sessions(id),
  student_id text not null references public.students(id),
  attendance_status text not null
);
create table public.scores (
  id text primary key,
  student_id text not null references public.students(id),
  exam_id text not null references public.exams(id),
  subject text not null,
  score numeric,
  correct_count integer,
  grade_level integer,
  scope text
);

\i supabase/migrations/20261219131500_cleanup_stale_unentered_student_subject_scores.sql

-- All exam dates are relative to Taiwan's current date so the test is deterministic year-round.
insert into public.exams(id, start_date, end_date)
values
  ('old', (timezone('Asia/Taipei', now()))::date - 10, (timezone('Asia/Taipei', now()))::date - 8),
  ('cutoff', (timezone('Asia/Taipei', now()))::date - 9, (timezone('Asia/Taipei', now()))::date - 7);

insert into public.students(id, class_name) values
  ('eligible', 'A'),
  ('leave', 'A'),
  ('absent', 'A'),
  ('zero-score', 'A'),
  ('partial-count', 'A'),
  ('partial-grade', 'A'),
  ('no-attendance', 'A'),
  ('wrong-class', 'A'),
  ('wrong-subject', 'A'),
  ('outside-period', 'A'),
  ('exact-cutoff', 'A');

insert into public.attendance_sessions(id, session_date, class_name, subject) values
  ('s-eligible', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'Math'),
  ('s-leave', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'Math'),
  ('s-absent', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'Math'),
  ('s-zero', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'Math'),
  ('s-count', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'Math'),
  ('s-grade', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'Math'),
  ('s-class', (timezone('Asia/Taipei', now()))::date - 9, 'B', 'Math'),
  ('s-subject', (timezone('Asia/Taipei', now()))::date - 9, 'A', 'English'),
  ('s-outside', (timezone('Asia/Taipei', now()))::date - 11, 'A', 'Math'),
  ('s-cutoff', (timezone('Asia/Taipei', now()))::date - 8, 'A', 'Math');

insert into public.attendance_records(id, session_id, student_id, attendance_status) values
  ('a-eligible', 's-eligible', 'eligible', 'normal'),
  ('a-leave', 's-leave', 'leave', 'leave'),
  ('a-absent', 's-absent', 'absent', 'absent'),
  ('a-zero', 's-zero', 'zero-score', 'normal'),
  ('a-count', 's-count', 'partial-count', 'normal'),
  ('a-grade', 's-grade', 'partial-grade', 'normal'),
  ('a-class', 's-class', 'wrong-class', 'normal'),
  ('a-subject', 's-subject', 'wrong-subject', 'normal'),
  ('a-outside', 's-outside', 'outside-period', 'normal'),
  ('a-cutoff', 's-cutoff', 'exact-cutoff', 'normal');

insert into public.scores(id, student_id, exam_id, subject, score, correct_count, grade_level, scope) values
  ('score-eligible', 'eligible', 'old', 'Math', null, null, null, 'weekly'),
  ('score-leave', 'leave', 'old', 'Math', null, null, null, 'weekly'),
  ('score-absent', 'absent', 'old', 'Math', null, null, null, 'weekly'),
  ('score-zero', 'zero-score', 'old', 'Math', 0, null, null, 'weekly'),
  ('score-count', 'partial-count', 'old', 'Math', null, 3, null, 'weekly'),
  ('score-grade', 'partial-grade', 'old', 'Math', null, null, 8, 'weekly'),
  ('score-no-attendance', 'no-attendance', 'old', 'Math', null, null, null, 'weekly'),
  ('score-class', 'wrong-class', 'old', 'Math', null, null, null, 'weekly'),
  ('score-subject', 'wrong-subject', 'old', 'Math', null, null, null, 'weekly'),
  ('score-outside', 'outside-period', 'old', 'Math', null, null, null, 'weekly'),
  ('score-cutoff', 'exact-cutoff', 'cutoff', 'Math', null, null, null, 'weekly');

do $$
declare
  removed integer;
  remaining integer;
begin
  removed := public.cleanup_stale_unentered_student_subject_scores();
  if removed <> 1 then
    raise exception 'Expected exactly 1 eligible row to be deleted, got %', removed;
  end if;

  select count(*) into remaining from public.scores;
  if remaining <> 10 then
    raise exception 'Expected 10 protected rows to remain, got %', remaining;
  end if;

  if exists (select 1 from public.scores where id = 'score-eligible') then
    raise exception 'Eligible blank row was not deleted';
  end if;

  if not exists (select 1 from public.scores where id = 'score-zero') then
    raise exception 'Recorded zero score was deleted';
  end if;

  if not exists (select 1 from public.scores where id = 'score-cutoff') then
    raise exception 'Row at the exact seven-day cutoff should be retained';
  end if;

  if not has_function_privilege('anon', 'public.cleanup_stale_unentered_student_subject_scores()', 'EXECUTE')
     = false then
    raise exception 'anon unexpectedly has execute permission';
  end if;

  if not has_function_privilege('authenticated', 'public.cleanup_stale_unentered_student_subject_scores()', 'EXECUTE')
     = false then
    raise exception 'authenticated unexpectedly has execute permission';
  end if;

  if not exists (
    select 1 from cron.job
    where jobname = 'xiaoxiang-cleanup-stale-unentered-student-subject-scores'
      and schedule = '15 18 * * *'
  ) then
    raise exception 'Expected Taiwan 02:15 cron schedule was not installed';
  end if;
end;
$$;
