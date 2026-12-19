const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(
  path.join(__dirname, '..', 'supabase/migrations/20261219131500_cleanup_stale_unentered_student_subject_scores.sql'),
  'utf8'
);

test('retention uses Taiwan-local exam end date and a strict seven-day cutoff', () => {
  assert.ok(migration.includes("exam.end_date < ((timezone('Asia/Taipei', now()))::date - 7)"));
});

test('only completely empty score placeholders are eligible for deletion', () => {
  assert.ok(migration.includes('score.score is null'));
  assert.ok(migration.includes('score.correct_count is null'));
  assert.ok(migration.includes('score.grade_level is null'));
});

test('deletion requires normal attendance for the same student, class, subject, and exam period', () => {
  assert.ok(migration.includes('from public.students as student'));
  assert.ok(migration.includes('join public.attendance_records as attendance'));
  assert.ok(migration.includes('join public.attendance_sessions as session'));
  assert.ok(migration.includes('student.id = score.student_id'));
  assert.ok(migration.includes('student.class_name = session.class_name'));
  assert.ok(migration.includes('session.subject = score.subject'));
  assert.ok(migration.includes('session.session_date between exam.start_date and exam.end_date'));
  assert.ok(migration.includes("attendance.attendance_status = 'normal'"));
});

test('partial entries and leave/absence markers are protected; cleanup RPC is restricted', () => {
  assert.ok(migration.includes('delete from public.scores'));
  assert.ok(migration.includes('revoke all on function public.cleanup_stale_unentered_student_subject_scores()'));
  assert.ok(migration.includes('from public, anon, authenticated'));
});

test('daily cleanup is scheduled at 02:15 Taiwan time and is idempotently replaced', () => {
  assert.ok(migration.includes("'15 18 * * *'"));
  assert.ok(migration.includes('xiaoxiang-cleanup-stale-unentered-student-subject-scores'));
  assert.ok(migration.includes('cron.unschedule(existing_job_id)'));
});
