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

function makeLeaveIndexes(records) {
  const separator = String.fromCharCode(0);
  const sessionsByClassSubject = new Map();
  sessions.forEach(session => {
    const key = String(session.class_name) + separator + String(session.subject).trim();
    if (!sessionsByClassSubject.has(key)) sessionsByClassSubject.set(key, []);
    sessionsByClassSubject.get(key).push(String(session.id));
  });
  const attendanceByStudentSession = new Map(
    records.map(record => [
      String(record.student_id) + separator + String(record.session_id),
      record.attendance_status
    ])
  );
  return { sessionsByClassSubject, attendanceByStudentSession };
}

function isAllLeave(studentId, className, enrolledSubjects, records) {
  const indexes = makeLeaveIndexes(records);
  return context.isStudentAllEnrolledSubjectsOnLeave(
    studentId, className, enrolledSubjects,
    indexes.sessionsByClassSubject, indexes.attendanceByStudentSession
  );
}

test('只有學生實際選修科目全部請假才判定為整週請假', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(isAllLeave('p1', '國一班', ['數學'], records), true);
});

test('未選修的其他科目沒有請假紀錄也不會影響請假判斷', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(isAllLeave('p1', '國一班', ['數學'], records), true);
});

test('只要其中一個已選修科目未全數請假，就不判定整週請假', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'science-1', student_id: 'p1', attendance_status: 'normal' }
  ];
  assert.equal(isAllLeave('p1', '國一班', ['數學', '自然'], records), false);
});

test('已選修科目缺少任何一堂課的請假紀錄時不判定為整週請假', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' }
  ];
  assert.equal(isAllLeave('p1', '國一班', ['數學'], records), false);
});

test('沒有該選修科目的本週課堂時不判定為整週請假', () => {
  assert.equal(isAllLeave('p1', '國一班', ['英文'], []), false);
});

test('其他班級的課堂與其他學生的請假紀錄不影響判斷', () => {
  const records = [
    { session_id: 'math-1', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-2', student_id: 'p1', attendance_status: 'leave' },
    { session_id: 'math-other-class', student_id: 'p1', attendance_status: 'normal' },
    { session_id: 'math-1', student_id: 'p2', attendance_status: 'normal' }
  ];
  assert.equal(isAllLeave('p1', '國一班', ['數學'], records), true);
});

test('沒有選修科目時不判定為整週請假', () => {
  assert.equal(isAllLeave('p1', '國一班', [], []), false);
});

test('沒有成績的學生仍須完成家長檢閱', () => {
  assert.equal(context.getStudentReviewStatusLabel(null, false), '未檢閱');
  assert.equal(
    context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }, false),
    '已檢閱'
  );
});

test('所有實際選修課程整週都請假且家長尚未檢閱時，顯示請假／未檢閱', () => {
  assert.equal(context.getStudentReviewStatusLabel(null, true), '請假／未檢閱');
});

test('整週請假的學生完成家長檢閱後，顯示請假／已檢閱', () => {
  assert.equal(
    context.getStudentReviewStatusLabel({ reviewed_at: '2026-11-28T10:00:00Z' }, true),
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
    context.getStudentReviewStatusLabel(student.reviewRecord, student.allLeave)
  );
  const reviewedCount = statuses.filter(status => status.includes('已檢閱')).length;
  assert.equal(statuses.length, 3);
  assert.equal(reviewedCount, 1);
  assert.equal(Math.round(reviewedCount / statuses.length * 100), 33);
});

test('the old weekly-score presence helper is no longer part of the production module', () => {
  assert.doesNotMatch(source, /function hasStudentWeeklyScore\(/);
});
