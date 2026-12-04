const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');
const context = {};
vm.runInNewContext(source, context, { filename: 'app-admin-audit.js' });

const sessions = [
  { id: 's1', class_name: '國一班' },
  { id: 's2', class_name: '國一班' },
  { id: 's3', class_name: '國二班' }
];

test('整週每堂課都有請假紀錄才判定為請假', () => {
  const records = [
    { session_id: 's1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 's2', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(context.isStudentAllWeeklyCoursesOnLeave('p1', '國一班', sessions, records), true);
});

test('同週至少一堂正常出席就不判定為整週請假', () => {
  const records = [
    { session_id: 's1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 's2', student_id: 'p1', attendance_status: 'normal' }
  ];
  assert.equal(context.isStudentAllWeeklyCoursesOnLeave('p1', '國一班', sessions, records), false);
});

test('缺少任何一堂課的紀錄時不判定為整週請假', () => {
  const records = [
    { session_id: 's1', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(context.isStudentAllWeeklyCoursesOnLeave('p1', '國一班', sessions, records), false);
});

test('沒有本週課堂紀錄時不判定為整週請假', () => {
  assert.equal(context.isStudentAllWeeklyCoursesOnLeave('p1', '國一班', [], []), false);
});

test('其他班級的課堂與其他學生的請假紀錄不影響判斷', () => {
  const records = [
    { session_id: 's1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 's2', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 's3', student_id: 'p1', attendance_status: 'normal' },
    { session_id: 's1', student_id: 'p2', attendance_status: 'normal' }
  ];
  assert.equal(context.isStudentAllWeeklyCoursesOnLeave('p1', '國一班', sessions, records), true);
});
