const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const stylesStart = source.indexOf('function attendanceInjectStyles()');
const stylesEnd = source.indexOf('function attendanceCalendarMonthRange(', stylesStart);
assert.ok(stylesStart >= 0 && stylesEnd > stylesStart, 'attendance styles must be defined');
const styles = source.slice(stylesStart, stylesEnd);


test('daily attendance roster panel is outside the two-column calendar and session grid', () => {
  assert.match(source, /<div class='attendance-day-layout'>[\\s\\S]*?<\\/div>' \\+\\s*'<\\/div>' \\+\\s*'<div class='panel attendance-session-content-panel'/);
});

test('expanded daily attendance roster panel fills the available content width', () => {
  assert.match(styles, /\.attendance-session-content-panel\{display:block;width:100%;max-width:none;min-width:0;box-sizing:border-box;margin-top:16px\}/);
});

test('daily attendance roster table fills its panel without fixed-width horizontal scrolling', () => {
  assert.match(styles, /\.attendance-record-table\{width:100%;min-width:0;max-width:100%;table-layout:fixed\}/);
  assert.doesNotMatch(styles, /\.attendance-record-table[^"]*width:max-content/);
  assert.doesNotMatch(styles, /\.attendance-record-table[^"]*min-width:160px/);
});

test('daily attendance roster columns share the available width and controls can shrink', () => {
  for (const width of ['16%', '19%', '20%', '22.5%']) {
    assert.ok(styles.includes('width:' + width), 'expected proportional column width ' + width);
  }
  assert.match(styles, /\.attendance-record-table select,\.attendance-record-table input\{width:100%;min-width:0;max-width:100px/);
  assert.match(styles, /\.attendance-record-table \.attendance-status-select,\.attendance-record-table \.attendance-late-input,\.attendance-record-table \.attendance-checkin-select\{width:100%;min-width:0;max-width:100px/);
});
