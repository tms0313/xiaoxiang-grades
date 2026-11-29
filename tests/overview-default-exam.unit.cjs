const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const start = source.indexOf('function getOverviewInitialExamId(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'overview default exam helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.getOverviewInitialExamId = getOverviewInitialExamId;',
  sandbox
);
const getInitialExamId = sandbox.getOverviewInitialExamId;

test('defaults to the latest exam when opening the overview without preserved filters', () => {
  const exams = [{ id: 42 }, { id: 41 }, { id: 40 }];
  assert.equal(getInitialExamId(undefined, exams), '42');
});

test('preserves an explicitly selected exam when the overview is re-rendered', () => {
  const exams = [{ id: 42 }, { id: 41 }];
  assert.equal(getInitialExamId({ examId: '41' }, exams), '41');
});

test('preserves an explicit all-period selection instead of resetting it to latest', () => {
  const exams = [{ id: 42 }, { id: 41 }];
  assert.equal(getInitialExamId({ examId: '' }, exams), '');
});

test('returns all periods when there are no exams to select', () => {
  assert.equal(getInitialExamId(undefined, []), '');
  assert.equal(getInitialExamId(undefined, null), '');
});
