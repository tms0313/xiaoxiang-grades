const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const start = source.indexOf('function buildOverviewMissingRows(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'missing reminder builder must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.buildOverviewMissingRows = buildOverviewMissingRows;',
  sandbox
);
const buildRows = sandbox.buildOverviewMissingRows;

function keyOf(...parts) {
  return parts.map(value => String(value == null ? '' : value).trim()).join('\u001f');
}

function fixture() {
  const exam = { id: 'exam-1', start_date: '2026-12-07', end_date: '2026-12-12' };
  const studentA = { id: 's1', full_name: '王小明', class_name: '國一班', is_active: true };
  const studentB = { id: 's2', full_name: '林小華', class_name: '國一班', is_active: true };
  const studentC = { id: 's3', full_name: '陳小美', class_name: '國二班', is_active: true };
  const registeredGroupsByExam = new Map([
    ['exam-1', new Map([
      ['g1', { className: '國一班', subject: '數學', scopes: new Set(['第1章', '第2章']) }],
      ['g2', { className: '國一班', subject: '英文', scopes: new Set(['Unit 1']) }],
      ['g3', { className: '國二班', subject: '數學', scopes: new Set(['第1章']) }]
    ])]
  ]);
  const enrolledStudentsByClassSubject = new Map([
    [keyOf('國一班', '數學'), { students: [studentA, studentB] }],
    [keyOf('國一班', '英文'), { students: [studentA] }],
    [keyOf('國二班', '數學'), { students: [studentC] }]
  ]);
  return {
    exam,
    studentA,
    studentB,
    studentC,
    indexes: {
      keyOf,
      registeredGroupsByExam,
      enrolledStudentsByClassSubject,
      scoreKeys: new Set([
        keyOf('exam-1', 's1', '數學', '第1章'),
        keyOf('exam-1', 's2', '數學', '第2章')
      ]),
      exclusionKeys: new Set([
        keyOf('exam-1', 's1', '英文', 'Unit 1')
      ])
    }
  };
}

test('only enrolled students matching the search set receive missing reminders', () => {
  const f = fixture();
  const result = buildRows([f.exam], '', '', new Set(['s1', 's2']), f.indexes);

  assert.deepEqual(
    Array.from(result.rows, row => [row.student.id, row.subject, row.scope]),
    [
      ['s1', '數學', '第2章'],
      ['s2', '數學', '第1章']
    ]
  );
  assert.equal(result.matchedEnrolledGroupCount, 2);
});

test('class and subject filters restrict missing reminders without changing eligibility', () => {
  const f = fixture();
  const result = buildRows([f.exam], '國一班', '數學', new Set(['s1', 's2', 's3']), f.indexes);

  assert.deepEqual(
    Array.from(result.rows, row => [row.student.id, row.scope]),
    [['s1', '第2章'], ['s2', '第1章']]
  );
});

test('existing scores and excluded reminders are not reported as missing', () => {
  const f = fixture();
  const result = buildRows([f.exam], '', '', new Set(['s1', 's2', 's3']), f.indexes);
  const keys = new Set(result.rows.map(row =>
    keyOf(row.exam.id, row.student.id, row.subject, row.scope)
  ));

  assert.equal(keys.has(keyOf('exam-1', 's1', '數學', '第1章')), false);
  assert.equal(keys.has(keyOf('exam-1', 's2', '數學', '第2章')), false);
  assert.equal(keys.has(keyOf('exam-1', 's1', '英文', 'Unit 1')), false);
});

test('exam scope is isolated and an exam without registered groups produces no reminders', () => {
  const f = fixture();
  const otherExam = { id: 'exam-2', start_date: '2026-12-14', end_date: '2026-12-19' };
  const result = buildRows([otherExam], '', '', new Set(['s1', 's2', 's3']), f.indexes);

  assert.equal(result.rows.length, 0);
  assert.equal(result.registeredGroupsCheckedCount, 0);
  assert.equal(result.matchedEnrolledGroupCount, 0);
});

test('missing reminders retain the original student and exam object references', () => {
  const f = fixture();
  const result = buildRows([f.exam], '國一班', '數學', new Set(['s1', 's2']), f.indexes);

  assert.equal(result.rows[0].student, f.studentA);
  assert.equal(result.rows[0].exam, f.exam);
  assert.equal(result.rows[0].missing, true);
});
