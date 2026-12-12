const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');

function loadDefaultExamSelector() {
  const start = source.indexOf('function getDefaultStudentReviewExamId(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'default review exam selector must exist');
  const sandbox = {};
  vm.runInNewContext(
    source.slice(start, end) +
    '\nglobalThis.selectDefaultExam = (exams, referenceDate) => getDefaultStudentReviewExamId(exams, referenceDate ? new Date(referenceDate.getTime()) : undefined);',
    sandbox
  );
  return sandbox.selectDefaultExam;
}

const selectDefaultExam = loadDefaultExamSelector();

test('defaults to the calendar previous week even when no current-week exam exists', () => {
  const exams = [
    { id: '2026-11-23', start_date: '2026-11-23', end_date: '2026-11-28' },
    { id: '2026-11-16', start_date: '2026-11-16', end_date: '2026-11-21' },
    { id: '2026-11-09', start_date: '2026-11-09', end_date: '2026-11-14' }
  ];
  assert.equal(selectDefaultExam(exams, new Date(2026, 11, 4)), '2026-11-23');
});

test('selects last week when the current week exam period is also present', () => {
  const exams = [
    { id: '2026-11-30', start_date: '2026-11-30', end_date: '2026-12-05' },
    { id: '2026-11-23', start_date: '2026-11-23', end_date: '2026-11-28' },
    { id: '2026-11-16', start_date: '2026-11-16', end_date: '2026-11-21' }
  ];
  assert.equal(selectDefaultExam(exams, new Date(2026, 11, 4)), '2026-11-23');
});


test('keeps the previous week before Saturday 18:00 Taiwan time', () => {
  const exams = [
    { id: '2026-11-30', start_date: '2026-11-30', end_date: '2026-12-05' },
    { id: '2026-11-23', start_date: '2026-11-23', end_date: '2026-11-28' }
  ];
  assert.equal(selectDefaultExam(exams, new Date('2026-12-05T17:59:00+08:00')), '2026-11-23');
});

test('switches to the current exam week exactly at Saturday 18:00 Taiwan time', () => {
  const exams = [
    { id: '2026-11-30', start_date: '2026-11-30', end_date: '2026-12-05' },
    { id: '2026-11-23', start_date: '2026-11-23', end_date: '2026-11-28' }
  ];
  assert.equal(selectDefaultExam(exams, new Date('2026-12-05T18:00:00+08:00')), '2026-11-30');
  assert.equal(selectDefaultExam(exams, new Date('2026-12-05T18:30:00+08:00')), '2026-11-30');
});

test('keeps the released exam week selected on Sunday, then returns to the previous week on Monday', () => {
  const exams = [
    { id: '2026-11-30', start_date: '2026-11-30', end_date: '2026-12-05' },
    { id: '2026-12-07', start_date: '2026-12-07', end_date: '2026-12-12' },
    { id: '2026-11-30', start_date: '2026-11-30', end_date: '2026-12-05' },
    { id: '2026-11-23', start_date: '2026-11-23', end_date: '2026-11-28' }
  ];
  assert.equal(selectDefaultExam(exams, new Date('2026-12-06T12:00:00+08:00')), '2026-11-30');
  assert.equal(selectDefaultExam(exams, new Date('2026-12-07T09:00:00+08:00')), '2026-11-30');
});

test('uses Taiwan wall-clock time even when the runtime timezone is different', () => {
  const exams = [
    { id: '2026-11-30', start_date: '2026-11-30', end_date: '2026-12-05' },
    { id: '2026-11-23', start_date: '2026-11-23', end_date: '2026-11-28' }
  ];
  // 2026-12-05 10:00 UTC is exactly 18:00 in Taipei.
  assert.equal(selectDefaultExam(exams, new Date('2026-12-05T10:00:00.000Z')), '2026-11-30');
});

test('falls back to the nearest earlier exam period when the exact previous week is absent', () => {
  const exams = [
    { id: '2026-11-16', start_date: '2026-11-16', end_date: '2026-11-21' },
    { id: '2026-11-09', start_date: '2026-11-09', end_date: '2026-11-14' }
  ];
  assert.equal(selectDefaultExam(exams, new Date(2026, 11, 4)), '2026-11-16');
});

test('uses the only available exam when it is the nearest previous period', () => {
  assert.equal(
    selectDefaultExam([{ id: 'only', start_date: '2026-11-23' }], new Date(2026, 11, 4)),
    'only'
  );
});

test('returns an empty value when no exam period exists', () => {
  assert.equal(selectDefaultExam([]), '');
  assert.equal(selectDefaultExam(null), '');
});

test('review page uses the previous-week selector only as its default', () => {
  assert.match(
    source,
    /const currentExamId = selectedExamId \|\| getDefaultStudentReviewExamId\(examList\);/
  );
  assert.match(source, /function renderStudentReviewRecords\(selectedExamId\)/);
});

function loadSortedStudentSelector() {
  const start = source.indexOf('const STUDENT_REVIEW_CLASS_COLLATOR = new Intl.Collator("zh-Hant");');
  const end = source.indexOf('\n}\n', source.indexOf('function getSortedStudentReviewStudents(', start)) + 3;
  assert.ok(start >= 0 && end > start, 'review student sort cache helper must exist');
  const sandbox = {};
  vm.runInNewContext(
    source.slice(start, end) +
    '\nglobalThis.selectSortedStudents = getSortedStudentReviewStudents;',
    sandbox
  );
  return sandbox.selectSortedStudents;
}

const selectSortedStudents = loadSortedStudentSelector();

test('sorts review students by class and keeps unknown classes alphabetically after known classes', () => {
  const students = [
    { id: 'x', class_name: '其他乙' },
    { id: 'g2', class_name: '國二班' },
    { id: 'g1', class_name: '國一班' },
    { id: 'y', class_name: '其他甲' }
  ];
  assert.deepEqual(
    Array.from(selectSortedStudents(students), student => student.id),
    ['g1', 'g2', 'x', 'y']
  );
});

test('reuses the sorted review roster while its source array identity is unchanged', () => {
  const students = [{ id: 'b', class_name: '國二班' }, { id: 'a', class_name: '國一班' }];
  const first = selectSortedStudents(students);
  const second = selectSortedStudents(students);
  assert.equal(first, second);
  assert.deepEqual(Array.from(second, student => student.id), ['a', 'b']);
});

test('rebuilds the sorted review roster when the source array is replaced', () => {
  const firstSource = [{ id: 'a', class_name: '國一班' }];
  const secondSource = [{ id: 'b', class_name: '國三班' }];
  const first = selectSortedStudents(firstSource);
  const second = selectSortedStudents(secondSource);
  assert.notEqual(first, second);
  assert.equal(second[0].id, 'b');
});

test('reuses one module-level Traditional Chinese collator for unknown review classes', () => {
  assert.equal(source.split('new Intl.Collator("zh-Hant")').length - 1, 1);
  const helperStart = source.indexOf('function getSortedStudentReviewStudents(');
  const helperEnd = source.indexOf('\n}', helperStart);
  const helper = source.slice(helperStart, helperEnd);
  assert.ok(helper.includes('STUDENT_REVIEW_CLASS_COLLATOR.compare(classA, classB)'));
  assert.ok(!helper.includes('localeCompare('));
});

function loadWeeklyScoreSelector() {
  const start = source.indexOf('function hasStudentWeeklyScore(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'weekly score eligibility helper must exist');
  const sandbox = {};
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.hasWeeklyScore = hasStudentWeeklyScore;', sandbox);
  return sandbox.hasWeeklyScore;
}

const hasWeeklyScore = loadWeeklyScoreSelector();

test('includes only actual score records and keeps a score of zero eligible', () => {
  const scores = [
    { student_id: 'student-a', exam_id: 'week-1', subject: '國文', score: 85 },
    { student_id: 'student-a', exam_id: 'week-2', subject: '國文', score: 90 },
    { student_id: 'student-b', exam_id: 'week-1', subject: '國文', score: 0 },
    { student_id: 'student-c', exam_id: 'week-1', subject: '國文', score: null, correct_count: 8, grade_level: 'B+' },
    { student_id: 'student-d', exam_id: 'week-1', subject: '國文', score: null, correct_count: null, grade_level: '請假' },
    { student_id: 'student-e', exam_id: 'week-1', subject: '國文', score: null, correct_count: null, grade_level: '缺席' },
    { student_id: 'student-f', exam_id: 'week-1', subject: '國文', score: null, correct_count: null, grade_level: '缺考' }
  ];
  assert.equal(hasWeeklyScore('student-a', 'week-1', scores, ['國文']), true);
  assert.equal(hasWeeklyScore('student-b', 'week-1', scores, ['國文']), true);
  assert.equal(hasWeeklyScore('student-c', 'week-1', scores, ['國文']), true);
  assert.equal(hasWeeklyScore('student-d', 'week-1', scores, ['國文']), false);
  assert.equal(hasWeeklyScore('student-e', 'week-1', scores, ['國文']), false);
  assert.equal(hasWeeklyScore('student-f', 'week-1', scores, ['國文']), false);
  assert.equal(hasWeeklyScore('student-a', 'week-3', scores, ['國文']), false);
  assert.equal(hasWeeklyScore('student-x', 'week-1', scores, ['國文']), false);
  assert.equal(hasWeeklyScore('student-a', 'week-1', scores, ['數學']), false, '未選修科目的成績不得視為有效');
  assert.equal(hasWeeklyScore('student-a', 'week-1', scores, []), false, '沒有選修科目不得視為有成績');
});

test('review page includes students without scores and counts leave students in completion denominator', () => {
  const reviewPageStart = source.indexOf('async function loadRecords(forceReload)');
  const reviewPageEnd = source.indexOf('examSelect.addEventListener("change"', reviewPageStart);
  const reviewPage = source.slice(reviewPageStart, reviewPageEnd);
  assert.ok(reviewPageStart >= 0 && reviewPageEnd > reviewPageStart);
  assert.doesNotMatch(reviewPage, /if \(!hasWeeklyScore\) return;/);
  assert.match(reviewPage, /visibleCount\+\+;/);
  assert.match(reviewPage, /eligibleCount\+\+;/);
  assert.match(reviewPage, /if \(record\) reviewedCount\+\+;/);
  assert.match(reviewPage, /if \(allEnrolledSubjectsOnLeave\) leaveCount\+\+;/);
  assert.match(reviewPage, /"請假／未檢閱":/);
  assert.match(reviewPage, /"請假／已檢閱":/);
  assert.match(reviewPage, /getStudentReviewStatusLabel\(record, false, allEnrolledSubjectsOnLeave\)/);
  assert.doesNotMatch(reviewPage, /無成績/);
  assert.match(reviewPage, /請假/);
  assert.match(reviewPage, /本班在學學生共/);
  assert.doesNotMatch(reviewPage, /不列入檢閱完成率/);
});
