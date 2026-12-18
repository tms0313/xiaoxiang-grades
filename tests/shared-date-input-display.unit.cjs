const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const utilsSource = read('app-utils.js');
const scoreEntrySource = read('app-score-entry.js');
const attendanceSource = read('attendance.js');

test('shared date input formatter converts ISO dates to slash display without changing empty values', () => {
  const start = utilsSource.indexOf('function formatDateInputDisplay(');
  const end = utilsSource.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'shared date input formatter must exist');
  const sandbox = {};
  vm.runInNewContext(
    utilsSource.slice(start, end) + '\nglobalThis.formatDateInputDisplay = formatDateInputDisplay;',
    sandbox
  );
  assert.equal(sandbox.formatDateInputDisplay('2026-12-18'), '2026/12/18');
  assert.equal(sandbox.formatDateInputDisplay('2026-01-02'), '2026/01/02');
  assert.equal(sandbox.formatDateInputDisplay(''), '');
  assert.equal(sandbox.formatDateInputDisplay(null), '');
});

test('weekly score entry uses the shared formatter and has no page-local duplicate', () => {
  assert.match(scoreEntrySource, /formatDateInputDisplay\(start\)/);
  assert.match(scoreEntrySource, /formatDateInputDisplay\(end\)/);
  assert.doesNotMatch(scoreEntrySource, /function formatExamDateDisplay\(/);
});

test('attendance weekly overview uses the shared formatter and has no page-local duplicate', () => {
  assert.match(attendanceSource, /formatDateInputDisplay\(attendanceWeeklyOverviewStart\)/);
  assert.match(attendanceSource, /formatDateInputDisplay\(attendanceWeeklyOverviewEnd\)/);
  assert.doesNotMatch(attendanceSource, /function formatAttendanceOverviewDate\(/);
});
