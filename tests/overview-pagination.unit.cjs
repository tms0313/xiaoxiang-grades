const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const start = source.indexOf('function getOverviewPaginationState(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'overview pagination helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.getOverviewPaginationState = getOverviewPaginationState;',
  sandbox
);
const getPagination = sandbox.getOverviewPaginationState;

function assertState(actual, expected) {
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(actual[key], value, key);
  }
}

test('empty result has zero rows, one logical page, and both controls disabled', () => {
  assertState(getPagination(0, 100, 0), {
    totalRows: 0, pageSize: 100, totalPages: 1, currentPage: 0,
    startIndex: 0, endIndex: 0, hasPreviousPage: false, hasNextPage: false
  });
});

test('one full page keeps all rows on page zero', () => {
  assertState(getPagination(100, 100, 0), {
    totalRows: 100, totalPages: 1, currentPage: 0,
    startIndex: 0, endIndex: 100, hasPreviousPage: false, hasNextPage: false
  });
});

test('one row beyond page size creates a second page with one row', () => {
  assertState(getPagination(101, 100, 1), {
    totalRows: 101, totalPages: 2, currentPage: 1,
    startIndex: 100, endIndex: 101, hasPreviousPage: true, hasNextPage: false
  });
});

test('a later final page slices only the remaining rows', () => {
  assertState(getPagination(250, 100, 2), {
    totalRows: 250, totalPages: 3, currentPage: 2,
    startIndex: 200, endIndex: 250, hasPreviousPage: true, hasNextPage: false
  });
});

test('out-of-range page numbers are clamped to the final valid page', () => {
  assertState(getPagination(205, 100, 99), {
    totalRows: 205, totalPages: 3, currentPage: 2,
    startIndex: 200, endIndex: 205, hasPreviousPage: true, hasNextPage: false
  });
});

test('negative page numbers are clamped to the first page', () => {
  assertState(getPagination(205, 100, -3), {
    totalRows: 205, totalPages: 3, currentPage: 0,
    startIndex: 0, endIndex: 100, hasPreviousPage: false, hasNextPage: true
  });
});

test('invalid page sizes are normalized to at least one row', () => {
  assertState(getPagination(3, 0, 0), {
    totalRows: 3, pageSize: 1, totalPages: 3,
    startIndex: 0, endIndex: 1, hasPreviousPage: false, hasNextPage: true
  });
});


test('background data refresh preserves the currently viewed page', () => {
  const refreshStart = source.indexOf('function startOverviewAutoRefresh()');
  const refreshEnd = source.indexOf('\n}', refreshStart) + 2;
  const refreshHandler = source.slice(refreshStart, refreshEnd);

  const renderStart = source.indexOf('function renderOverview(preservedFilters, keepExcludedPanelOpen, preservedPage)');
  const renderEnd = source.indexOf('\n}', renderStart) + 2;
  const renderHandler = source.slice(renderStart, renderEnd);

  assert.ok(source.includes('let overviewCurrentPage = 0;'));
  assert.ok(refreshHandler.includes('renderOverview(currentFilters, keepPanelOpen, overviewCurrentPage)'));
  assert.ok(renderHandler.includes('let initialPageToRestore = Number.isInteger(preservedPage)'));
  assert.ok(renderHandler.includes('overviewCurrentPage = initialPageToRestore === null ? 0 : initialPageToRestore;'));
  assert.ok(renderHandler.includes('initialPageToRestore = null;'));
});

test('overview base rows are reused when only the status filter changes', () => {
  const start = source.indexOf('function shouldRebuildOverviewBaseRows(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'base-row cache decision helper must exist');
  const sandbox = {};
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.shouldRebuildOverviewBaseRows = shouldRebuildOverviewBaseRows;',
    sandbox
  );
  const shouldRebuild = sandbox.shouldRebuildOverviewBaseRows;
  const sameBaseFilters = JSON.stringify(['王小明', 'exam-1', '國一班', '英文']);
  const changedStatusOnly = JSON.stringify(['王小明', 'exam-1', '國一班', '英文']);
  const changedExam = JSON.stringify(['王小明', 'exam-2', '國一班', '英文']);
  assert.equal(shouldRebuild(sameBaseFilters, changedStatusOnly), false);
  assert.equal(shouldRebuild(sameBaseFilters, changedExam), true);

  const renderStart = source.indexOf('function filterRows()');
  const renderEnd = source.indexOf('\n  }', renderStart) + 4;
  const filterHandler = source.slice(renderStart, renderEnd);
  assert.ok(filterHandler.includes('baseRowsCache = nextBaseRows'));
  assert.ok(filterHandler.includes('const rows = baseRowsCache;'));
  assert.ok(filterHandler.includes('getOverviewCachedStatusRows('));
  assert.ok(filterHandler.includes('statusRowsCache'));
});
