const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const start = source.indexOf('function normalizeAttendanceDraftRows(');
const end = source.indexOf('function getAttendanceDraftRows()', start);
assert.ok(start >= 0 && end > start, 'attendance draft comparison helpers must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.normalizeAttendanceDraftRows = normalizeAttendanceDraftRows;' +
  '\nglobalThis.hasAttendanceDraftChanges = hasAttendanceDraftChanges;',
  sandbox
);
const normalize = sandbox.normalizeAttendanceDraftRows;
const hasChanges = sandbox.hasAttendanceDraftChanges;

test('unchanged attendance rows are not treated as an unsaved draft', () => {
  const rows = [
    { student_id: 's2', status: 'leave', lateRaw: '0', checkin: '' },
    { student_id: 's1', status: 'normal', lateRaw: '5', checkin: 'checked_in' }
  ];
  assert.equal(hasChanges(rows, rows.map(row => ({ ...row }))), false);
});

test('draft comparison is independent of row order', () => {
  const initial = [
    { student_id: 's1', status: 'normal', lateRaw: '0', checkin: 'checked_in' },
    { student_id: 's2', status: 'leave', lateRaw: '0', checkin: '' }
  ];
  assert.equal(hasChanges(initial, [...initial].reverse()), false);
});

test('detects changes to attendance status, late minutes and check-in status', () => {
  const initial = [{ student_id: 's1', status: 'normal', lateRaw: '0', checkin: 'checked_in' }];
  for (const changed of [
    { ...initial[0], status: 'leave' },
    { ...initial[0], lateRaw: '10' },
    { ...initial[0], checkin: 'not_checked_in' }
  ]) {
    assert.equal(hasChanges(initial, [changed]), true);
  }
});

test('normalizes numeric and string field values consistently', () => {
  const initial = [{ student_id: 1, status: 'normal', lateRaw: 0, checkin: 'checked_in' }];
  const current = [{ student_id: '1', status: 'normal', lateRaw: '0', checkin: 'checked_in' }];
  assert.deepEqual(JSON.parse(JSON.stringify(normalize(initial))), JSON.parse(JSON.stringify(normalize(current))));
  assert.equal(hasChanges(initial, current), false);
});

test('detects removed or newly added student rows', () => {
  const initial = [{ student_id: 's1', status: 'normal', lateRaw: '0', checkin: 'checked_in' }];
  assert.equal(hasChanges(initial, []), true);
  assert.equal(hasChanges([], initial), true);
});

test('clearing a session asks about unsaved draft changes before deletion confirmation', () => {
  const calls = [];
  const sandbox = {
    confirmAttendanceDraftDiscard(label) {
      calls.push(['draft', label]);
      return true;
    },
    confirm(message) {
      calls.push(['delete', message]);
      return true;
    }
  };
  vm.runInNewContext(
    source.slice(source.indexOf('function confirmAttendanceSessionClear('), source.indexOf('async function clearAttendanceSessionRecords()')) +
    '\nglobalThis.confirmAttendanceSessionClear = confirmAttendanceSessionClear;',
    sandbox
  );
  assert.equal(sandbox.confirmAttendanceSessionClear('2026-12-01 18:00 國一班 英文'), true);
  assert.equal(calls[0][0], 'draft');
  assert.equal(calls[0][1], '清除整堂紀錄');
  assert.equal(calls[1][0], 'delete');
});

test('canceling the unsaved-draft warning prevents the deletion confirmation', () => {
  let deletionPrompted = false;
  const sandbox = {
    confirmAttendanceDraftDiscard() { return false; },
    confirm() { deletionPrompted = true; return true; }
  };
  vm.runInNewContext(
    source.slice(source.indexOf('function confirmAttendanceSessionClear('), source.indexOf('async function clearAttendanceSessionRecords()')) +
    '\nglobalThis.confirmAttendanceSessionClear = confirmAttendanceSessionClear;',
    sandbox
  );
  assert.equal(sandbox.confirmAttendanceSessionClear('2026-12-01 18:00 國一班 英文'), false);
  assert.equal(deletionPrompted, false);
});

test('canceling the deletion confirmation keeps the clear action canceled', () => {
  const sandbox = {
    confirmAttendanceDraftDiscard() { return true; },
    confirm() { return false; }
  };
  vm.runInNewContext(
    source.slice(source.indexOf('function confirmAttendanceSessionClear('), source.indexOf('async function clearAttendanceSessionRecords()')) +
    '\nglobalThis.confirmAttendanceSessionClear = confirmAttendanceSessionClear;',
    sandbox
  );
  assert.equal(sandbox.confirmAttendanceSessionClear('2026-12-01 18:00 國一班 英文'), false);
});


const adminDashboardSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-dashboard.js'), 'utf8');

function runAdminTabHashChange(options) {
  const settings = options || {};
  const start = adminDashboardSource.indexOf('function handleAdminTabHashChange()');
  const end = adminDashboardSource.indexOf('\nfunction renderAdminDashboard()', start);
  assert.ok(start >= 0 && end > start, 'admin tab hash handler must exist');
  const calls = { discard: [], replace: [], renders: 0 };
  const sandbox = {
    window: {
      location: { hash: '#admin/' + (settings.nextTab || 'scores') },
      history: { replaceState() { calls.replace.push(Array.from(arguments)); } }
    },
    document: { getElementById() { return {}; } },
    getAdminTabFromHash() { return settings.nextTab || 'scores'; },
    blockAttendanceNavigationDuringSave() { return settings.saving === true; },
    confirmAttendanceDraftDiscard(label) {
      calls.discard.push(label);
      return settings.allowDiscard === true;
    },
    captureAdminTabState() { calls.captures = (calls.captures || 0) + 1; },
    renderAdminTab() { calls.renders += 1; }
  };
  vm.runInNewContext(
    'let activeTab = ' + JSON.stringify(settings.activeTab || 'attendance') + ';\n' +
    adminDashboardSource.slice(start, end) +
    '\nglobalThis.api = { handleAdminTabHashChange, getActiveTab: () => activeTab };',
    sandbox
  );
  sandbox.api.handleAdminTabHashChange();
  return { activeTab: sandbox.api.getActiveTab(), calls };
}

test('an active attendance save blocks date and session switching before draft checks', () => {
  const dateStart = source.indexOf('calendar.querySelectorAll("[data-attendance-calendar-date]")', source.indexOf('function renderAttendanceCalendar'));
  const dateHandler = source.slice(dateStart, source.indexOf('calendar.querySelectorAll("[data-attendance-calendar-month]"', dateStart));
  const sessionHandler = source.slice(source.indexOf('content.querySelectorAll("[data-attendance-session]")'), source.indexOf('\n}\n\nasync function loadAttendanceSessionStudents'));
  assert.ok(dateHandler.indexOf('blockAttendanceNavigationDuringSave()') >= 0);
  assert.ok(dateHandler.indexOf('blockAttendanceNavigationDuringSave()') < dateHandler.indexOf('attendanceSelectedDate ='));
  assert.ok(sessionHandler.indexOf('blockAttendanceNavigationDuringSave()') >= 0);
  assert.ok(sessionHandler.indexOf('blockAttendanceNavigationDuringSave()') < sessionHandler.indexOf('attendanceSelectedSession ='));
});

test('attendance navigation guard reports and blocks while a save is in progress', () => {
  const start = source.indexOf('function blockAttendanceNavigationDuringSave()');
  const end = source.indexOf('\nfunction buildAttendanceRecordPayload', start);
  assert.ok(start >= 0 && end > start);
  const message = { className: '', textContent: '' };
  const sandbox = { $(id) { return id === 'attendanceSaveMessage' ? message : null; } };
  vm.runInNewContext('let attendanceSaveInProgress = true;\n' + source.slice(start, end) + '\nglobalThis.guard = blockAttendanceNavigationDuringSave;', sandbox);
  assert.equal(sandbox.guard(), true);
  assert.equal(message.className, 'attendance-status-message error');
  assert.match(message.textContent, /正在儲存/);
});

test('rendering an attendance management view preserves the selected session and clears only the old draft snapshot', () => {
  const start = source.indexOf('function renderAttendanceManagement()');
  const end = source.indexOf('async function loadAttendanceSessionStudents()', start);
  assert.ok(start >= 0 && end > start, 'attendance management renderer must exist');
  const renderer = source.slice(start, end);
  const snapshotReset = renderer.indexOf('attendanceInitialDraftRows = [];');
  const contentRender = renderer.indexOf('content.innerHTML =');
  assert.ok(!renderer.includes('attendanceSelectedSession = null;'));
  assert.ok(snapshotReset >= 0 && snapshotReset < contentRender);
  assert.match(renderer, /if \(attendanceSelectedSession\) loadAttendanceSessionStudents\(\)/);
});

test('canceling an admin tab switch from attendance restores the attendance hash and keeps the page active', () => {
  const result = runAdminTabHashChange({ activeTab: 'attendance', nextTab: 'scores', allowDiscard: false });
  assert.equal(result.activeTab, 'attendance');
  assert.deepEqual(result.calls.discard, ['離開出缺席管理頁']);
  assert.equal(result.calls.renders, 0);
  assert.equal(result.calls.replace.length, 1);
  assert.deepEqual(result.calls.replace[0], [null, '', '#admin/attendance']);
});

test('confirming an admin tab switch from attendance renders the requested tab', () => {
  const result = runAdminTabHashChange({ activeTab: 'attendance', nextTab: 'scores', allowDiscard: true });
  assert.equal(result.activeTab, 'scores');
  assert.deepEqual(result.calls.discard, ['離開出缺席管理頁']);
  assert.equal(result.calls.renders, 1);
  assert.equal(result.calls.replace.length, 0);
});

test('switching between non-attendance admin tabs does not prompt about attendance drafts', () => {
  const result = runAdminTabHashChange({ activeTab: 'overview', nextTab: 'scores', allowDiscard: false });
  assert.equal(result.activeTab, 'scores');
  assert.deepEqual(result.calls.discard, []);
  assert.equal(result.calls.renders, 1);
});


test('an active attendance save prevents leaving the attendance admin tab', () => {
  const result = runAdminTabHashChange({ activeTab: 'attendance', nextTab: 'scores', saving: true, allowDiscard: true });
  assert.equal(result.activeTab, 'attendance');
  assert.deepEqual(result.calls.discard, []);
  assert.equal(result.calls.renders, 0);
  assert.deepEqual(result.calls.replace[0], [null, '', '#admin/attendance']);
});


test('attendance save requires the initiating authenticated session before reading controls or locking the save button', () => {
  const start = source.indexOf('async function saveAttendanceSessionRecords()');
  const end = source.indexOf('function confirmAttendanceSessionClear(', start);
  assert.ok(start >= 0 && end > start, 'attendance save handler must exist');
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration;');
  const user = handler.indexOf('const sessionUserId = currentUser && currentUser.id;', capture);
  const guard = handler.indexOf('if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;', user);
  const firstDomRead = handler.indexOf('const button = $("attendanceSaveButton");');
  const lock = handler.indexOf('attendanceSaveInProgress = true;');
  const write = handler.indexOf('await db');
  assert.ok(capture >= 0 && capture < user);
  assert.ok(user > capture && user < guard);
  assert.ok(guard > user && guard < firstDomRead);
  assert.ok(firstDomRead < lock && lock < write);
});
