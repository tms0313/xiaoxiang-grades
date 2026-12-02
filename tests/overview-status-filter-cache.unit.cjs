const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadFunction(name, globals = {}) {
  const start = source.indexOf('function ' + name + '(');
  const end = source.indexOf('\\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name + ' helper must exist');
  vm.runInNewContext(
    source.slice(start, end) + '\\nglobalThis.loaded = ' + name + ';',
    globals
  );
  return globals.loaded;
}

const buildStatusRows = loadFunction('buildOverviewStatusRows');
const getCachedStatusRows = loadFunction('getOverviewCachedStatusRows', {
  buildOverviewStatusRows: buildStatusRows,
  performance
});

function makeRows() {
  return [
    { item: { id: 'normal', score: { score: 85, grade_level: 'A' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } } },
    { item: { id: 'low', score: { score: 55, grade_level: 'C' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } } },
    { item: { id: 'leave', score: { score: null, grade_level: '請假' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } } },
    { item: { id: 'absent', score: { score: 0, grade_level: '缺考' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } } },
    { item: { id: 'missing', missing: true, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } }
  ];
}

function compareRows(a, b) {
  return a.item.id.localeCompare(b.item.id);
}

test('repeated status selection reuses the cached sorted result', () => {
  const cache = new Map();
  let scoreClassCalls = 0;
  const scoreClass = () => {
    scoreClassCalls += 1;
    return 'low-score';
  };
  const rows = makeRows();

  const first = getCachedStatusRows(rows, 'low', scoreClass, cache, compareRows);
  assert.equal(first.cacheHit, false);
  assert.deepEqual(Array.from(first.sortedRows, row => row.id), ['low']);
  assert.equal(scoreClassCalls, 3);

  const second = getCachedStatusRows(rows, 'low', scoreClass, cache, compareRows);
  assert.equal(second.cacheHit, true);
  assert.strictEqual(second.sortedRows, first.sortedRows);
  assert.equal(second.statusFilterMs, 0);
  assert.equal(second.sortMs, 0);
  assert.equal(scoreClassCalls, 3);
});

test('different statuses keep independent results and preserve missing count', () => {
  const cache = new Map();
  const rows = makeRows();
  const scoreClass = value => value < 60 ? 'low-score' : 'normal-score';

  const all = getCachedStatusRows(rows, 'all', scoreClass, cache, compareRows);
  const missing = getCachedStatusRows(rows, 'missing', scoreClass, cache, compareRows);
  const leave = getCachedStatusRows(rows, 'leave', scoreClass, cache, compareRows);
  const absent = getCachedStatusRows(rows, 'absent', scoreClass, cache, compareRows);

  assert.equal(all.sortedRows.length, 5);
  assert.deepEqual(Array.from(missing.sortedRows, row => row.id), ['missing']);
  assert.deepEqual(Array.from(leave.sortedRows, row => row.id), ['leave']);
  assert.deepEqual(Array.from(absent.sortedRows, row => row.id), ['absent']);
  assert.equal(all.missingCount, 1);
  assert.equal(missing.missingCount, 1);
});

test('clearing the cache recalculates results after base rows change', () => {
  const cache = new Map();
  const scoreClass = value => value < 60 ? 'low-score' : 'normal-score';
  const firstRows = makeRows();
  const first = getCachedStatusRows(firstRows, 'all', scoreClass, cache, compareRows);
  cache.clear();

  const nextRows = firstRows.filter(row => row.item.id !== 'normal');
  const next = getCachedStatusRows(nextRows, 'all', scoreClass, cache, compareRows);
  assert.equal(next.cacheHit, false);
  assert.equal(next.sortedRows.length, 4);
});

test('overview filter clears status cache when base filters are rebuilt', () => {
  const start = source.indexOf('function renderOverview(');
  const end = source.indexOf('\\n}', start) + 2;
  const renderer = source.slice(start, end);
  assert.match(renderer, /statusRowsCache\\.clear\\(\\)/);
  assert.match(renderer, /getOverviewCachedStatusRows\\(/);
});
