const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-alumni-mock.js'), 'utf8');
const start = source.indexOf('function getFilteredAlumniMockRecords(');
const end = source.indexOf('async function renderAlumniMockScores()', start);
assert.ok(start >= 0 && end > start, 'shared alumni mock filter helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.getFilteredAlumniMockRecords = getFilteredAlumniMockRecords;',
  sandbox
);
const filterRecords = sandbox.getFilteredAlumniMockRecords;

const records = [
  { id: 'a', academic_year: '115學年度', student_name: '王小明', exam_scope: '班內模考', exam_range: '第一次模考' },
  { id: 'b', academic_year: '115學年度', student_name: '陳小華', exam_scope: '正式模考', exam_range: '第二次模考' },
  { id: 'c', academic_year: '114學年度', student_name: '王小美', exam_scope: '會考', exam_range: null },
  { id: 'd', academic_year: '115學年度', student_name: '王小華', exam_scope: '會考', exam_range: null }
];

test('returns all records when filters are empty', () => {
  assert.deepEqual(Array.from(filterRecords(records, {}), row => row.id), ['a', 'b', 'c', 'd']);
});

test('combines academic year and case-insensitive student name filters', () => {
  assert.deepEqual(
    Array.from(filterRecords(records, { yearQuery: '115', nameQuery: '  王小 ' }), row => row.id),
    ['a', 'd']
  );
});

test('applies exam type and range filters together', () => {
  assert.deepEqual(
    Array.from(filterRecords(records, { typeQuery: '正式模考', rangeQuery: '第二次模考' }), row => row.id),
    ['b']
  );
});

test('keeps the existing behavior that a selected range does not exclude CEES records', () => {
  assert.deepEqual(
    Array.from(filterRecords(records, { rangeQuery: '第一次模考' }), row => row.id),
    ['a', 'c', 'd']
  );
});

test('treats missing record fields as empty strings and does not mutate source records', () => {
  const sourceRecords = [{ id: 'empty' }, ...records];
  const before = sourceRecords.slice();
  assert.deepEqual(
    Array.from(filterRecords(sourceRecords, { yearQuery: '', nameQuery: '' }), row => row.id),
    ['empty', 'a', 'b', 'c', 'd']
  );
  assert.deepEqual(sourceRecords, before);
});

test('both table rendering and CSV export use the shared filter helper', () => {
  assert.equal((source.match(/getFilteredAlumniMockRecords\(records, \{/g) || []).length, 2);
});

test('creates the mock exam category order once outside the sort comparator', () => {
  const sortStart = source.indexOf('records.sort(function (a, b) {');
  const orderDeclaration = source.indexOf('const categoryOrder = { "班內模考": 0, "正式模考": 1, "會考": 2 };');
  assert.ok(orderDeclaration >= 0 && orderDeclaration < sortStart,
    'category order must be initialized before sorting starts');
  const comparatorEnd = source.indexOf('\n    });', sortStart);
  assert.ok(comparatorEnd > sortStart);
  assert.equal(
    source.slice(sortStart, comparatorEnd).includes('const categoryOrder'),
    false,
    'sort comparator must not allocate the category order object per comparison'
  );
});


test('creates one reusable natural-sort collator at module initialization', () => {
  const declarationStart = source.indexOf('const ALUMNI_MOCK_NATURAL_COLLATOR = new Intl.Collator(');
  const declarationEnd = source.indexOf(');', declarationStart) + 2;
  assert.ok(declarationStart >= 0 && declarationEnd > declarationStart,
    'shared alumni mock sorting collator must exist');

  let constructionCount = 0;
  class CountingCollator extends Intl.Collator {
    constructor(...args) {
      constructionCount += 1;
      super(...args);
    }
  }
  vm.runInNewContext(source.slice(declarationStart, declarationEnd), {
    Intl: { Collator: CountingCollator }
  });
  assert.equal(constructionCount, 1);

  const loadRecordsStart = source.indexOf('async function loadRecords()');
  const loadRecordsEnd = source.indexOf('fields.forEach(function (item)', loadRecordsStart);
  const loadRecordsSource = source.slice(loadRecordsStart, loadRecordsEnd);
  assert.ok(loadRecordsStart >= 0 && loadRecordsEnd > loadRecordsStart);
  assert.equal(loadRecordsSource.includes('localeCompare('), false,
    'alumni mock sorting must reuse the module-level collator');
  assert.equal((loadRecordsSource.match(/ALUMNI_MOCK_NATURAL_COLLATOR\\.compare/g) || []).length, 4);
});
