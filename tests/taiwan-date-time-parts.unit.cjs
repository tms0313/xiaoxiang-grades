const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const utilsSource = fs.readFileSync(path.join(__dirname, '..', 'app-utils.js'), 'utf8');
const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const monthlySource = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
const attendanceSource = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');

const sandbox = {};
vm.runInNewContext(
  utilsSource + '\nglobalThis.getTaiwanDateTimeParts = getTaiwanDateTimeParts; globalThis.getTaiwanDateISO = getTaiwanDateISO;',
  sandbox
);

test('shared Taiwan date parts use Asia/Taipei calendar and 24-hour time', () => {
  const result = sandbox.getTaiwanDateTimeParts(new Date('2026-12-31T16:30:45.000Z'));
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    year: '2027',
    month: '01',
    day: '01',
    literal: ':',
    hour: '00',
    minute: '30',
    second: '45'
  });
});

test('parent attendance keeps its local cache while using the shared Taiwan formatter', () => {
  assert.match(parentSource, /let cachedTaiwanDateTime = null;/);
  assert.match(parentSource, /cachedTaiwanDateTime = getTaiwanDateTimeParts\(new Date\(\)\)/);
  assert.doesNotMatch(parentSource, /new Intl\.DateTimeFormat\("en-CA"/);
});

test('monthly attendance review derives year and month from the shared Taiwan formatter', () => {
  assert.match(monthlySource, /const parts = getTaiwanDateTimeParts\(\)/);
  assert.doesNotMatch(monthlySource, /new Intl\.DateTimeFormat\("en-CA"/);
});

test('attendance calendar date uses the shared Taiwan timezone formatter', () => {
  const start = attendanceSource.indexOf('function attendanceTaipeiDateISO(');
  const end = attendanceSource.indexOf('function attendanceWeekRange(', start);
  assert.ok(start >= 0 && end > start, 'attendance Taiwan date helper must exist');
  const sandbox = {
    getTaiwanDateTimeParts(dateValue) {
      assert.equal(dateValue, undefined);
      return { year: '2027', month: '01', day: '01' };
    }
  };
  vm.runInNewContext(
    attendanceSource.slice(start, end) +
      '\n' + 'globalThis.attendanceTaipeiDateISO = attendanceTaipeiDateISO;',
    sandbox
  );
  assert.equal(sandbox.attendanceTaipeiDateISO(), '2027-01-01');
  assert.match(attendanceSource.slice(start, end), /getTaiwanDateISO/);
  assert.doesNotMatch(attendanceSource.slice(start, end), /new Intl\.DateTimeFormat/);
});
