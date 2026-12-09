const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');
const start = source.indexOf('function getScoreEntryInitialExamId(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'score entry initial exam helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.getScoreEntryInitialExamId = getScoreEntryInitialExamId;',
  sandbox
);
const getInitialExamId = sandbox.getScoreEntryInitialExamId;

test('defaults score entry to the newest exam from the date-descending exam list', () => {
  const exams = [
    { id: 103, start_date: '2026-12-07' },
    { id: 102, start_date: '2026-11-30' },
    { id: 101, start_date: '2026-11-23' }
  ];
  assert.equal(getInitialExamId(exams), '103');
});

test('returns an empty selection when no exam periods exist', () => {
  assert.equal(getInitialExamId([]), '');
  assert.equal(getInitialExamId(null), '');
});

test('returns the first item even when exam identifiers are numeric', () => {
  assert.equal(getInitialExamId([{ id: 7 }, { id: 6 }]), '7');
});
