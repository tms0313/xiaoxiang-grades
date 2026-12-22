const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadOverviewFunctions(names) {
  const snippets = names.map(name => {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf('\n}', start) + 2;
    assert.ok(start >= 0 && end > start, name + ' helper must exist');
    return source.slice(start, end);
  }).join('\n');
  const sandbox = {};
  vm.runInNewContext(
    snippets + '\nglobalThis.api = {' + names.join(',') + '};',
    sandbox
  );
  return sandbox.api;
}

const { dedupeOverviewMissingReminderItems } = loadOverviewFunctions([
  'getOverviewMissingSelectionKey',
  'dedupeOverviewMissingReminderItems'
]);

function item(examId, studentId, subject, scope, marker) {
  return { examId, studentId, subject, scope, marker };
}

test('batch reminder deduplication keeps only one item for an identical composite key', () => {
  const first = item('e1', 's1', '數學', '第一章', 'first');
  const duplicate = item('e1', 's1', '數學', '第一章', 'latest');
  const otherScope = item('e1', 's1', '數學', '第二章', 'other');

  const result = dedupeOverviewMissingReminderItems([first, duplicate, otherScope]);

  assert.equal(result.length, 2);
  assert.equal(result[0].marker, 'latest');
  assert.equal(result[1].marker, 'other');
});

test('empty and null scopes normalize to the same deduplication key', () => {
  const result = dedupeOverviewMissingReminderItems([
    item('e1', 's1', '數學', null, 'empty'),
    item('e1', 's1', '數學', '', 'normalized')
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].marker, 'normalized');
});

test('composite keys do not collide when identifiers or scopes contain separators', () => {
  const result = dedupeOverviewMissingReminderItems([
    item('e|1', 's', '數學', '第一章', 'exam-has-separator'),
    item('e', '1|s', '數學', '第一章', 'student-has-separator'),
    item('e', 's', '數|學', '第一章', 'subject-has-separator'),
    item('e', 's', '數學', '第一|章', 'scope-has-separator')
  ]);

  assert.equal(result.length, 4);
});

test('empty input returns an empty list', () => {
  assert.deepEqual(Array.from(dedupeOverviewMissingReminderItems([])), []);
  assert.deepEqual(Array.from(dedupeOverviewMissingReminderItems(null)), []);
});

test('batch exclusion uses the tested deduplication helper before confirmation and writes', () => {
  const start = source.indexOf('async function excludeMissingRemindersBatch(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'batch exclusion handler must exist');
  const handler = source.slice(start, end);
  assert.match(handler, /const uniqueItems = dedupeOverviewMissingReminderItems\(items\)/);
  assert.ok(handler.indexOf('dedupeOverviewMissingReminderItems(items)') < handler.indexOf('if (!confirm('));
  assert.match(handler, /for \(const item of uniqueItems\)/);
});


function loadInsertExclusionHelper(db) {
  const start = source.indexOf('async function insertOrGetOverviewMissingExclusion(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'shared exclusion insert helper must exist');
  const sandbox = { db };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.api = insertOrGetOverviewMissingExclusion;', sandbox);
  return sandbox.api;
}

function exclusionQueryMock(insertResult, existingResult) {
  const calls = [];
  const query = {
    insert(value) { calls.push(['insert', value]); return this; },
    select(value) { calls.push(['select', value]); return this; },
    single: async () => insertResult,
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    maybeSingle: async () => existingResult
  };
  return { db: { from(table) { calls.push(['from', table]); return query; } }, calls };
}

test('shared exclusion helper returns a newly inserted row', async () => {
  const row = { id: 1, exam_id: 'e1', student_id: 's1', subject: '數學', scope: '' };
  const mock = exclusionQueryMock({ data: row, error: null });
  const result = await loadInsertExclusionHelper(mock.db)({ examId: 'e1', studentId: 's1', subject: '數學' });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), row);
  assert.equal(mock.calls.filter(call => call[0] === 'from').length, 1);
});

test('shared exclusion helper reads the existing row after a unique-key conflict', async () => {
  const row = { id: 2, exam_id: 'e1', student_id: 's1', subject: '數學', scope: '' };
  const mock = exclusionQueryMock({ data: null, error: { code: '23505' } }, { data: row, error: null });
  const result = await loadInsertExclusionHelper(mock.db)({ examId: 'e1', studentId: 's1', subject: '數學', scope: null });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), row);
  assert.ok(mock.calls.some(call => call[0] === 'eq' && call[1] === 'scope' && call[2] === ''));
});

test('shared exclusion helper propagates non-duplicate insert errors', async () => {
  const failure = { code: '42501', message: 'permission denied' };
  const mock = exclusionQueryMock({ data: null, error: failure });
  await assert.rejects(loadInsertExclusionHelper(mock.db)({ examId: 'e1', studentId: 's1', subject: '數學' }), error => error.code === '42501');
});

test('shared exclusion helper propagates lookup errors after a unique-key conflict', async () => {
  const failure = { code: 'XX000', message: 'lookup failed' };
  const mock = exclusionQueryMock({ data: null, error: { code: '23505' } }, { data: null, error: failure });
  await assert.rejects(loadInsertExclusionHelper(mock.db)({ examId: 'e1', studentId: 's1', subject: '數學' }), error => error.code === 'XX000');
});

test('single and batch handlers both use the shared helper and retain their own empty-row messages', () => {
  const batchStart = source.indexOf('async function excludeMissingRemindersBatch(');
  const batchEnd = source.indexOf('\n}', batchStart) + 2;
  const singleStart = source.indexOf('async function excludeMissingReminder(');
  const singleEnd = source.indexOf('\n}', singleStart) + 2;
  const batch = source.slice(batchStart, batchEnd);
  const single = source.slice(singleStart, singleEnd);
  assert.match(batch, /insertOrGetOverviewMissingExclusion\(item\)/);
  assert.match(single, /insertOrGetOverviewMissingExclusion\(item\)/);
  assert.match(batch, /無法確認排除紀錄/);
  assert.match(single, /無法確認未登錄提醒的排除紀錄/);
});
