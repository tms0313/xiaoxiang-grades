const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadFunction(name, globals = {}) {
  const start = source.indexOf('function ' + name + '(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name + ' helper must exist');
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = ' + name + ';',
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
    { id: 'normal', score: { score: 85, grade_level: 'A' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } },
    { id: 'low', score: { score: 55, grade_level: 'C' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } },
    { id: 'leave', score: { score: null, grade_level: '請假' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } },
    { id: 'absent', score: { score: 0, grade_level: '缺考' }, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } },
    { id: 'missing', missing: true, student: { class_name: '國一班' }, exam: { id: 'e1', end_date: '2026-12-01' } }
  ];
}

function compareRows(a, b) {
  return a.item.id.localeCompare(b.item.id);
}

test('repeated status selection reuses the cached sorted result', () => {
  const cache = new Map();
  let scoreClassCalls = 0;
  const scoreClass = value => {
    scoreClassCalls += 1;
    return value < 60 ? 'low-score' : 'normal-score';
  };
  const rows = makeRows();

  const first = getCachedStatusRows(rows, 'low', scoreClass, cache, compareRows);
  assert.equal(first.cacheHit, false);
  assert.deepEqual(Array.from(first.sortedRows, row => row.id), ['low']);
  assert.equal(scoreClassCalls, 2);

  const second = getCachedStatusRows(rows, 'low', scoreClass, cache, compareRows);
  assert.equal(second.cacheHit, true);
  assert.strictEqual(second.sortedRows, first.sortedRows);
  assert.equal(second.statusFilterMs, 0);
  assert.equal(second.sortMs, 0);
  assert.equal(scoreClassCalls, 2);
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

test('status changes reuse the missing-count total from the first status scan', () => {
  const cache = new Map();
  let missingReads = 0;
  const row = {
    score: { score: 85, grade_level: 'A' },
    student: { class_name: '國一班' },
    exam: { id: 'e1', end_date: '2026-12-01' }
  };
  Object.defineProperty(row, 'missing', {
    get() {
      missingReads += 1;
      return false;
    }
  });

  const first = getCachedStatusRows([row], 'all', () => 'normal-score', cache, compareRows);
  assert.equal(first.missingCount, 0);
  assert.equal(missingReads, 2);

  missingReads = 0;
  const second = getCachedStatusRows([row], 'low', () => 'normal-score', cache, compareRows);
  assert.equal(second.missingCount, 0);
  // low 狀態只需判斷是否未登錄；不再額外讀取欄位計算總數。
  assert.equal(missingReads, 1);
});

test('clearing the cache recalculates results after base rows change', () => {
  const cache = new Map();
  const scoreClass = value => value < 60 ? 'low-score' : 'normal-score';
  const firstRows = makeRows();
  const first = getCachedStatusRows(firstRows, 'all', scoreClass, cache, compareRows);
  cache.clear();

  const nextRows = firstRows.filter(row => row.id !== 'normal');
  const next = getCachedStatusRows(nextRows, 'all', scoreClass, cache, compareRows);
  assert.equal(next.cacheHit, false);
  assert.equal(next.sortedRows.length, 4);
});

test('overview filter clears status cache when base filters are rebuilt', () => {
  const start = source.indexOf('function renderOverview(');
  const end = source.indexOf('\n}', start) + 2;
  const renderer = source.slice(start, end);
  assert.match(renderer, /statusRowsCache\.clear\(\)/);
  assert.match(renderer, /getOverviewCachedStatusRows\(/);
});


test('overview sort collators are created once at module scope and reused across renders', () => {
  const classCollatorDeclarations = source.match(/new Intl\\.Collator\\("zh-Hant"\\)/g) || [];
  const codeCollatorDeclarations = source.match(/new Intl\\.Collator\\(undefined, \\{ numeric: true \\}\\)/g) || [];
  assert.equal(classCollatorDeclarations.length, 1);
  assert.equal(codeCollatorDeclarations.length, 1);

  const renderStart = source.indexOf('function renderOverview(');
  const renderEnd = source.indexOf('\\n}', renderStart) + 2;
  const renderer = source.slice(renderStart, renderEnd);
  assert.doesNotMatch(renderer, /new Intl\\.Collator/);
  assert.match(renderer, /compareOverviewSortableRows\\(a, b, OVERVIEW_CLASS_COLLATOR, OVERVIEW_CODE_COLLATOR\\)/);
});
