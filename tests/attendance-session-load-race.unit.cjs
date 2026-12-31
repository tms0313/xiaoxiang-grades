const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const start = source.indexOf('async function loadAttendanceSessionStudents()');
const end = source.indexOf('\nlet attendanceSaveInProgress', start);
assert.ok(start >= 0 && end > start, 'attendance session loader must exist');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function createQuery(terminal) {
  const query = {
    select() { return query; },
    eq() { return query; },
    order() { return terminal(); },
    maybeSingle() { return terminal(); }
  };
  return query;
}

test('a stale first-stage attendance load cannot start follow-up queries or replace the current panel', async () => {
  const sessionLookup = deferred();
  const studentsLookup = deferred();
  const calls = [];
  const panel = { innerHTML: '' };
  const sandbox = {
    appSessionGeneration: 1,
    currentUser: { id: 'admin-user' },
    isCurrentAppSession: (generation, userId) =>
      generation === sandbox.appSessionGeneration &&
      Boolean(sandbox.currentUser) &&
      String(sandbox.currentUser.id) === String(userId),
    attendanceLoadRequestId: 0,
    appSessionGeneration: 1,
    currentUser: { id: 'active-admin' },
    isCurrentAppSession: (generation, userId) =>
      generation === 1 && userId === 'active-admin',
    getAttendanceRosterForSession: () => studentsLookup.promise,
    attendanceSelectedDate: '2026-12-07',
    attendanceSelectedSession: {
      className: '國一班',
      subject: '數學',
      time: '19:00'
    },
    attendanceSavedSessionId: 'current-session',
    attendanceInitialDraftRows: [{ student_id: 'current-student' }],
    attendanceLoadedStudents: [{ id: 'current-student' }],
    $: id => id === 'attendanceSessionContent' ? panel : null,
    db: {
      from(table) {
        calls.push(table);
        if (table === 'attendance_sessions') {
          return createQuery(() => sessionLookup.promise);
        }
        if (table === 'students') {
          return createQuery(() => studentsLookup.promise);
        }
        throw new Error('Unexpected follow-up query: ' + table);
      }
    }
  };

  vm.runInNewContext(
    source.slice(start, end) +
      '\nglobalThis.load = loadAttendanceSessionStudents;' +
      '\nglobalThis.getRequestId = () => attendanceLoadRequestId;' +
      '\nglobalThis.getSavedSessionId = () => attendanceSavedSessionId;' +
      '\nglobalThis.getInitialDraftRows = () => attendanceInitialDraftRows;' +
      '\nglobalThis.getLoadedStudents = () => attendanceLoadedStudents;',
    sandbox
  );

  const pendingLoad = sandbox.load();
  assert.equal(sandbox.getRequestId(), 1);
  assert.match(panel.innerHTML, /正在載入學生名單/);

  // 模擬新課堂已開始載入，並建立新課堂自己的狀態快照。
  sandbox.attendanceLoadRequestId = 2;
  // 模擬帳號已切換；舊 Session 的非同步結果不得更新新帳號畫面。
  sandbox.appSessionGeneration = 2;
  sandbox.currentUser = { id: 'new-admin-user' };
  sandbox.attendanceSavedSessionId = 'current-session';
  sandbox.attendanceInitialDraftRows = [{ student_id: 'current-student' }];
  sandbox.attendanceLoadedStudents = [{ id: 'current-student' }];
  sessionLookup.resolve({ data: { id: 'stale-session' }, error: null });
  studentsLookup.resolve({ data: [], error: null });

  await pendingLoad;

  assert.deepEqual(calls, ['attendance_sessions']);
  assert.match(panel.innerHTML, /正在載入學生名單及既有紀錄/);
  assert.equal(sandbox.getSavedSessionId(), 'current-session');
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getInitialDraftRows())),
    [{ student_id: 'current-student' }]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getLoadedStudents())),
    [{ id: 'current-student' }]
  );
});

const clearStart = source.indexOf('async function clearAttendanceSessionRecords()');
const clearEnd = source.indexOf('\nfunction resetAttendanceStateAfterLogout()', clearStart);
assert.ok(clearStart >= 0 && clearEnd > clearStart, 'attendance session clear handler must exist');
const clearHandler = source.slice(clearStart, clearEnd);

test('clearing an attendance session is bound to the initiating authenticated session', () => {
  const capture = clearHandler.indexOf('const sessionGeneration = appSessionGeneration');
  const confirm = clearHandler.indexOf('confirmAttendanceSessionClear(sessionLabel)');
  const beforeDelete = clearHandler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', confirm);
  const deletion = clearHandler.indexOf('await db.from("attendance_sessions").delete()');
  const afterDelete = clearHandler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', deletion);
  const catchBlock = clearHandler.indexOf('catch (error)');
  const catchGuard = clearHandler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', catchBlock);
  assert.ok(capture >= 0 && capture < confirm);
  assert.ok(beforeDelete > confirm && beforeDelete < deletion);
  assert.ok(afterDelete > deletion);
  assert.ok(catchGuard > catchBlock);
});


test('attendance calendar marks are bound to the initiating authenticated session', () => {
  const start = source.indexOf('async function loadAttendanceCalendarMarks()');
  const end = source.indexOf('// 管理員：自訂日期範圍', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration;');
  const session = handler.indexOf('const sessionUserId = currentUser && currentUser.id;', capture);
  const initialGuard = handler.indexOf('if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;', session);
  const read = handler.indexOf('await db.from("attendance_sessions")');
  const afterRead = handler.indexOf('!isCurrentAppSession(sessionGeneration, sessionUserId)', read);
  assert.ok(capture >= 0 && capture < session && session < initialGuard && initialGuard < read);
  assert.ok(afterRead > read);
});

test('attendance weekly overview checks the initiating session after each asynchronous data load', () => {
  const start = source.indexOf('async function loadAttendanceWeeklyOverview()');
  const end = source.indexOf('// 在原有出缺席管理頁面上方', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration;');
  const firstRead = handler.indexOf('await Promise.all([');
  const firstGuard = handler.indexOf('!isCurrentAppSession(sessionGeneration, sessionUserId)', firstRead);
  const secondRead = handler.indexOf('await fetchAllRows(() => db.from("attendance_records")', firstRead);
  const secondGuard = handler.indexOf('!isCurrentAppSession(sessionGeneration, sessionUserId)', secondRead);
  assert.ok(capture >= 0 && capture < firstRead);
  assert.ok(firstGuard > firstRead && firstGuard < secondRead);
  assert.ok(secondGuard > secondRead);
});

test('attendance session roster and records reads cannot update a different authenticated session', () => {
  const start = source.indexOf('async function loadAttendanceSessionStudents()');
  const end = source.indexOf('\nlet attendanceSaveInProgress', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration;');
  const firstRead = handler.indexOf('await Promise.all([');
  const firstGuard = handler.indexOf('!isCurrentAppSession(sessionGeneration, sessionUserId)', firstRead);
  const secondRead = handler.indexOf('await db');
  const secondGuard = handler.indexOf('!isCurrentAppSession(sessionGeneration, sessionUserId)', secondRead);
  assert.ok(capture >= 0 && capture < firstRead);
  assert.ok(firstGuard > firstRead && firstGuard < secondRead);
  assert.ok(secondGuard > secondRead);
});
