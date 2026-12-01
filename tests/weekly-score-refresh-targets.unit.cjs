const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');
const start = source.indexOf('function getWeeklyScoreEntryRefreshTargets(');
const end = source.indexOf('// 對外初始化入口', start);
assert.ok(start >= 0 && end > start, 'weekly score refresh target helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.getWeeklyScoreEntryRefreshTargets = getWeeklyScoreEntryRefreshTargets;',
  sandbox
);
const getTargets = sandbox.getWeeklyScoreEntryRefreshTargets;

test('exam, class and subject changes refresh both existing and bulk score panels', () => {
  for (const id of ['scoreExam', 'scoreClass', 'scoreSubject']) {
    assert.deepEqual(Array.from(getTargets(id)), ['existing', 'bulk'], id);
  }
});

test('scope changes refresh only the bulk entry panel', () => {
  assert.deepEqual(Array.from(getTargets('scoreScope')), ['bulk']);
});

test('unrelated controls do not trigger score panel rendering', () => {
  assert.deepEqual(Array.from(getTargets('scoreStudent')), []);
  assert.deepEqual(Array.from(getTargets('')), []);
});
