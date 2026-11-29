const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');

test('weekly attendance pagination uses a unique deterministic order', () => {
  const start = source.indexOf('const attendanceRecordRequests = await Promise.all([');
  const end = source.indexOf('if (requestId !== parentDashboardRequestId) return;', start);
  assert.ok(start >= 0 && end > start, 'weekly and monthly attendance requests must exist');
  const requests = source.slice(start, end);
  const matches = requests.match(/fetchAllRows\(\(\) => db\.from\("attendance_records"\)/g) || [];
  assert.equal(matches.length, 2, 'weekly and monthly attendance each use paginated reads');
  const queryBlocks = requests.split('fetchAllRows(() => db.from("attendance_records")').slice(1);
  assert.equal(queryBlocks.length, 2);
  for (const block of queryBlocks) {
    assert.match(block, /\.select\("id,student_id,attendance_status,late_minutes,checkin_status"\)/);
    assert.match(block, /\.order\("id", \{ ascending: true \}\)/);
  }
});

test('attendance pagination keeps the existing student and session filters', () => {
  const start = source.indexOf('const attendanceRecordRequests = await Promise.all([');
  const end = source.indexOf('if (requestId !== parentDashboardRequestId) return;', start);
  const requests = source.slice(start, end);
  assert.match(requests, /\.in\("session_id", weeklySessionIds\)[\s\S]*?\.in\("student_id", studentIds\)/);
  assert.match(requests, /\.in\("session_id", monthlySessionIds\)[\s\S]*?\.in\("student_id", studentIds\)/);
});
