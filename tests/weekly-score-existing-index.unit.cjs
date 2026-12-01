const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');
const start = source.indexOf('function buildWeeklyScoreEntryExistingScoreIndex(');
const end = source.indexOf('function renderBulkScoreEntryRows()', start);
assert.ok(start >= 0 && end > start, 'weekly score composite-index helper must exist');

function getScoreCompositeKey(studentId, examId, subject, scope) {
  return JSON.stringify([
    String(studentId),
    String(examId),
    String(subject || ''),
    String(scope || '').trim()
  ]);
}

const sandbox = { getScoreCompositeKey };
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.buildWeeklyScoreEntryExistingScoreIndex = buildWeeklyScoreEntryExistingScoreIndex;',
  sandbox
);
const buildIndex = sandbox.buildWeeklyScoreEntryExistingScoreIndex;

test('finds existing scores only for students in the current roster and exact conditions', () => {
  const alice = { id: 'score-a', student_id: 's1', exam_id: 'exam-1', subject: '英文', scope: 'Unit 1' };
  const bob = { id: 'score-b', student_id: 's2', exam_id: 'exam-1', subject: '英文', scope: 'Unit 1' };
  const unrelated = { id: 'score-c', student_id: 's3', exam_id: 'exam-1', subject: '英文', scope: 'Unit 1' };
  const scoreIndex = new Map([
    [getScoreCompositeKey('s1', 'exam-1', '英文', 'Unit 1'), alice],
    [getScoreCompositeKey('s2', 'exam-1', '英文', 'Unit 1'), bob],
    [getScoreCompositeKey('s1', 'exam-2', '英文', 'Unit 1'), { ...alice, exam_id: 'exam-2' }],
    [getScoreCompositeKey('s1', 'exam-1', '數學', 'Unit 1'), { ...alice, subject: '數學' }],
    [getScoreCompositeKey('s1', 'exam-1', '英文', 'Unit 2'), { ...alice, scope: 'Unit 2' }],
    [getScoreCompositeKey('s3', 'exam-1', '英文', 'Unit 1'), unrelated]
  ]);
  const result = buildIndex(
    [{ id: 's1' }, { id: 's2' }, { id: 's4' }],
    'exam-1',
    '英文',
    'Unit 1',
    scoreIndex
  );
  assert.equal(result.size, 2);
  assert.equal(result.get('s1'), alice);
  assert.equal(result.get('s2'), bob);
  assert.equal(result.has('s4'), false);
  assert.equal(result.has('s3'), false);
});

test('performs one composite-index lookup per roster student without iterating all scores', () => {
  let lookups = 0;
  const scoreIndex = {
    get(key) {
      lookups += 1;
      return key === getScoreCompositeKey('s1', 'exam-1', '英文', ' Unit 1 ')
        ? { id: 'score-a', student_id: 's1' }
        : undefined;
    }
  };
  const result = buildIndex(
    [{ id: 's1' }, { id: 's2' }, { id: 's3' }],
    'exam-1',
    '英文',
    ' Unit 1 ',
    scoreIndex
  );
  assert.equal(lookups, 3);
  assert.deepEqual(Array.from(result.keys()), ['s1']);
});

test('handles an empty or missing roster without scanning the score index', () => {
  let lookups = 0;
  const scoreIndex = { get() { lookups += 1; return null; } };
  assert.equal(buildIndex([], 'exam-1', '英文', 'Unit 1', scoreIndex).size, 0);
  assert.equal(buildIndex(null, 'exam-1', '英文', 'Unit 1', scoreIndex).size, 0);
  assert.equal(lookups, 0);
});
