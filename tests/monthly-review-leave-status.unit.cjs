const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const adminSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');
const monthlySource = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');

test('monthly review queries attendance sessions and attendance records for the selected month', () => {
  assert.match(monthlySource, /db\.from\("attendance_sessions"\)/);
  assert.match(monthlySource, /\.select\("id, class_name, subject, attendance_records\(student_id, attendance_status\)"\)/);
  assert.match(monthlySource, /\.gte\("session_date", selectedMonth \+ "-01"\)/);
  assert.match(monthlySource, /\.lte\("session_date", monthEnd\)/);
});

test('monthly review retains leave label and appends reviewed or pending state', () => {
  assert.match(monthlySource, /record \? "請假／已檢閱" : "請假／未檢閱"/);
  assert.match(monthlySource, /if \(allEnrolledSubjectsOnLeave\) leaveCount\+\+/);
  assert.match(monthlySource, /整月請假/);
});

test('monthly leave detection uses only enrolled subjects and requires every monthly session to be leave', () => {
  const start = adminSource.indexOf('function isStudentAllEnrolledSubjectsOnLeave(');
  const end = adminSource.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'shared leave detection helper must exist');
  const sandbox = {};
  vm.runInNewContext(
    adminSource.slice(start, end) + '\nglobalThis.check = isStudentAllEnrolledSubjectsOnLeave;',
    sandbox
  );
  const sessions = [
    { id: 'math-1', class_name: '國一班', subject: '數學' },
    { id: 'math-2', class_name: '國一班', subject: '數學' },
    { id: 'science-1', class_name: '國一班', subject: '自然' },
    { id: 'other-class', class_name: '國二班', subject: '數學' }
  ];
  const allLeave = [
    { session_id: 'math-1', student_id: 's1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 's1', attendance_status: 'leave' }
  ];
  assert.equal(sandbox.check('s1', '國一班', ['數學'], sessions, allLeave), true);
  assert.equal(sandbox.check('s1', '國一班', ['數學', '自然'], sessions, allLeave), false);
  assert.equal(sandbox.check('s1', '國一班', ['數學'], sessions, [
    ...allLeave,
    { session_id: 'math-2', student_id: 's1', attendance_status: 'normal' }
  ]), false);
  assert.equal(sandbox.check('s1', '國一班', ['英文'], sessions, []), false);
});
