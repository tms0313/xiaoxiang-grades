const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadFunction(name, globals = {}) {
  const start = source.indexOf('function ' + name + '(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name + ' helper must exist');
  const sandbox = { ...globals };
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = ' + name + ';',
    sandbox
  );
  return sandbox.loaded;
}

const getMatchedStudentIds = loadFunction('getOverviewMatchedStudentIds');
const overviewGlobals = {
  studentsCache: [],
  studentsByIdCache: new Map(),
  scoresCache: [],
  missingExclusionsCache: [],
  studentSubjectsCache: []
};
const buildIndexes = loadFunction('buildOverviewIndexes', overviewGlobals);

test('overview class index groups all students by their exact class name', () => {
  const students = [
    { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班', is_active: true },
    { id: 's2', full_name: '林小華', student_code: '002', class_name: '國二班', is_active: false },
    { id: 's3', full_name: '陳小美', student_code: '003', class_name: '國一班', is_active: true },
    { id: 's4', full_name: '無班級', student_code: '004', class_name: '', is_active: true }
  ];
  overviewGlobals.studentsCache = students;
  overviewGlobals.studentsByIdCache = new Map(students.map(student => [String(student.id), student]));
  overviewGlobals.scoresCache = [];
  overviewGlobals.missingExclusionsCache = [];
  overviewGlobals.studentSubjectsCache = [];
  const indexes = buildIndexes();

  assert.deepEqual(Array.from(indexes.studentsByClass.get('國一班'), student => student.id), ['s1', 's3']);
  assert.deepEqual(Array.from(indexes.studentsByClass.get('國二班'), student => student.id), ['s2']);
  assert.equal(indexes.studentsByClass.has(''), false);
});

test('class-filtered search scans only the selected class index and matches names', () => {
  const students = [
    { id: 's1', class_name: '國一班' },
    { id: 's2', class_name: '國二班' },
    { id: 's3', class_name: '國一班' }
  ];
  const searchIndex = new Map([
    ['s1', '王小明\u001f001'],
    ['s2', '王小華\u001f002'],
    ['s3', '林小美\u001f003']
  ]);
  const studentsByClass = new Map([
    ['國一班', [students[0], students[2]]],
    ['國二班', [students[1]]]
  ]);

  assert.deepEqual(
    Array.from(getMatchedStudentIds('王', '國一班', students, searchIndex, studentsByClass)),
    ['s1']
  );
});

test('class-filtered search still includes inactive students in the selected class', () => {
  const inactiveStudent = { id: 's2', class_name: '國二班', is_active: false };
  const ids = getMatchedStudentIds(
    '', '國二班',
    [{ id: 's1', class_name: '國一班' }, inactiveStudent],
    new Map([['s2', '林小華\u001f002']]),
    new Map([['國二班', [inactiveStudent]]])
  );
  assert.deepEqual(Array.from(ids), ['s2']);
});

test('search without a class filter continues to scan all students', () => {
  const students = [
    { id: 's1', class_name: '國一班' },
    { id: 's2', class_name: '國二班' }
  ];
  const ids = getMatchedStudentIds(
    '王', '', students,
    new Map([['s1', '王小明\u001f001'], ['s2', '林小華\u001f002']]),
    new Map([['國一班', [students[0]]], ['國二班', [students[1]]]])
  );
  assert.deepEqual(Array.from(ids), ['s1']);
});

test('overview renderer passes the class index to matched-student lookup', () => {
  const start = source.indexOf('function renderOverview(');
  const end = source.indexOf('\n}', start) + 2;
  const renderer = source.slice(start, end);
  assert.match(renderer, /studentsByClass,/);
  assert.match(renderer, /search, className, studentsCache, studentSearchIndex, studentsByClass/);
});
