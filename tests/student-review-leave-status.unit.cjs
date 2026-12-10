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


test('沒有考試或沒有成績，只要不是整週所有選修課程都請假，就必須檢閱', () => {
  assert.equal(context.getStudentReviewStatusLabel(null, true, false), '未檢閱');
  assert.equal(context.getStudentReviewStatusLabel(undefined, true, false), '未檢閱');
  assert.equal(context.getStudentReviewStatusLabel(null, false, false), '未檢閱');
  assert.equal(
    context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }, false, false),
    '已檢閱'
  );
});

test('所有實際選修課程整週都請假且家長尚未檢閱時，顯示請假／未檢閱', () => {
  assert.equal(context.getStudentReviewStatusLabel(null, false, true), '請假／未檢閱');
});

test('整週請假的學生完成家長檢閱後，顯示請假／已檢閱', () => {
  assert.equal(
    context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }, false, true),
    '請假／已檢閱'
  );
});

test('未檢閱、已檢閱及請假學生全部計入班級檢閱完成率分母', () => {
  const students = [
    { reviewRecord: null, allLeave: false },
    { reviewRecord: null, allLeave: true },
    { reviewRecord: { reviewed_at: '2026-11-28T10:00:00Z' }, allLeave: true }
  ];
  const statuses = students.map(student =>
    context.getStudentReviewStatusLabel(student.reviewRecord, false, student.allLeave)
  );
  const reviewedCount = statuses.filter(status => status.includes('已檢閱')).length;
  assert.equal(statuses.length, 3);
  assert.equal(reviewedCount, 1);
  assert.equal(Math.round(reviewedCount / statuses.length * 100), 33);
});

test('0 分仍視為有效週成績，不會被歸類為無成績', () => {
  const scores = [{ student_id: 'p1', exam_id: 'e1', subject: '數學', score: 0, correct_count: null }];
  assert.equal(context.hasStudentWeeklyScore('p1', 'e1', scores, ['數學']), true);
});

test('非選修科目成績不會讓學生被判定為有週成績', () => {
  const scores = [{ student_id: 'p1', exam_id: 'e1', subject: '英文', score: 88, correct_count: null }];
  assert.equal(context.hasStudentWeeklyScore('p1', 'e1', scores, ['數學']), false);
});


test('leave status is retained independently from weekly review completion', () => {
  assert.equal(context.getStudentReviewStatusLabel(null, false, true), '請假／未檢閱');
  assert.equal(
    context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }, false, true),
    '請假／已檢閱'
  );
  assert.equal(context.getStudentReviewStatusLabel(null, false, false), '未檢閱');
  assert.equal(
    context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }, false, false),
    '已檢閱'
  );
});
