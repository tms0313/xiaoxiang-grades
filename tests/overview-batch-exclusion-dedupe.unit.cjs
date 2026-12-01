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
