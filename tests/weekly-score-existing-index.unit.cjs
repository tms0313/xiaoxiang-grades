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
const getMissingStudents = sandbox.getWeeklyScoreEntryStudentsMissingScores;

test('bulk add and backfill list excludes students who already have a score in the exact scope', () => {
  const students = [
    { id: 's1', full_name: '已有成績' },
    { id: 's2', full_name: '尚未登錄' },
    { id: 's3', full_name: '已有成績二' }
  ];
  const existing = new Map([
    ['s1', { score: 85 }],
    ['s3', { score: 92 }]
  ]);
  const missing = getMissingStudents(students, existing);
  assert.deepEqual(Array.from(missing, student => student.id), ['s2']);
  assert.equal(missing[0].full_name, '尚未登錄');
  assert.deepEqual(students.map(student => student.id), ['s1', 's2', 's3'],
    'filtering must not mutate the original class roster');
});

test('bulk add and backfill returns an empty list when every student already has a score', () => {
  const students = [{ id: 's1' }, { id: 's2' }];
  const existing = new Map([['s1', {}], ['s2', {}]]);
  assert.equal(getMissingStudents(students, existing).length, 0);
});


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


test('flushes a pending draft with the previous rendered condition before a filter redraw', () => {
  const oldCondition = {
    examId: 'exam-old',
    className: '國一班',
    subject: '英文',
    scope: 'Unit 1'
  };
  const root = {
    querySelectorAll() {
      return [{
        dataset: { bulkStudent: 'student-1' },
        querySelector(selector) {
          if (selector === '[data-bulk-score]') return { value: '87' };
          if (selector === '[data-bulk-grade]') return null;
          if (selector === '[data-bulk-status]') return { value: 'normal' };
          return null;
        }
      }];
    }
  };
  const writes = [];
  let clearedTimer = null;
  const sandbox = {
    BULK_SCORE_DRAFT_KEY: 'bulk-draft',
    bulkScoreDraftSaveTimer: 123,
    bulkEntryRenderedCondition: oldCondition,
    $: () => root,
    clearTimeout(timer) { clearedTimer = timer; },
    localStorage: {
      setItem(key, value) { writes.push({ key, value: JSON.parse(value) }); }
    },
    Date
  };
  const start = source.indexOf('function persistBulkScoreDraftSnapshot(');
  const end = source.indexOf('function saveBulkScoreDraft(', start);
  assert.ok(start >= 0 && end > start, 'draft snapshot and flush helpers must exist');
  vm.runInNewContext(
    source.slice(start, end) +
    '\nglobalThis.flushDraft = flushBulkScoreDraftSaveBeforeRender;' +
    '\nglobalThis.getTimer = () => bulkScoreDraftSaveTimer;',
    sandbox
  );

  sandbox.flushDraft();

  assert.equal(clearedTimer, 123);
  assert.equal(sandbox.getTimer(), null);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].key, 'bulk-draft');
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0].value.condition)), oldCondition);
  assert.equal(writes[0].value.rows['student-1'].score, '87');
  assert.equal(writes[0].value.rows['student-1'].status, 'normal');
});
