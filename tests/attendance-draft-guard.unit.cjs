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
    '\\nglobalThis.confirmAttendanceSessionClear = confirmAttendanceSessionClear;',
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
    '\\nglobalThis.confirmAttendanceSessionClear = confirmAttendanceSessionClear;',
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
    '\\nglobalThis.confirmAttendanceSessionClear = confirmAttendanceSessionClear;',
    sandbox
  );
  assert.equal(sandbox.confirmAttendanceSessionClear('2026-12-01 18:00 國一班 英文'), false);
});
