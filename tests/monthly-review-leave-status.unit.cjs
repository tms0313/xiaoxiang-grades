const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const monthlySource = fs.readFileSync(
  path.join(__dirname, '..', 'app-monthly-attendance-review.js'),
  'utf8'
);

test('monthly review status is limited to reviewed or pending', () => {
  assert.match(monthlySource, /const statusLabel = record \? "已檢閱" : "尚未檢閱"/);
  assert.doesNotMatch(monthlySource, /請假／已檢閱|請假／未檢閱|整月請假/);
});

test('monthly review status is based on monthly review records, not attendance leave status', () => {
  assert.match(monthlySource, /db\.from\("monthly_attendance_review_records"\)/);
  assert.match(monthlySource, /cachedReviewMap\.get\(String\(student\.id\)\)/);
  assert.doesNotMatch(monthlySource, /db\.from\("attendance_sessions"\)/);
  assert.doesNotMatch(monthlySource, /allEnrolledSubjectsOnLeave|leaveCount/);
});

test('monthly review table counts reviewed and pending students independently of leave status', () => {
  assert.match(monthlySource, /if \(record\) reviewedCount\+\+/);
  assert.match(monthlySource, /const pendingCount = visibleCount - reviewedCount/);
  assert.match(monthlySource, /檢閱狀態依家長實際檢閱紀錄計算/);
});
