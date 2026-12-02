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

const {
  upsertOverviewMissingExclusion,
  removeOverviewMissingExclusion
} = loadOverviewFunctions([
  'getOverviewMissingSelectionKey',
  'upsertOverviewMissingExclusion',
  'removeOverviewMissingExclusion'
]);

function exclusion(id, examId, studentId, subject = '數學', scope = '第一章') {
  return { id, exam_id: examId, student_id: studentId, subject, scope };
}

test('upsert replaces an existing row with the same database ID', () => {
  const original = exclusion('x1', 'e1', 's1');
  const updated = { ...original, scope: '第二章', marker: 'updated' };

  const result = upsertOverviewMissingExclusion([original], updated);

  assert.equal(result.length, 1);
  assert.equal(result[0], updated);
});

test('upsert replaces a matching composite reminder even if its ID differs', () => {
  const original = exclusion('old-id', 'e1', 's1');
  const confirmed = exclusion('db-id', 'e1', 's1');

  const result = upsertOverviewMissingExclusion([original], confirmed);

  assert.equal(result.length, 1);
  assert.equal(result[0], confirmed);
});

test('upsert normalizes null and empty scopes and preserves unrelated rows', () => {
  const first = exclusion('a', 'e1', 's1', '數學', null);
  const unrelated = exclusion('b', 'e1', 's2');
  const confirmed = exclusion('c', 'e1', 's1', '數學', '');

  const result = upsertOverviewMissingExclusion([first, unrelated], confirmed);

  assert.deepEqual(
    Array.from(result, row => row.id),
    ['b', 'c']
  );
  assert.equal(result[0], unrelated);
  assert.equal(result[1], confirmed);
});

test('upsert does not collapse distinct reminder keys with separator characters', () => {
  const first = exclusion('a', 'e|1', 's', '數學', '第一章');
  const second = exclusion('b', 'e', '1|s', '數學', '第一章');

  const result = upsertOverviewMissingExclusion([first], second);

  assert.equal(result.length, 2);
});

test('remove deletes only the requested exclusion ID and is safe when repeated', () => {
  const rows = [
    exclusion('a', 'e1', 's1'),
    exclusion('b', 'e1', 's2'),
    exclusion('c', 'e1', 's3')
  ];

  const once = removeOverviewMissingExclusion(rows, 'b');
  const twice = removeOverviewMissingExclusion(once, 'b');

  assert.deepEqual(Array.from(once, row => row.id), ['a', 'c']);
  assert.deepEqual(Array.from(twice, row => row.id), ['a', 'c']);
});

test('batch, single exclusion and restore all use the cache helpers after database confirmation', () => {
  const batchStart = source.indexOf('async function excludeMissingRemindersBatch(');
  const batchEnd = source.indexOf('\n}', batchStart) + 2;
  const batch = source.slice(batchStart, batchEnd);
  assert.ok(batch.indexOf('if (!exclusionRow)') < batch.indexOf('upsertOverviewMissingExclusion('));

  const singleStart = source.indexOf('async function excludeMissingReminder(');
  const singleEnd = source.indexOf('\n}', singleStart) + 2;
  const single = source.slice(singleStart, singleEnd);
  assert.ok(single.indexOf('if (!exclusionRow)') < single.indexOf('upsertOverviewMissingExclusion('));

  const restoreStart = source.indexOf('async function restoreMissingReminder(');
  const restoreEnd = source.indexOf('\n}', restoreStart) + 2;
  const restore = source.slice(restoreStart, restoreEnd);
  assert.ok(restore.indexOf('if (result.error)') < restore.indexOf('removeOverviewMissingExclusion('));
});

test('batch partial failures retain successful cache updates and render after all items are processed', () => {
  const start = source.indexOf('async function excludeMissingRemindersBatch(');
  const end = source.indexOf('\n}', start) + 2;
  const handler = source.slice(start, end);

  assert.match(handler, /for \(const item of uniqueItems\)\s*\{[\s\S]*?try\s*\{[\s\S]*?upsertOverviewMissingExclusion\([\s\S]*?\}\s*catch \(error\)/);
  assert.ok(handler.indexOf('renderOverview(overviewFilters, keepPanelOpen)') > handler.indexOf('for (const item of uniqueItems)'));
  assert.match(handler, /if \(failures\.length\)/);
});


test('excluded reminder rows are rendered only when the hidden panel is first opened', () => {
  const renderStart = source.indexOf('function renderOverview(');
  const renderEnd = source.indexOf('\n}\n\n// ==================================================', renderStart);
  const render = source.slice(renderStart, renderEnd);

  assert.match(render, /function renderExcludedReminderRows\(\)[\s\S]*?tbody\.dataset\.loaded === "true"[\s\S]*?buildExcludedReminderRows\(\)/);
  assert.match(render, /<tbody id='excludedReminderRows' data-loaded='false'>/);
  assert.doesNotMatch(render, /<tbody id='excludedReminderRows'>\s*["+]\s*\(buildExcludedReminderRows\(\)/);
  assert.match(render, /if \(opening\) renderExcludedReminderRows\(\)/);
  assert.match(render, /if \(keepExcludedPanelOpen\)[\s\S]*?renderExcludedReminderRows\(\)/);
});

test('restoring an excluded reminder preserves the panel open state', () => {
  const start = source.indexOf('async function restoreMissingReminder(');
  const end = source.indexOf('\n}', start) + 2;
  const handler = source.slice(start, end);

  const panelCapture = handler.indexOf('const excludedPanel = $("excludedRemindersPanel")');
  const openState = handler.indexOf('const keepPanelOpen = !!(excludedPanel && excludedPanel.style.display !== "none")');
  const rerender = handler.indexOf('renderOverview(overviewFilters, keepPanelOpen)');

  assert.ok(panelCapture >= 0, 'restore handler must capture the excluded panel');
  assert.ok(openState > panelCapture, 'restore handler must capture whether the panel is open');
  assert.ok(rerender > openState, 'restore rerender must preserve the captured panel state');
});
