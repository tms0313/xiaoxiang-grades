const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');

test('parent latest-three exam query uses a unique deterministic tie-breaker before limit', () => {
  const queryStart = source.indexOf('db.from("exams")');
  assert.ok(queryStart >= 0, 'parent exam query must exist');
  const limitIndex = source.indexOf('.limit(3)', queryStart);
  assert.ok(limitIndex > queryStart, 'parent exam query must retain the latest-three limit');
  const query = source.slice(queryStart, limitIndex);

  const dateOrder = query.indexOf('.order("start_date", { ascending: false, nullsFirst: false })');
  const idOrder = query.indexOf('.order("id", { ascending: false })');
  assert.ok(dateOrder >= 0, 'exams must remain ordered by start date descending');
  assert.ok(idOrder > dateOrder, 'exam id descending must break ties after start date');
});

test('parent exam date labels use the shared weekly exam date-range formatter', () => {
  const utilsSource = fs.readFileSync(path.join(__dirname, '..', 'app-utils.js'), 'utf8');
  const formatterStart = utilsSource.indexOf('function formatWeeklyExamDateRange(');
  const formatterEnd = utilsSource.indexOf('\nfunction formatDateRange(', formatterStart);
  assert.ok(formatterStart >= 0 && formatterEnd > formatterStart, 'shared exam date formatter must exist');
  const sandbox = {};
  vm.runInNewContext(
    utilsSource.slice(formatterStart, formatterEnd) +
    '\nglobalThis.formatWeeklyExamDateRange = formatWeeklyExamDateRange;',
    sandbox
  );
  assert.equal(sandbox.formatWeeklyExamDateRange({ start_date: '2026-12-01', end_date: '2026-12-05' }), '2026/12/01~12/05');
  assert.equal(sandbox.formatWeeklyExamDateRange({ start_date: '2026-12-01', end_date: '2027-01-05' }), '2026/12/01~2027/01/05');
  assert.equal(sandbox.formatWeeklyExamDateRange({ start_date: null, end_date: '2026-12-05', title: '補考' }), '2026/12/05');
  assert.match(source, /formatWeeklyExamDateRange\(exam\)/, 'parent page must call the shared formatter');
  assert.doesNotMatch(source, /function formatParentExamDateRange\(/, 'parent page must not keep a duplicate date-range formatter');
});
