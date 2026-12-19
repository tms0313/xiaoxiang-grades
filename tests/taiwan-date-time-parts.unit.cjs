const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const utilsSource = fs.readFileSync(path.join(__dirname, '..', 'app-utils.js'), 'utf8');
const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const monthlySource = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
const attendanceSource = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const auditSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');
const overviewSource = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const exportSource = fs.readFileSync(path.join(__dirname, '..', 'app-export.js'), 'utf8');
const alumniMockSource = fs.readFileSync(path.join(__dirname, '..', 'app-alumni-mock.js'), 'utf8');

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

test('shared Taiwan date ISO helper returns the Taipei calendar date across UTC year boundary', () => {
  assert.equal(sandbox.getTaiwanDateISO(new Date('2026-12-31T16:30:45.000Z')), '2027-01-01');
});

test('weekly overview derives the Taiwan calendar date from the shared formatter', () => {
  assert.match(overviewSource, /getTaiwanDateTimeParts\(\)/);
  assert.doesNotMatch(overviewSource, /new Intl\\.DateTimeFormat/);
});

test('admin login log date filtering uses the shared Taiwan date helper', () => {
  assert.match(auditSource, /getTaiwanDateISO\(logDate\)/);
  assert.doesNotMatch(auditSource, /logDateKeyFormatter/);
});

test('score CSV export uses the shared Taiwan date for its filename', () => {
  assert.match(exportSource, /getTaiwanDateISO/);
  assert.doesNotMatch(exportSource, /toLocaleDateString/);
});

test('alumni mock CSV export uses the shared Taiwan date for its filename', () => {
  assert.match(alumniMockSource, /getTaiwanDateISO/);
  assert.doesNotMatch(alumniMockSource, /toLocaleDateString/);
});

test('attendance calendar date uses the shared Taiwan timezone formatter', () => {
  const start = attendanceSource.indexOf('function attendanceTaipeiDateISO(');
  const end = attendanceSource.indexOf('function attendanceWeekRange(', start);
  assert.ok(start >= 0 && end > start, 'attendance Taiwan date helper must exist');
  const sandbox = {
    getTaiwanDateISO(dateValue) {
      assert.equal(dateValue, undefined);
      return '2027-01-01';
    }
  };
  vm.runInNewContext(
    attendanceSource.slice(start, end) +
      '\n' + 'globalThis.attendanceTaipeiDateISO = attendanceTaipeiDateISO;',
    sandbox
  );
  assert.equal(sandbox.attendanceTaipeiDateISO(), '2027-01-01');
  assert.doesNotMatch(attendanceSource.slice(start, end), /new Intl\.DateTimeFormat/);
});
