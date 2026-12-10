const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const scheduleStart = source.indexOf('const ATTENDANCE_WEEKLY_SCHEDULE = [');
const helperStart = source.indexOf('function getAttendanceScheduledSessions(', scheduleStart);
const helperEnd = source.indexOf('\n}', helperStart) + 2;

assert.ok(scheduleStart >= 0, 'weekly attendance schedule must exist');
assert.ok(helperStart > scheduleStart, 'schedule filtering helper must exist');
assert.ok(helperEnd > helperStart, 'schedule filtering helper must be complete');

const sandbox = {};
vm.runInNewContext(
  source.slice(scheduleStart, helperEnd) +
    '\nglobalThis.schedule = ATTENDANCE_WEEKLY_SCHEDULE;' +
    '\nglobalThis.getSessions = getAttendanceScheduledSessions;',
  sandbox
);

test('Thursday Chinese sessions keep paused classes disabled and restore grade three at 17:30', () => {
  const thursdayChinese = Array.from(sandbox.schedule).filter(item =>
    item.day === 4 && item.subject === '國文'
  );

  assert.equal(thursdayChinese.length, 3);
  assert.deepEqual(
    thursdayChinese.map(item => [item.className, item.time, item.enabled !== false]),
    [
      ['國二班', '17:30', false],
      ['國一班', '19:00', false],
      ['國三班', '17:30', true]
    ]
  );
});

test('only the restored grade-three Thursday Chinese session appears in daily attendance choices', () => {
  const thursdaySessions = Array.from(sandbox.getSessions(4));
  assert.deepEqual(
    thursdaySessions.map(item => [item.className, item.subject, item.time]),
    [['國三班', '國文', '17:30']]
  );
});

test('other weekday attendance sessions remain available and sorted by time', () => {
  const mondaySessions = Array.from(sandbox.getSessions(1));
  assert.deepEqual(
    mondaySessions.map(item => [item.className, item.subject, item.time]),
    [
      ['國二班', '英文', '18:00'],
      ['國一班', '數學', '19:00']
    ]
  );
  assert.equal(Array.from(sandbox.getSessions(6)).length, 4);
});
