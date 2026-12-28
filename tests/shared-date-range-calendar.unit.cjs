const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const utilsSource = read('app-utils.js');
const attendanceSource = read('attendance.js');
const scoreEntrySource = read('app-score-entry.js');

const helperStart = utilsSource.indexOf('function buildDateRangeCalendarHtml(');
const helperEnd = utilsSource.indexOf('\n}', helperStart) + 2;
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'shared date range calendar renderer must exist');
const sandbox = {};
vm.runInNewContext(
  utilsSource.slice(helperStart, helperEnd) + '\nglobalThis.buildDateRangeCalendarHtml = buildDateRangeCalendarHtml;',
  sandbox
);

test('shared date range calendar renders month grid, selected dates and range with caller-specific attributes', () => {
  const html = sandbox.buildDateRangeCalendarHtml({
    year: 2024,
    monthIndex: 1,
    startDate: '2024-02-10',
    endDate: '2024-02-12',
    selectingEnd: false,
    navAttribute: 'data-test-nav',
    dateAttribute: 'data-test-date'
  });

  assert.match(html, /2024 年 2 月/);
  assert.match(html, /data-test-nav='-1'/);
  assert.match(html, /data-test-nav='1'/);
  assert.match(html, /data-test-date='2024-02-10'>10<\/button>/);
  assert.match(html, /data-test-date='2024-02-12'>12<\/button>/);
  assert.match(html, /class='attendance-calendar-day selected'/);
  assert.match(html, /class='attendance-calendar-day in-range'/);
  assert.match(html, /請選擇開始日期/);
  assert.equal((html.match(/data-test-date=/g) || []).length, 29, 'February 2024 must render all 29 days');
});

test('shared date range calendar preserves end-date prompt when choosing the second date', () => {
  const html = sandbox.buildDateRangeCalendarHtml({
    year: 2026,
    monthIndex: 11,
    startDate: '2026-12-20',
    endDate: '',
    selectingEnd: true,
    navAttribute: 'data-exam-calendar-nav',
    dateAttribute: 'data-exam-calendar-date'
  });

  assert.match(html, /2026 年 12 月/);
  assert.match(html, /data-exam-calendar-date='2026-12-20'/);
  assert.match(html, /請選擇結束日期/);
});

test('attendance and weekly score entry delegate calendar markup to the shared renderer', () => {
  assert.match(attendanceSource, /buildDateRangeCalendarHtml\(/);
  assert.match(scoreEntrySource, /buildDateRangeCalendarHtml\(/);
  assert.doesNotMatch(attendanceSource, /function renderAttendanceOverviewDateCalendar\(\)[\s\S]*?const offset = new Date/);
  assert.doesNotMatch(scoreEntrySource, /function renderExamDateCalendar\(\)[\s\S]*?const offset = new Date/);
});
