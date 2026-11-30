const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const start = source.indexOf('function getOverviewInitialExamId(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'overview default exam helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.getOverviewInitialExamId = getOverviewInitialExamId;',
  sandbox
);
const getInitialExamId = sandbox.getOverviewInitialExamId;

test('defaults to the latest exam when opening the overview without preserved filters', () => {
  const exams = [{ id: 42 }, { id: 41 }, { id: 40 }];
  assert.equal(getInitialExamId(undefined, exams), '42');
});

test('preserves an explicitly selected exam when the overview is re-rendered', () => {
  const exams = [{ id: 42 }, { id: 41 }];
  assert.equal(getInitialExamId({ examId: '41' }, exams), '41');
});

test('preserves an explicit all-period selection instead of resetting it to latest', () => {
  const exams = [{ id: 42 }, { id: 41 }];
  assert.equal(getInitialExamId({ examId: '' }, exams), '');
});

test('returns all periods when there are no exams to select', () => {
  assert.equal(getInitialExamId(undefined, []), '');
  assert.equal(getInitialExamId(undefined, null), '');
});


function loadOverviewIndexes(fixtures) {
  const start = source.indexOf('function buildOverviewIndexes()');
  const end = source.indexOf('\\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'buildOverviewIndexes helper must exist');

  const sandbox = {
    studentsCache: fixtures.students,
    studentsByIdCache: new Map(fixtures.students.map(student => [String(student.id), student])),
    scoresCache: fixtures.scores,
    missingExclusionsCache: fixtures.exclusions,
    studentSubjectsCache: fixtures.enrollments
  };
  vm.runInNewContext(
    source.slice(start, end) + '\\nglobalThis.indexes = buildOverviewIndexes();',
    sandbox
  );
  return sandbox.indexes;
}

test('overview indexes group registered scores by exam, class, and subject', () => {
  const indexes = loadOverviewIndexes({
    students: [
      { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班', is_active: true },
      { id: 's2', full_name: '林小華', student_code: '002', class_name: '國二班', is_active: true }
    ],
    scores: [
      { id: '1', student_id: 's1', exam_id: 'e1', subject: '數學', scope: ' 第一章 ', grade_level: '正常', score: 85 },
      { id: '2', student_id: 's2', exam_id: 'e1', subject: '英文', scope: 'Unit 1', grade_level: '正常', score: 90 },
      { id: '3', student_id: 's1', exam_id: 'e2', subject: '數學', scope: '第二章', grade_level: '正常', score: 75 }
    ],
    exclusions: [],
    enrollments: []
  });

  assert.equal(indexes.scoresByExam.get('e1').length, 2);
  assert.equal(indexes.scoresByClass.get('國一班').length, 2);
  assert.equal(indexes.scoresBySubject.get('數學').length, 2);
  assert.equal(indexes.studentSearchIndex.get('s1'), '王小明\\u001f001'.toLowerCase());
  assert.equal(indexes.scoreKeys.has('e1\\u001fs1\\u001f數學\\u001f第一章'), true);
});

test('registered groups ignore leave records and empty scopes while normalizing scope whitespace', () => {
  const indexes = loadOverviewIndexes({
    students: [
      { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班' },
      { id: 's2', full_name: '林小華', student_code: '002', class_name: '國一班' }
    ],
    scores: [
      { id: '1', student_id: 's1', exam_id: 'e1', subject: '數學', scope: ' 第一章 ', grade_level: '正常' },
      { id: '2', student_id: 's2', exam_id: 'e1', subject: '數學', scope: '第二章', grade_level: '正常' },
      { id: '3', student_id: 's1', exam_id: 'e1', subject: '英文', scope: '第三章', grade_level: '請假' },
      { id: '4', student_id: 's2', exam_id: 'e1', subject: '自然', scope: '   ', grade_level: '正常' }
    ],
    exclusions: [],
    enrollments: []
  });

  const groups = indexes.registeredGroupsByExam.get('e1');
  assert.equal(groups.size, 1);
  const mathGroup = groups.get('e1' + '\\u001f' + '國一班' + '\\u001f' + '數學');
  assert.deepEqual(Array.from(mathGroup.scopes), ['第一章', '第二章']);
  assert.equal(indexes.registeredGroupsByExam.has('e2'), false);
  assert.equal(indexes.scoreKeys.has('e1\\u001fs1\\u001f英文\\u001f第三章'), true);
});

test('enrollment indexes include active students once and preserve exclusion keys', () => {
  const indexes = loadOverviewIndexes({
    students: [
      { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班', is_active: true },
      { id: 's2', full_name: '林小華', student_code: '002', class_name: '國一班', is_active: false },
      { id: 's3', full_name: '陳小美', student_code: '003', class_name: '國二班', is_active: true }
    ],
    scores: [],
    exclusions: [
      { exam_id: 'e1', student_id: 's1', subject: '數學', scope: ' 第一章 ' }
    ],
    enrollments: [
      { student_id: 's1', subject: '數學', is_active: true },
      { student_id: 's1', subject: '數學', is_active: true },
      { student_id: 's2', subject: '數學', is_active: true },
      { student_id: 's3', subject: '英文', is_active: false }
    ]
  });

  const mathGroup = indexes.enrolledStudentsByClassSubject.get('國一班\\u001f數學');
  assert.equal(mathGroup.students.length, 1);
  assert.equal(String(mathGroup.students[0].id), 's1');
  assert.equal(indexes.enrolledStudentsByClassSubject.has('國二班\\u001f英文'), false);
  assert.equal(indexes.exclusionKeys.has('e1\\u001fs1\\u001f數學\\u001f第一章'), true);
});
