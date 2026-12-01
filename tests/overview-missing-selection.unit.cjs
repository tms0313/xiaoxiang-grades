const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadOverviewSelectionHelpers() {
  const names = [
    'getOverviewMissingSelectionKey',
    'updateOverviewMissingSelection',
    'addOverviewMissingRowsToSelection',
    'clearOverviewMissingSelection'
  ];
  const declarations = names.map(name => {
    const start = source.indexOf('function ' + name + '(');
    const end = source.indexOf('\n}', start) + 2;
    assert.ok(start >= 0 && end > start, name + ' helper must exist');
    return source.slice(start, end);
  });
  const sandbox = {};
  vm.runInNewContext(
    declarations.join('\n') +
      '\nglobalThis.selectionHelpers = {' +
      ' getOverviewMissingSelectionKey, updateOverviewMissingSelection,' +
      ' addOverviewMissingRowsToSelection, clearOverviewMissingSelection' +
      ' };',
    sandbox
  );
  return sandbox.selectionHelpers;
}

const selectionHelpers = loadOverviewSelectionHelpers();
const getSelectionKey = selectionHelpers.getOverviewMissingSelectionKey;
const updateSelection = selectionHelpers.updateOverviewMissingSelection;
const addPageRows = selectionHelpers.addOverviewMissingRowsToSelection;
const clearSelection = selectionHelpers.clearOverviewMissingSelection;

function item(examId, studentId, subject = '數學', scope = '第一章') {
  return { examId, studentId, subject, scope };
}

test('selection keys are stable strings and keep different dimensions distinct', () => {
  assert.equal(getSelectionKey(12, 34, '數學', '第一章'), '["12","34","數學","第一章"]');
  assert.notEqual(
    getSelectionKey(12, 34, '數學', '第一章'),
    getSelectionKey(12, 34, '數學', '第二章')
  );
  assert.equal(getSelectionKey(12, 34, '數學', null), getSelectionKey('12', '34', '數學', ''));
});

test('checking and unchecking one reminder is idempotent', () => {
  const selected = new Map();
  assert.equal(updateSelection(selected, item('e1', 's1'), true), 1);
  assert.equal(updateSelection(selected, item('e1', 's1'), true), 1);
  assert.deepEqual({ ...selected.get(getSelectionKey('e1', 's1', '數學', '第一章')) }, {
    examId: 'e1', studentId: 's1', subject: '數學', scope: '第一章'
  });
  assert.equal(updateSelection(selected, item('e1', 's1'), false), 0);
  assert.equal(selected.size, 0);
});

test('selecting a page adds only missing rows within the requested page slice', () => {
  const selected = new Map();
  const rows = [
    { missing: false, exam: { id: 'e0' }, student: { id: 's0' }, subject: '數學', scope: '第一章' },
    { missing: true, exam: { id: 'e1' }, student: { id: 's1' }, subject: '數學', scope: '第一章' },
    { missing: false, exam: { id: 'e1' }, student: { id: 's2' }, subject: '數學', scope: '第一章' },
    { missing: true, exam: { id: 'e1' }, student: { id: 's3' }, subject: '英文', scope: 'Unit 1' },
    { missing: true, exam: { id: 'e2' }, student: { id: 's4' }, subject: '自然', scope: '第二章' }
  ];

  assert.equal(addPageRows(selected, rows, 1, 4), 2);
  assert.equal(selected.has(getSelectionKey('e1', 's1', '數學', '第一章')), true);
  assert.equal(selected.has(getSelectionKey('e1', 's3', '英文', 'Unit 1')), true);
  assert.equal(selected.has(getSelectionKey('e0', 's0', '數學', '第一章')), false);
  assert.equal(selected.has(getSelectionKey('e2', 's4', '自然', '第二章')), false);
});

test('selecting a later page does not remove earlier selections and repeated selection does not duplicate', () => {
  const selected = new Map();
  const firstPage = [
    { missing: true, exam: { id: 'e1' }, student: { id: 's1' }, subject: '數學', scope: '第一章' }
  ];
  const secondPage = [
    { missing: true, exam: { id: 'e1' }, student: { id: 's2' }, subject: '數學', scope: '第一章' }
  ];

  addPageRows(selected, firstPage, 0, 100);
  addPageRows(selected, secondPage, 0, 100);
  addPageRows(selected, secondPage, 0, 100);

  assert.equal(selected.size, 2);
  assert.equal(selected.has(getSelectionKey('e1', 's1', '數學', '第一章')), true);
  assert.equal(selected.has(getSelectionKey('e1', 's2', '數學', '第一章')), true);
});

test('clearing the selection removes all selected reminders', () => {
  const selected = new Map([['one', item('e1', 's1')], ['two', item('e1', 's2')]]);
  assert.equal(clearSelection(selected), 0);
  assert.equal(selected.size, 0);
});

test('overview UI remains wired to selection helpers and delegated score/reminder actions', () => {
  assert.match(source, /content\.onchange = function \(event\)/);
  assert.match(source, /updateOverviewMissingSelection\(selectedMissingItems,[\s\S]*?box\.checked\)/);
  assert.match(source, /addOverviewMissingRowsToSelection\([\s\S]*?overviewFilteredRows[\s\S]*?startIndex[\s\S]*?startIndex \+ overviewPageSize/);
  assert.match(source, /clearOverviewMissingSelection\(selectedMissingItems\)/);
  for (const [selector, action] of [
    ['data-edit-score', 'editScore'],
    ['data-edit-missing', 'editScore'],
    ['data-delete-score', 'deleteScore'],
    ['data-exclude-missing', 'excludeMissingReminder'],
    ['data-restore-missing', 'restoreMissingReminder']
  ]) {
    assert.ok(source.includes('closest("[' + selector + ']"'), 'delegated selector: ' + selector);
    assert.ok(source.includes(action + '('), 'delegated action: ' + action);
  }
});
