const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const start = source.indexOf('function getParentAttendanceMonthlyPeriod(');
const end = source.indexOf('let parentDashboardRequestId', start);
assert.ok(start >= 0 && end > start, 'monthly attendance helpers must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.getParentAttendanceMonthlyPeriod = getParentAttendanceMonthlyPeriod;' +
  '\nglobalThis.getParentAttendanceWeekPeriod = getParentAttendanceWeekPeriod;',
  sandbox
);

test('monthly summary remains hidden until the initial December 5, 2026 18:00 release', () => {
  const beforeRollout = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2026', month: '11', day: '28', hour: '09'
  });
  const beforeRelease = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2026', month: '12', day: '05', hour: '17'
  });
  assert.equal(beforeRollout, null);
  assert.equal(beforeRelease, null);
});

test('monthly summary release gate applies equally to every parent account', () => {
  const beforeRelease = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2026', month: '12', day: '04', hour: '13'
  });
  const atRelease = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2026', month: '12', day: '05', hour: '18'
  });
  assert.equal(beforeRelease, null);
  assert.deepEqual(JSON.parse(JSON.stringify(atRelease)), {
    month: '11月',
    start: '2026-11-01',
    end: '2026-11-30'
  });
});

test('first monthly summary release publishes November at December 5, 2026 18:00', () => {
  const result = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2026', month: '12', day: '05', hour: '18'
  });
  assert.equal(result.month, '11月');
  assert.equal(result.start, '2026-11-01');
  assert.equal(result.end, '2026-11-30');
});

test('published monthly summary remains the same until the next monthly release', () => {
  const afterRelease = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2026', month: '12', day: '06', hour: '09'
  });
  const beforeNextRelease = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2027', month: '01', day: '01', hour: '23'
  });
  const nextRelease = sandbox.getParentAttendanceMonthlyPeriod({
    year: '2027', month: '01', day: '02', hour: '18'
  });
  assert.equal(afterRelease.month, '11月');
  assert.equal(beforeNextRelease.month, '11月');
  assert.equal(nextRelease.month, '12月');
  assert.equal(nextRelease.start, '2026-12-01');
  assert.equal(nextRelease.end, '2026-12-31');
});


test('monthly attendance summaries aggregate each student in one pass', () => {
  const summaries = sandbox.summarizeParentAttendanceByStudent([
    { student_id: 's1', attendance_status: 'normal', late_minutes: 12, checkin_status: 'not_checked_in' },
    { student_id: 's2', attendance_status: 'normal', late_minutes: 0, checkin_status: 'checked_in' },
    { student_id: 's1', attendance_status: 'leave', late_minutes: 0, checkin_status: null },
    { student_id: 's1', attendance_status: 'normal', late_minutes: 5, checkin_status: 'checked_in' },
    { student_id: 's2', attendance_status: 'absent', late_minutes: 0, checkin_status: null }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(Array.from(summaries.entries()))), [
    ['s1', { lateMinutes: 17, uncheckedCount: 1 }],
    ['s2', { lateMinutes: 0, uncheckedCount: 0 }]
  ]);
});

test('monthly attendance aggregation returns an empty map when there are no records', () => {
  assert.equal(sandbox.summarizeParentAttendanceByStudent([]).size, 0);
});

test('weekly attendance period ends on Saturday and excludes Sunday records', () => {
  const sunday = sandbox.getParentAttendanceWeekPeriod({
    year: '2026', month: '11', day: '29', hour: '12'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(sunday)), {
    start: '2026-11-23',
    end: '2026-11-28'
  });
});

test('weekly attendance period remains tied to the latest released Saturday at 18:00', () => {
  const beforeRelease = sandbox.getParentAttendanceWeekPeriod({
    year: '2026', month: '12', day: '05', hour: '17'
  });
  const afterRelease = sandbox.getParentAttendanceWeekPeriod({
    year: '2026', month: '12', day: '05', hour: '18'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(beforeRelease)), {
    start: '2026-11-23',
    end: '2026-11-28'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(afterRelease)), {
    start: '2026-11-30',
    end: '2026-12-05'
  });
});


test('parent monthly review decoration locks sections before async requests and prevents duplicate actions', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const lockIndex = source.indexOf('sections.forEach(section => {');
  const firstAsyncRequest = source.indexOf('const linksResult = await db.from("guardian_students")');
  assert.ok(lockIndex >= 0, 'monthly sections must be marked loading synchronously');
  assert.ok(firstAsyncRequest > lockIndex, 'the loading lock must be set before the first async request');
  assert.match(source, /section\.querySelectorAll\("\.parent-monthly-review-action"\)/,
    'existing monthly review actions must not be appended again');
  assert.match(source, /const resetLoadingSections = \(\) =>/,
    'failed lookups must release the loading lock so a later retry can run');
});


test('parent monthly review decoration removes pre-existing duplicate action rows', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  assert.match(source, /querySelectorAll\("\.parent-monthly-review-action"\)/,
    'all existing monthly review action rows must be inspected');
  assert.match(source, /if \(index > 0\) item\.remove\(\)/,
    'duplicate action rows must be removed while retaining the first');
});


test('monthly review button restores the original page scroll position after saving', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  assert.match(source, /const scrollX = window\.scrollX;[\s\S]*?const scrollY = window\.scrollY;/,
    'the original horizontal and vertical scroll positions must be captured');
  assert.match(source, /const restoreScrollPosition = \(\) => \{[\s\S]*?window\.scrollTo\(scrollX, scrollY\)/,
    'the original scroll position must be restored');
  assert.match(source, /action\.appendChild\(time\);\s*restoreScrollPosition\(\);/,
    'the scroll position must be restored after the successful review action');
});


test('monthly review status is shared across guardian accounts linked to the same student', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const queryStart = source.indexOf('const existingResult = await db.from("monthly_attendance_review_records")');
  const queryEnd = source.indexOf('if (existingResult.error)', queryStart);
  assert.ok(queryStart >= 0 && queryEnd > queryStart, 'monthly review lookup must exist');
  const query = source.slice(queryStart, queryEnd);
  assert.match(query, /\.eq\("student_id", student\.id\)/);
  assert.match(query, /\.eq\("report_month", reportMonth\)/);
  assert.doesNotMatch(query, /\.eq\("guardian_id", currentUser\.id\)/,
    'review status lookup must not be restricted to the current guardian account');
  assert.match(query, /\.order\("reviewed_at", \{ ascending: true \}\)/);
  assert.match(query, /\.limit\(1\)/,
    'the earliest review should be used as the single shared status timestamp');
});

test('monthly review RLS allows linked guardians to read the shared student status only', () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '..', 'supabase', 'migrations', '20261210120000_share_monthly_review_status_between_guardians.sql'),
    'utf8'
  );
  assert.match(migration, /monthly_attendance_review_parent_select/);
  assert.match(migration, /gs\.guardian_id = \(SELECT auth\.uid\(\)\)/);
  assert.match(migration, /gs\.student_id = monthly_attendance_review_records\.student_id/);
  assert.doesNotMatch(migration, /CREATE POLICY[\s\S]*?FOR INSERT/,
    'this migration must not broaden parent insert permissions');
});


test('admin preview exits before parent-only review lookup and leaves no unreachable admin branches', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const start = source.indexOf('async function decorateParentMonthlySections()');
  const end = source.indexOf('function installAdminIntegration()', start);
  assert.ok(start >= 0 && end > start, 'monthly review decoration function must exist');
  const decoration = source.slice(start, end);
  const adminPreviewGuard = decoration.indexOf('if (adminPreviewMode) {');
  const adminPreviewReturn = decoration.indexOf('return;', adminPreviewGuard);
  const parentLookup = decoration.indexOf('const dashboardCache = window.parentDashboardStudentCache;');
  assert.ok(adminPreviewGuard >= 0 && adminPreviewReturn > adminPreviewGuard,
    'admin preview must have an explicit early return');
  assert.ok(parentLookup > adminPreviewReturn,
    'admin preview must exit before parent dashboard cache and guardian lookups');
  assert.doesNotMatch(decoration.slice(adminPreviewReturn + 'return;'.length), /adminPreviewMode/,
    'admin-only conditions must not remain in the parent-only review flow');
});


test('monthly parent review decoration is bound to its initiating session after each lookup', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const start = source.indexOf('async function decorateParentMonthlySections()');
  const end = source.indexOf('function installAdminIntegration()', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration;');
  const guard = handler.indexOf('if (!isCurrentSession()) return;', capture);
  const links = handler.indexOf('await db.from("guardian_students")');
  const linksGuard = handler.indexOf('if (!isCurrentSession()) return;', links);
  const students = handler.indexOf('await db.from("students")');
  const studentsGuard = handler.indexOf('if (!isCurrentSession()) return;', students);
  const review = handler.indexOf('await db.from("monthly_attendance_review_records")');
  const reviewGuard = handler.indexOf('if (!isCurrentSession()) return;', review);
  assert.ok(capture >= 0 && guard > capture && guard < links);
  assert.ok(linksGuard > links && linksGuard < students);
  assert.ok(studentsGuard > students && studentsGuard < review);
  assert.ok(reviewGuard > review);
});

test('monthly parent review action checks the session before locking and after writing', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const start = source.indexOf('button.addEventListener("click", async function ()');
  const end = source.indexOf('      });', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  const initial = handler.indexOf('if (button.disabled || !isCurrentSession()) return;');
  const lock = handler.indexOf('button.disabled = true;');
  const write = handler.indexOf('await db.from("monthly_attendance_review_records").insert');
  const afterWrite = handler.indexOf('if (!isCurrentSession()) return;', write);
  assert.ok(initial >= 0 && initial < lock && lock < write && afterWrite > write);
});

test('monthly admin review list discards stale reads and does not update controls after logout', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const start = source.indexOf('async function renderMonthlyAttendanceReviewRecords()');
  const end = source.indexOf('function installParentObserver()', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration;');
  const read = handler.indexOf('await db.from("monthly_attendance_review_records")');
  const afterRead = handler.indexOf('!isCurrentSession()', read);
  const catchGuard = handler.indexOf('requestId !== latestRequestId || !isCurrentSession()', read);
  const finallyGuard = handler.indexOf('requestId === latestRequestId && isCurrentSession()');
  assert.ok(capture >= 0 && capture < read);
  assert.ok(afterRead > read && catchGuard > read);
  assert.ok(finallyGuard > read);
});
