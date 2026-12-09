const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-data.js'), 'utf8');
const start = source.indexOf('async function cleanupOldMissingExclusions()');
const end = source.indexOf('\n}\n\nasync function loadAdminData()', start) + 2;
assert.ok(start >= 0 && end > start, 'cleanupOldMissingExclusions must exist');
const helper = source.slice(start, end);

function setup({ exams, exclusions, deleteError = null, generation = 1, nextGeneration } = {}) {
  const deleted = [];
  const sandbox = {
    appSessionGeneration: generation,
    examsByDateDescCache: exams || [],
    missingExclusionsCache: exclusions || [],
    db: {
      from(table) {
        assert.equal(table, 'score_missing_exclusions');
        return {
          delete() {
            return {
              async in(column, values) {
                assert.equal(column, 'exam_id');
                deleted.push(...values.map(String));
                if (nextGeneration !== undefined) sandbox.appSessionGeneration = nextGeneration;
                return { error: deleteError };
              }
            };
          }
        };
      }
    }
  };
  vm.runInNewContext(helper + '\nglobalThis.cleanup = cleanupOldMissingExclusions;', sandbox);
  return { sandbox, deleted, cleanup: sandbox.cleanup };
}

const weeklyExams = [
  { id: 'week-3', start_date: '2026-12-07' },
  { id: 'week-2', start_date: '2026-11-30' },
  { id: 'week-1', start_date: '2026-11-23' }
];

test('keeps the two newest weeks and deletes third-week and older excluded reminders', async () => {
  const rows = [
    { id: 1, exam_id: 'week-3' },
    { id: 2, exam_id: 'week-2' },
    { id: 3, exam_id: 'week-1' },
    { id: 4, exam_id: 'old-orphan' }
  ];
  const state = setup({ exams: weeklyExams, exclusions: rows });

  await state.cleanup();

  assert.deepEqual(state.deleted.sort(), ['old-orphan', 'week-1']);
  assert.deepEqual(
    Array.from(state.sandbox.missingExclusionsCache, row => row.exam_id),
    ['week-3', 'week-2']
  );
});

test('does not delete reminders when there are only two exam weeks', async () => {
  const state = setup({
    exams: weeklyExams.slice(0, 2),
    exclusions: [{ id: 1, exam_id: 'week-2' }, { id: 2, exam_id: 'week-1' }]
  });

  await state.cleanup();

  assert.deepEqual(state.deleted, []);
  assert.equal(state.sandbox.missingExclusionsCache.length, 2);
});

test('does not issue a delete when all excluded reminders belong to the newest two weeks', async () => {
  const state = setup({
    exams: weeklyExams,
    exclusions: [{ id: 1, exam_id: 'week-3' }, { id: 2, exam_id: 'week-2' }]
  });

  await state.cleanup();

  assert.deepEqual(state.deleted, []);
});

test('keeps the local cache unchanged when the database delete fails', async () => {
  const rows = [{ id: 1, exam_id: 'week-1' }];
  const state = setup({
    exams: weeklyExams,
    exclusions: rows,
    deleteError: new Error('delete failed')
  });

  await assert.rejects(state.cleanup(), /delete failed/);
  assert.equal(state.sandbox.missingExclusionsCache.length, 1);
});

test('does not update a cache belonging to a newer session', async () => {
  const rows = [{ id: 1, exam_id: 'week-1' }];
  const state = setup({
    exams: weeklyExams,
    exclusions: rows,
    generation: 1,
    nextGeneration: 2
  });

  await state.cleanup();

  assert.equal(state.sandbox.missingExclusionsCache.length, 1);
});
