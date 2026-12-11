const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');

test('weekly and monthly attendance use one nested session-record query each', () => {
  const start = source.indexOf('const [parentDataRequests, weeklyAttendanceSessionsResult, monthlyAttendanceSessionsResult]');
  const end = source.indexOf('const scoresResult = parentDataRequests[0];', start);
  assert.ok(start >= 0 && end > start, 'weekly and monthly nested attendance requests must exist');
  const requests = source.slice(start, end);
  assert.equal((requests.match(/fetchAllRows\(\(\) => db\.from\("attendance_sessions"\)/g) || []).length, 2);
  assert.match(requests, /select\("id,attendance_records\(id,student_id,attendance_status,late_minutes,checkin_status\)"\)/);
  assert.equal((requests.match(/db\.from\("attendance_records"\)/g) || []).length, 0);
});

test('nested attendance queries retain date and bound-student filters with deterministic pagination', () => {
  const start = source.indexOf('const [parentDataRequests, weeklyAttendanceSessionsResult, monthlyAttendanceSessionsResult]');
  const end = source.indexOf('const scoresResult = parentDataRequests[0];', start);
  const requests = source.slice(start, end);
  assert.match(requests, /\.gte\("session_date", weekStartISO\)[\s\S]*?\.lte\("session_date", weekEndISO\)[\s\S]*?\.in\("attendance_records\.student_id", studentIds\)[\s\S]*?\.order\("id", \{ ascending: true \}\)/);
  assert.match(requests, /\.gte\("session_date", monthlyAttendancePeriod\.start\)[\s\S]*?\.lte\("session_date", monthlyAttendancePeriod\.end\)[\s\S]*?\.in\("attendance_records\.student_id", studentIds\)[\s\S]*?\.order\("id", \{ ascending: true \}\)/);
  assert.match(requests, /\.flatMap\(session => session\.attendance_records \|\| \[\]\)/);
  assert.match(requests, /\.filter\(record => studentIds\.includes\(record\.student_id\)\)/);
});
