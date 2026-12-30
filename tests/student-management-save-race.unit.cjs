const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-students.js'), 'utf8');
const start = source.indexOf('async function saveStudent(event) {');
const end = source.indexOf('\nasync function toggleStudentStatus', start);
assert.ok(start >= 0 && end > start, 'saveStudent must exist');
const saveStudent = source.slice(start, end);

test('captures selected subjects before the first asynchronous database write', () => {
  const selection = saveStudent.indexOf('const selectedSubjects = Array.from(form.querySelectorAll');
  const firstAwait = saveStudent.indexOf('await db.from(');
  assert.ok(selection >= 0 && firstAwait >= 0);
  assert.ok(selection < firstAwait, 'form subjects must be snapshotted before awaiting database writes');
  assert.match(saveStudent, /const subjectRows = SUBJECTS\.map/);
  assert.match(saveStudent, /selectedSubjects\.includes\(subject\)/);
});

test('locks editable form controls while the save request is pending', () => {
  assert.match(saveStudent, /const formControls = Array\.from\(form\.querySelectorAll\("input, select, button"\)\)/);
  assert.match(saveStudent, /if \(control !== submitButton\) control\.disabled = true/);
  assert.match(saveStudent, /control\.disabled = previousDisabledStates\[index\]/);
});

test('does not clear a new draft while the previous save is pending', () => {
  const lock = saveStudent.indexOf('control.disabled = true');
  const firstAwait = saveStudent.indexOf('await db.from(');
  const unlock = saveStudent.indexOf('control.disabled = previousDisabledStates[index]');
  assert.ok(lock >= 0 && firstAwait > lock && unlock > firstAwait);
  assert.match(saveStudent, /if \(isCurrentAppSession\(sessionGeneration, sessionUserId\)\) \{/);
});
