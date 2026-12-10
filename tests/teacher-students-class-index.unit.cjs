const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'app-teacher-dashboard.js'),
  'utf8'
);

test('teacher student class index groups complete rosters and preserves source order', () => {
  const start = source.indexOf('var teacherStudentsByClass = new Map();');
  const end = source.indexOf('function getTeacherTermExamScoreKey(', start);
  assert.ok(start >= 0 && end > start, 'class index helper must exist');

  const sandbox = { Map };
  vm.runInNewContext(
    source.slice(start, end) +
    '\nglobalThis.buildIndex = buildTeacherStudentsByClass;',
    sandbox
  );

  const students = [
    { id: 1, class_name: '國一班' },
    { id: 2, class_name: '國二班' },
    { id: 3, class_name: '國一班' },
    { id: 4, class_name: '' },
    { id: 5, class_name: null }
  ];
  const index = sandbox.buildIndex(students);

  assert.deepEqual(Array.from(index.keys()), ['國一班', '國二班']);
  assert.deepEqual(
    Array.from(index.get('國一班'), student => student.id),
    [1, 3]
  );
  assert.deepEqual(
    Array.from(index.get('國二班'), student => student.id),
    [2]
  );
  assert.equal(index.get('不存在的班級'), undefined);
});

test('teacher dashboard builds the class index once after loading the full roster', () => {
  assert.match(
    source,
    /teacherStudentsCache = results\[0\]\.data \|\| \[\];\s*teacherStudentsByClass = buildTeacherStudentsByClass\(teacherStudentsCache\);/
  );
});

test('teacher term score queries and rendering reuse the class index', () => {
  assert.match(
    source,
    /const studentIds = \(teacherStudentsByClass\.get\(assignment\.class_name\) \|\| \[\]\)\s*\.map\(student => String\(student\.id\)\);/
  );
  assert.match(
    source,
    /const students = teacherStudentsByClass\.get\(currentRosterClass\) \|\| \[\];/
  );

  const renderStart = source.indexOf('function renderTeacherResults()');
  const renderBlock = source.slice(renderStart);
  assert.doesNotMatch(
    renderBlock,
    /teacherStudentsCache\.filter\(student => student\.class_name === currentRosterClass\)/
  );
});

test('teacher class index is cleared when permissions are empty or the session logs out', () => {
  assert.match(
    source,
    /if \(!teacherAssignmentsCache\.length\) \{[\s\S]*?teacherStudentsByClass = new Map\(\);/
  );
  const resetStart = source.indexOf('function resetTeacherDashboardStateAfterLogout()');
  const resetBlock = source.slice(resetStart);
  assert.match(resetBlock, /teacherStudentsByClass = new Map\(\);/);
});

test('teacher weekly score queries narrow roster scans by class and reuse the active subject index', () => {
  assert.match(
    source,
    /const studentIds = \(teacherStudentsByClass\.get\(assignment\.class_name\) \|\| \[\]\)\s*\.filter\(function \(student\)/,
    'weekly score queries should scan only the assigned class roster'
  );
  assert.match(
    source,
    /const activeSubjects = activeSubjectsByStudent\.get\(String\(student\.id\)\);[\s\S]*?teacherStudentsByClassSubject = new Map\(\);[\s\S]*?const activeSubjects = activeSubjectsByStudent\.get\(String\(student\.id\)\);/,
    'the same active subject index should serve score queries and render indexes'
  );
  assert.equal(
    (source.match(/const activeSubjectsByStudent = new Map\(\);/g) || []).length,
    1,
    'active student subjects should be indexed only once per dashboard load'
  );
  assert.doesNotMatch(
    source,
    /const teacherActiveSubjectsByStudent = new Map\(\);/,
    'a duplicate active subject index should not be rebuilt'
  );
});
