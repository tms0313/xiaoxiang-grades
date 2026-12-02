const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');
const start = source.indexOf('const SCORE_ENTRY_STUDENT_OPTIONS_CACHE = new WeakMap();');
const end = source.indexOf('function updateScoreStudentOptions(', start);
assert.ok(start >= 0 && end > start, 'score-entry student option cache helper must exist');

const sandbox = {
  escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
};
vm.runInNewContext(
  source.slice(start, end) + '\n globalThis.getScoreEntryStudentOptionsHtml = getScoreEntryStudentOptionsHtml;',
  sandbox
);
const getOptionsHtml = sandbox.getScoreEntryStudentOptionsHtml;

test('reuses option markup for the same student-list array reference', () => {
  const students = [
    { id: '1', student_code: 'G101', full_name: '王小明' },
    { id: '2', student_code: 'G102', full_name: '陳小華' }
  ];
  const first = getOptionsHtml(students);
  const second = getOptionsHtml(students);
  assert.equal(second, first);
  assert.equal((first.match(/<option/g) || []).length, 3);
  assert.match(first, /G101｜王小明/);
});

test('uses fresh option markup when rebuilt student indexes provide a new array', () => {
  const previousStudents = [{ id: '1', student_code: 'G101', full_name: '王小明' }];
  const nextStudents = [{ id: '1', student_code: 'G101', full_name: '王小明' }, { id: '2', student_code: 'G102', full_name: '陳小華' }];
  const previousHtml = getOptionsHtml(previousStudents);
  const nextHtml = getOptionsHtml(nextStudents);
  assert.notEqual(nextHtml, previousHtml);
  assert.match(nextHtml, /G102｜陳小華/);
  assert.doesNotMatch(previousHtml, /G102｜陳小華/);
});

test('escapes student identifiers and labels before caching markup', () => {
  const students = [{ id: "'<1>", student_code: '<G1>', full_name: 'A&B' }];
  const html = getOptionsHtml(students);
  assert.match(html, /&#39;&lt;1&gt;/);
  assert.match(html, /&lt;G1&gt;｜A&amp;B/);
});

test('returns a safe placeholder for non-array input', () => {
  assert.equal(getOptionsHtml(null), "<option value=''>請選擇學生</option>");
});
