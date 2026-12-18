const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const stylesStart = source.indexOf('function attendanceInjectStyles()');
const stylesEnd = source.indexOf('function attendanceCalendarMonthRange(', stylesStart);
assert.ok(stylesStart >= 0 && stylesEnd > stylesStart, 'attendance styles must be defined');
const styles = source.slice(stylesStart, stylesEnd);


test('daily course list stays in the left column and attendance roster stays on the right', () => {
  const layoutStart = source.indexOf("\"<div class='attendance-day-layout'>\"");
  const leftStart = source.indexOf("\"<div class='attendance-left-column'>\"", layoutStart);
  const calendarStart = source.indexOf("\"<div id='attendanceCalendar'\"", leftStart);
  const coursePanelStart = source.indexOf("\"<div class='panel attendance-session-panel'>\"", calendarStart);
  const rosterPanelStart = source.indexOf("\"<div class='panel attendance-session-content-panel' id='attendanceSessionContent'>\"", coursePanelStart);
  assert.ok(layoutStart >= 0 && leftStart > layoutStart && calendarStart > leftStart, 'calendar must be in the left column');
  assert.ok(coursePanelStart > calendarStart && rosterPanelStart > coursePanelStart, 'daily course list must sit below calendar and roster must occupy the right column');
  assert.ok(source.includes("<h3>當日課程</h3>"), 'left column must show the daily course heading');
  assert.ok(source.includes("<h3>課程學生出缺席登記</h3>"), 'right column must show the attendance registration heading');
});
test('expanded daily attendance roster panel fills the available content width', () => {
  assert.match(styles, /\.attendance-session-content-panel\{display:block;width:100%;max-width:none;min-width:0;box-sizing:border-box;margin-top:16px\}/);
});

test('daily attendance roster table fills its panel without fixed-width horizontal scrolling', () => {
  assert.match(styles, /\.attendance-record-table\{width:100%;min-width:0;max-width:100%;table-layout:fixed\}/);
  assert.doesNotMatch(styles, /\.attendance-record-table[^"]*width:max-content/);
  assert.doesNotMatch(styles, /\.attendance-record-table[^"]*min-width:160px/);
});

test('mobile daily attendance roster renders each student as a complete card without horizontal scrolling', () => {
  assert.ok(styles.includes('@media(max-width:600px){.attendance-record-table-wrap{overflow-x:visible!important;width:100%;max-width:100%}'));
  assert.match(styles, /\.attendance-record-table thead\{display:none\}/);
  assert.match(styles, /\.attendance-record-table tbody tr\{display:block/);
  assert.match(styles, /\.attendance-record-table tbody td::before\{content:attr\(data-label\)/);
  assert.doesNotMatch(styles, /\.attendance-record-table\{width:760px/);
});
test('mobile attendance cards label every student and attendance field', () => {
  for (const label of ["學生編號", "學生姓名", "出缺席", "遲到分鐘", "打卡狀態"]) {
    assert.ok(source.includes("data-label='" + label + "'"), 'missing mobile card label: ' + label);
  }
});
test('daily attendance roster columns share the available width and controls can shrink', () => {
  for (const width of ['16%', '19%', '20%', '22.5%']) {
    assert.ok(styles.includes('width:' + width), 'expected proportional column width ' + width);
  }
  assert.match(styles, /\.attendance-record-table select,\.attendance-record-table input\{width:100%;min-width:0;max-width:100px/);
  assert.match(styles, /\.attendance-record-table \.attendance-status-select,\.attendance-record-table \.attendance-late-input,\.attendance-record-table \.attendance-checkin-select\{width:100%;min-width:0;max-width:100px/);
});


test('admin and parent attendance pages use 未帶卡 as the user-facing label', () => {
  const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
  for (const [name, pageSource] of [['admin attendance', source], ['parent attendance', parentSource]]) {
    assert.ok(pageSource.includes('未帶卡'), name + ' must display 未帶卡');
    assert.ok(!pageSource.includes('未打卡'), name + ' must not display the old 未打卡 wording');
  }
});


test('mobile attendance status selector matches the late-minutes input width', () => {
  assert.ok(styles.includes('@media(max-width:600px){.attendance-record-table .attendance-status-select{flex:0 1 34%!important;width:34%!important;max-width:34%!important}}'));
});


test('daily course selector and student attendance registration panels have distinct headings', () => {
  assert.ok(source.includes('<h3>課程學生出缺席登記</h3>'), 'course selector panel must identify student attendance registration');
  assert.ok(source.includes('<h3>當日課程</h3>'), 'selected course roster panel must identify the daily course');
});


test('desktop course registration panel stretches to match the calendar panel height', () => {
  assert.match(styles, /\.attendance-day-layout\{display:grid;grid-template-columns:minmax\(360px,435px\) minmax\(0,1fr\);gap:16px;align-items:stretch;margin-top:0\}/);
});


test('desktop attendance layout uses a left calendar/course column and a right student roster column', () => {
  assert.match(styles, /\.attendance-day-layout\{display:grid;grid-template-columns:minmax\(360px,435px\) minmax\(0,1fr\);gap:16px;align-items:stretch;margin-top:0\}/);
  assert.match(styles, /\.attendance-left-column\{display:flex;flex-direction:column;gap:16px;min-width:0\}/);
  assert.match(styles, /\.attendance-session-content-panel\{display:block;width:100%;max-width:none;min-width:0;box-sizing:border-box;margin:0\}/);
});
