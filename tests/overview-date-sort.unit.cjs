const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadComparator() {
  const start = source.indexOf('function compareOverviewSortableRows(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'overview row comparator must exist');
  const context = {
    classCollator: new Intl.Collator('zh-Hant'),
    codeCollator: new Intl.Collator(undefined, { numeric: true })
  };
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = compareOverviewSortableRows;',
    context
  );
  return context.loaded;
}

const compareRows = loadComparator();

function row(date, examId = 'exam-1', className = '國三班', studentCode = 'G301') {
  return { date, examId, className, missing: false, studentCode, scope: '' };
}

test('weekly overview date ordering remains newest to oldest for canonical ISO dates', () => {
  const dates = ['2026-11-23', '2026-12-05', '2026-11-30', '2027-01-02'];
  const sorted = dates.slice().sort((a, b) => compareRows(
    row(a), row(b), new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
  ));
  assert.deepEqual(sorted, ['2027-01-02', '2026-12-05', '2026-11-30', '2026-11-23']);
});

test('date comparison avoids localeCompare while preserving other sort tie-breakers', () => {
  const start = source.indexOf('function compareOverviewSortableRows(');
  const end = source.indexOf('\n}', start) + 2;
  const comparatorSource = source.slice(start, end);
  assert.match(comparatorSource, /if \(a\.date !== b\.date\) return a\.date < b\.date \? 1 : -1;/);
  assert.match(comparatorSource, /a\.examId\.localeCompare\(b\.examId\)/);
  assert.match(comparatorSource, /classCollator\.compare\(a\.className, b\.className\)/);
  assert.match(comparatorSource, /codeCollator\.compare\(a\.studentCode, b\.studentCode\)/);
});
