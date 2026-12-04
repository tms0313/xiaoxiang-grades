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
    '\nglobalThis.selectDefaultExam = getDefaultStudentReviewExamId;',
    sandbox
  );
  return sandbox.selectDefaultExam;
}

const selectDefaultExam = loadDefaultExamSelector();

test('defaults to the second newest exam period', () => {
  const exams = [{ id: 'latest' }, { id: 'previous' }, { id: 'older' }];
  assert.equal(selectDefaultExam(exams), 'previous');
});

test('uses the only available exam when there is no previous week', () => {
  assert.equal(selectDefaultExam([{ id: 'only' }]), 'only');
});

test('ignores undated records when selecting the previous exam week', () => {
  const exams = [
    { id: 'latest', start_date: '2026-11-23' },
    { id: 'previous', start_date: '2026-11-16' },
    { id: 'undated' }
  ];
  assert.equal(selectDefaultExam(exams), 'previous');
});

test('ignores end-date-only records because ordering uses start_date', () => {
  const exams = [
    { id: 'latest', start_date: '2026-11-23' },
    { id: 'previous', start_date: '2026-11-16' },
    { id: 'end-only', end_date: '2026-11-30' }
  ];
  assert.equal(selectDefaultExam(exams), 'previous');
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
  const start = source.indexOf('const studentReviewSortedStudentsCache = new WeakMap();');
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
  assert.equal((source.match(/new Intl\\.Collator\\("zh-Hant"\\)/g) || []).length, 1);
  const helperStart = source.indexOf('function getSortedStudentReviewStudents(');
  const helperEnd = source.indexOf('\\n}', helperStart);
  const helper = source.slice(helperStart, helperEnd);
  assert.match(helper, /STUDENT_REVIEW_CLASS_COLLATOR\\.compare\\(classA, classB\\)/);
  assert.doesNotMatch(helper, /localeCompare\\(/);
});
