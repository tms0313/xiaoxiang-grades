const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const start = source.indexOf('function buildOverviewRow(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'top-level overview row renderer must exist');

const sandbox = {
  isGrade3Class: className => className === '國三班',
  isGrade3Math: (className, subject) => className === '國三班' && subject === '數學',
  scoreClass: score => 'score-' + score,
  gradeTag: level => '<b>' + level + '</b>',
  escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'),
  formatWeeklyExamDateRange: () => '2026/12/07~12/12'
};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.buildOverviewRow = buildOverviewRow;',
  sandbox
);
const renderRow = sandbox.buildOverviewRow;

test('score row renderer escapes student and score fields and includes exam range when requested', () => {
  const html = renderRow(
    { id: 'score-1', subject: '數學', scope: '<第1章>', score: 88, grade_level: '優' },
    { class_name: '國一班', student_code: 'A&1', full_name: '<王小明>' },
    { id: 'exam-1' },
    true
  );
  assert.match(html, /2026\/12\/07~12\/12/);
  assert.match(html, /A&amp;1/);
  assert.match(html, /&lt;王小明&gt;/);
  assert.match(html, /&lt;第1章&gt;/);
  assert.match(html, /score-88/);
  assert.match(html, /data-edit-score='score-1'/);
  assert.match(html, /data-delete-score='score-1'/);
});

test('score row renderer omits repeated exam range when the row is not the first exam row', () => {
  const html = renderRow(
    { id: 'score-2', subject: '英文', scope: 'Unit 1', score: 76, grade_level: '良' },
    { class_name: '國一班', student_code: 'A2', full_name: '林小華' },
    { id: 'exam-1' },
    false
  );
  assert.doesNotMatch(html, /2026\/12\/07~12\/12/);
  assert.match(html, /林小華/);
});

test('leave and grade-three math rows retain their distinct result formats', () => {
  const leaveHtml = renderRow(
    { id: 'score-3', subject: '數學', grade_level: '請假' },
    { class_name: '國三班', student_code: 'A3', full_name: '陳小美' },
    { id: 'exam-1' },
    false
  );
  assert.match(leaveHtml, /overview-status-leave/);
  assert.match(leaveHtml, /請假/);

  const mathHtml = renderRow(
    { id: 'score-4', subject: '數學', score: 92, grade_level: '優' },
    { class_name: '國三班', student_code: 'A4', full_name: '張小華' },
    { id: 'exam-1' },
    false
  );
  assert.match(mathHtml, /92 分/);
  assert.match(mathHtml, /<b>優<\/b>/);
});
