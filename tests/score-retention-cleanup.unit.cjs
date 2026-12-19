const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(
  path.join(__dirname, '..', 'supabase/migrations/20261219131500_cleanup_stale_unentered_student_subject_scores.sql'),
  'utf8'
);

test('retention uses Taiwan-local exam end date and a strict seven-day cutoff', () => {
  assert.match(migration, /exam\\.end_date\\s*<\\s*\\(\\(timezone\\('Asia\\/Taipei',\\s*now\\(\\)\\)\\)::date\\s*-\\s*7\\)/);
});

test('only completely empty score placeholders are eligible for deletion', () => {
  assert.match(migration, /score\\.score\\s+is\\s+null/);
  assert.match(migration, /score\\.correct_count\\s+is\\s+null/);
  assert.match(migration, /score\\.grade_level\\s+is\\s+null/);
});

test('deletion requires normal attendance for the same student, class, subject, and exam period', () => {
  assert.match(migration, /exists\\s*\\([\\s\\S]*from public\\.students as student[\\s\\S]*join public\\.attendance_records as attendance[\\s\\S]*join public\\.attendance_sessions as session/i);
  assert.match(migration, /student\\.id = score\\.student_id/);
  assert.match(migration, /student\\.class_name = session\\.class_name/);
  assert.match(migration, /session\\.subject = score\\.subject/);
  assert.match(migration, /session\\.session_date between exam\\.start_date and exam\\.end_date/);
  assert.match(migration, /attendance\\.attendance_status = 'normal'/);
});

test('partial entries, recorded scores, grade levels, absences and leave markers are protected', () => {
  assert.match(migration, /delete\\s+from\\s+public\\.scores/i);
  assert.match(migration, /score\\.score\\s+is\\s+null[\\s\\S]*score\\.correct_count\\s+is\\s+null[\\s\\S]*score\\.grade_level\\s+is\\s+null/i);
  assert.match(migration, /revoke\\s+all\\s+on\\s+function[\\s\\S]*from\\s+public,\\s*anon,\\s*authenticated/i);
});

test('daily cleanup is scheduled at 02:15 Taiwan time and is idempotently replaced', () => {
  assert.match(migration, /'15 18 \\* \\* \\*'/);
  assert.match(migration, /xiaoxiang-cleanup-stale-unentered-student-subject-scores/);
  assert.match(migration, /cron\\.unschedule\\(existing_job_id\\)/);
});
