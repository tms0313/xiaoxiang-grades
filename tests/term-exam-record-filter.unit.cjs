const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-term-exams.js'), 'utf8');
const start = source.indexOf('function matchesTermExamRecordFilters(');
const end = source.indexOf('async function renderTermExamEntry()', start);
assert.ok(start >= 0 && end > start, 'term exam record filter helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.matchesTermExamRecordFilters = matchesTermExamRecordFilters;',
  sandbox
);
const matches = sandbox.matchesTermExamRecordFilters;

test('matches a record when all selected filters agree', () => {
  assert.equal(matches({year:'115',semester:'上學期',exam:2,className:'國二班'}, '陳小明',
    {year:'115',semester:'上學期',exam:'2',className:'國二班',name:'小明'}), true);
});

test('rejects records outside any selected academic filter', () => {
  assert.equal(matches({year:'114',semester:'上學期',exam:1,className:'國一班'}, '陳小明',
    {year:'115',semester:'',exam:'',className:'',name:''}), false);
});

test('matches student names case-insensitively and ignores surrounding spaces', () => {
  assert.equal(matches({year:'115',semester:'下學期',exam:3,className:'國三班'}, 'Alice Chen',
    {year:'',semester:'',exam:'',className:'',name:'  ALICE '}), true);
});

test('returns true when all filters are empty', () => {
  assert.equal(matches({year:'115',semester:'下學期',exam:1,className:'國一班'}, '王小華',
    {year:'',semester:'',exam:'',className:'',name:''}), true);
});

test('does not match a missing student name when a name query is present', () => {
  assert.equal(matches({year:'115',semester:'上學期',exam:1,className:'國一班'}, '',
    {year:'',semester:'',exam:'',className:'',name:'王'}), false);
});
