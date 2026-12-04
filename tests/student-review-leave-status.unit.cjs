const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');
const context = {};
vm.runInNewContext(source, context, { filename: 'app-admin-audit.js' });

const sessions = [
  { id: 'math-1', class_name: '國一班', subject: '數學' },
  { id: 'math-2', class_name: '國一班', subject: '數學' },
  { id: 'science-1', class_name: '國一班', subject: '自然' },
  { id: 'chinese-1', class_name: '國一班', subject: '國文' },
  { id: 'math-other-class', class_name: '國二班', subject: '數學' }
];

test('只有學生實際選修科目全部請假才判定為整週請假', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', ['數學'], sessions, records), true);
});

test('未選修的其他科目沒有請假紀錄也不會影響請假判斷', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', ['數學'], sessions, records), true);
});

test('只要其中一個已選修科目未全數請假，就不判定整週請假', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'science-1', student_id: 'p1', attendance_status: 'normal' }
  ];
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', ['數學', '自然'], sessions, records), false);
});

test('已選修科目缺少任何一堂課的請假紀錄時不判定為整週請假', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', ['數學'], sessions, records), false);
});

test('沒有該選修科目的本週課堂時不判定為整週請假', () => {
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', ['英文'], sessions, []), false);
});

test('其他班級的課堂與其他學生的請假紀錄不影響判斷', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-other-class', student_id: 'p1', attendance_status: 'normal' },
    { session_id: 'math-1', student_id: 'p2', attendance_status: 'normal' }
  ];
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', ['數學'], sessions, records), true);
});

test('沒有選修科目時不判定為整週請假', () => {
  assert.equal(context.isStudentAllEnrolledSubjectsOnLeave('p1', '國一班', [], sessions, []), false);
});


test('檢閱狀態只依家長實際檢閱紀錄判斷', () => {
  assert.equal(context.getStudentReviewStatusLabel(null), '未檢閱');
  assert.equal(context.getStudentReviewStatusLabel(undefined), '未檢閱');
  assert.equal(context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }), '已檢閱');
});

test('沒有成績或整週請假但沒有檢閱紀錄，仍顯示未檢閱', () => {
  const noScoreReviewRecord = null;
  const leaveWeekReviewRecord = null;
  assert.equal(context.getStudentReviewStatusLabel(noScoreReviewRecord), '未檢閱');
  assert.equal(context.getStudentReviewStatusLabel(leaveWeekReviewRecord), '未檢閱');
});
