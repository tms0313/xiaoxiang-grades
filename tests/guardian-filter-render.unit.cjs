const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-guardians.js'), 'utf8');
const start = source.indexOf('function getGuardianRowVisibility(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'guardian visibility helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.api = { getGuardianRowVisibility };',
  sandbox
);
const { getGuardianRowVisibility } = sandbox.api;

const rows = [
  { className: '國一班', searchText: 'g101 小明 小明家長 parent@example.com' },
  { className: '國二班', searchText: 'g201 小華 小華家長 0912345678' },
  { className: '', searchText: '未綁定學生 未綁定家長帳號' }
];

test('all classes show linked rows and unbound parent rows', () => {
  assert.deepEqual(
    Array.from(getGuardianRowVisibility(rows, '', '')),
    [true, true, true]
  );
});

test('class filtering excludes rows outside the selected class and unbound parents', () => {
  assert.deepEqual(
    Array.from(getGuardianRowVisibility(rows, '國一班', '')),
    [true, false, false]
  );
});

test('keyword filtering is trimmed and case-insensitive', () => {
  assert.deepEqual(
    Array.from(getGuardianRowVisibility(rows, '', '  PARENT@EXAMPLE.COM  ')),
    [true, false, false]
  );
});

test('class and keyword filters are combined without changing row order', () => {
  assert.deepEqual(
    Array.from(getGuardianRowVisibility(rows, '國二班', '0912')),
    [false, true, false]
  );
  assert.deepEqual(
    Array.from(getGuardianRowVisibility(rows, '國二班', '不存在')),
    [false, false, false]
  );
});

test('guardian filtering updates existing row visibility instead of replacing table HTML', () => {
  const renderStart = source.indexOf('function renderGuardians()');
  const render = source.slice(renderStart);
  assert.match(render, /guardianRowItems\.map\(function \(item, index\)/);
  assert.match(render, /row\.hidden = !visible/);
  assert.doesNotMatch(render, /\$\("guardianRows"\)\.innerHTML\s*=/);
  assert.match(render, /guardianNoResults/);
});

test('active student options reuse sorted order until the source cache changes', () => {
  const helperStart = source.indexOf('let guardianSortedStudentsSource = null;');
  const helperFunctionStart = source.indexOf('function getSortedGuardianActiveStudents(');
  const helperEnd = source.indexOf('\n}', helperFunctionStart) + 2;
  assert.ok(helperStart >= 0 && helperEnd > helperFunctionStart, 'sorted student cache helper must exist');

  const sandbox = { classOrder: ['國一班', '國二班', '國三班'] };
  vm.runInNewContext(
    source.slice(helperStart, helperEnd) + '\nglobalThis.getSorted = getSortedGuardianActiveStudents;',
    sandbox
  );

  const firstSource = [
    { id: 's3', class_name: '國三班', student_code: 'G301' },
    { id: 's1', class_name: '國一班', student_code: 'G101' },
    { id: 's2', class_name: '國二班', student_code: 'G201' },
    { id: 's4', class_name: '其他班', student_code: 'X001' }
  ];
  const firstResult = sandbox.getSorted(firstSource);
  assert.deepEqual(Array.from(firstResult, student => student.id), ['s1', 's2', 's3', 's4']);
  assert.equal(sandbox.getSorted(firstSource), firstResult, 'same source array should reuse the sorted result');

  const updatedSource = firstSource.slice();
  const updatedResult = sandbox.getSorted(updatedSource);
  assert.notEqual(updatedResult, firstResult, 'new source array should rebuild the sorted result');
  assert.deepEqual(Array.from(updatedResult, student => student.id), ['s1', 's2', 's3', 's4']);
});

test('guardian renderer uses the cached active-student ordering helper', () => {
  const renderStart = source.indexOf('function renderGuardians()');
  const render = source.slice(renderStart);
  assert.match(render, /getSortedGuardianActiveStudents\(activeStudentsCache\)/);
  assert.doesNotMatch(render, /activeStudentsCache\.slice\(\)\.sort/);
});


test('guardian actions preserve the current page scroll position after rerender', () => {
  const renderStart = source.indexOf('function renderGuardians()');
  const renderEnd = source.indexOf('\n}', renderStart) + 2;
  const render = source.slice(renderStart, renderEnd);
  assert.match(render, /const preservedScrollX = window\.scrollX/);
  assert.match(render, /const preservedScrollY = window\.scrollY/);
  assert.match(render, /requestAnimationFrame\(function \(\)/);
  assert.match(render, /window\.scrollTo\(preservedScrollX, preservedScrollY\)/);
});


test('parent account creation and existing binding select class before student', () => {
  const renderStart = source.indexOf('function renderGuardians()');
  const renderEnd = source.indexOf('\n}', renderStart) + 2;
  const render = source.slice(renderStart, renderEnd);
  assert.match(render, /id='newParentClass'/);
  assert.match(render, /id='newParentStudent' required disabled/);
  assert.match(render, /id='guardianStudentClass'/);
  assert.match(render, /id='guardianStudent' required disabled/);
  assert.match(render, /activeStudents\.filter\(function \(student\)/);
  assert.match(render, /student\.class_name === selectedClass/);
  assert.match(render, /updateStudentOptions\("newParentClass", "newParentStudent"\)/);
  assert.match(render, /updateStudentOptions\("guardianStudentClass", "guardianStudent"\)/);
});
