const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-guardians.js'), 'utf8');

function loadStudentOptionsHelper() {
  const start = source.indexOf('function getGuardianStudentOptionsHtml(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'class-filtered student option helper must exist');
  const sandbox = {
    escapeHtml(value) {
      return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;');
    }
  };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.build = getGuardianStudentOptionsHtml;', sandbox);
  return sandbox.build;
}

const students = [
  { id: 's1', class_name: '國一班', student_code: '001', full_name: '甲同學' },
  { id: 's2', class_name: '國二班', student_code: '002', full_name: '乙同學' },
  { id: 's3', class_name: '國一班', student_code: '003', full_name: '丙同學' }
];

test('student dropdown remains empty until a class is selected', () => {
  assert.equal(loadStudentOptionsHelper()(students, ''), '');
});

test('student dropdown contains only students from the selected class', () => {
  const html = loadStudentOptionsHelper()(students, '國一班');
  assert.match(html, /value='s1'/);
  assert.match(html, /value='s3'/);
  assert.doesNotMatch(html, /value='s2'/);
});

test('both create-parent and existing-binding forms use separate class and student selectors', () => {
  assert.match(source, /id='newParentClass'/);
  assert.match(source, /id='newParentStudent' required disabled/);
  assert.match(source, /id='guardianStudentClass'/);
  assert.match(source, /id='guardianStudent' required disabled/);
  assert.match(source, /connectClassStudentSelectors\("newParentClass", "newParentStudent"\)/);
  assert.match(source, /connectClassStudentSelectors\("guardianStudentClass", "guardianStudent"\)/);
});

test('rerender after guardian operations restores the previous scroll position', () => {
  assert.match(source, /const previousScrollY = typeof window !== "undefined" \? window\.scrollY : 0/);
  assert.match(source, /window\.scrollTo\(0, previousScrollY\)/);
});

test('guardian binding search input matches parent selector width and stays full-width on mobile', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(source, /id='guardianKeyword' class='guardian-keyword-input'/);
  assert.match(styles, /\.guardian-filter-toolbar #guardianKeyword\.guardian-keyword-input\s*\{[^}]*width:\s*32%/s);
  assert.match(styles, /@media\s*\(max-width:\s*600px\)\s*\{[^}]*\.guardian-filter-toolbar #guardianKeyword\.guardian-keyword-input\s*\{[^}]*width:\s*100%/s);
});
