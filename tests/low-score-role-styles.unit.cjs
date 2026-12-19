const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');

test('admin low scores use semibold while parent and teacher low scores retain their role-specific weights', () => {
  assert.ok(styles.includes('.low-score { color:#d32626; font-weight:600; }'),
    'global/admin low scores must use semibold 600');
  assert.ok(styles.includes('.parent-score-list .low-score { color:#d32626 !important; font-weight:800 !important; }'),
    'parent query low scores must retain weight 800');
  assert.ok(styles.includes('.teacher-score-value .low-score { color:#d32626 !important; font-weight:600 !important; }'),
    'teacher query low scores must use weight 600');
});


test('bulk score leave and absence styles apply to both attendance and mock-grade selectors', () => {
  const bulk = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');
  assert.ok(bulk.includes('select.matches("[data-bulk-status], [data-bulk-grade]")'),
    'style helper must cover both status and mock-grade dropdowns');
  assert.match(bulk, /if \(control\.matches\("\[data-bulk-grade\]"\)\) \{[\s\S]*?updateBulkAttendanceSelectStyle\(control\);/,
    'mock-grade dropdown must receive styles on initial render');
  assert.match(bulk, /if \(event\.target\.matches\("\[data-bulk-grade\]"\)\) \{\s*updateBulkAttendanceSelectStyle\(event\.target\);/,
    'mock-grade dropdown must refresh styles when its value changes');
});


test('attendance status and check-in dropdown labels are horizontally centered', () => {
  const attendance = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
  assert.ok(attendance.includes('.attendance-record-table .attendance-status-select,.attendance-record-table .attendance-checkin-select{text-align:center;text-align-last:center;-webkit-text-align-last:center;}'),
    'attendance and check-in dropdown text must be centered, including iOS Safari');
});
