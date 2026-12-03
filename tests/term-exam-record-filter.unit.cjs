const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-term-exams.js'), 'utf8');
const start = source.indexOf('const TERM_EXAM_TEXT_COLLATOR =');
const end = source.indexOf('async function renderTermExamEntry()', start);
assert.ok(start >= 0 && end > start, 'term exam record filter helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.matchesTermExamRecordFilters = matchesTermExamRecordFilters;',
  sandbox
);
const matches = sandbox.matchesTermExamRecordFilters;

const sortSandbox = {};
const sortStart = source.indexOf('const TERM_EXAM_TEXT_COLLATOR =');
const sortEnd = source.indexOf('async function renderTermExamEntry()', sortStart);
vm.runInNewContext(
  source.slice(sortStart, sortEnd) + '\nglobalThis.getSortedTermExamRecords = getSortedTermExamRecords;',
  sortSandbox
);
const getSorted = sortSandbox.getSortedTermExamRecords;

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

test('reuses sorted records for the same academic filters and subject', () => {
  const records = [
    { id: 'a', academic_year: '115', semester: '上學期', exam_number: 1, class_name: '國一班', total_score: 180, student_id: '2' },
    { id: 'b', academic_year: '115', semester: '上學期', exam_number: 1, class_name: '國一班', total_score: 210, student_id: '1' },
    { id: 'c', academic_year: '114', semester: '下學期', exam_number: 2, class_name: '國二班', total_score: 230, student_id: '3' }
  ];
  const students = new Map([['1', { full_name: '王小明' }], ['2', { full_name: '陳小華' }], ['3', { full_name: '林小美' }]]);
  const cache = new Map();
  const filters = { year: '115', semester: '上學期', exam: '1', className: '國一班' };
  const first = getSorted(records, students, filters, 'total_score', cache);
  const second = getSorted(records, students, filters, 'total_score', cache);
  assert.deepEqual(Array.from(first, row => row.id), ['b', 'a']);
  assert.equal(second, first);
  assert.equal(cache.size, 1);
});

test('uses separate cached results for different filters and rank sort direction', () => {
  const records = [
    { id: 'a', academic_year: '115', semester: '上學期', exam_number: 1, class_name: '國一班', class_rank: 3, student_id: '1' },
    { id: 'b', academic_year: '115', semester: '上學期', exam_number: 1, class_name: '國一班', class_rank: 1, student_id: '2' },
    { id: 'c', academic_year: '114', semester: '下學期', exam_number: 2, class_name: '國二班', class_rank: 2, student_id: '3' }
  ];
  const students = new Map([['1', { full_name: '甲' }], ['2', { full_name: '乙' }], ['3', { full_name: '丙' }]]);
  const cache = new Map();
  const all = { year: '', semester: '', exam: '', className: '' };
  const first = getSorted(records, students, all, 'class_rank', cache);
  const second = getSorted(records, students, { ...all, year: '115' }, 'class_rank', cache);
  assert.deepEqual(Array.from(first, row => row.id), ['b', 'c', 'a']);
  assert.deepEqual(Array.from(second, row => row.id), ['b', 'a']);
  assert.notEqual(second, first);
  assert.equal(cache.size, 2);
});

test('keeps the sorted-result cache bounded', () => {
  const cache = new Map();
  const students = new Map();
  for (let year = 100; year < 110; year++) {
    getSorted([], students, { year: String(year) }, 'total_score', cache);
  }
  assert.equal(cache.size, 8);
  assert.equal(cache.has(JSON.stringify(['100', '', '', '', 'total_score'])), false);
});


test('reuses module-level collators for student names, student codes and academic years', () => {
  assert.match(source, /const TERM_EXAM_TEXT_COLLATOR = new Intl\\.Collator\\("zh-Hant"\\);/);
  assert.match(source, /const TERM_EXAM_NATURAL_COLLATOR = new Intl\\.Collator\\("zh-Hant", \\{ numeric: true \\}\\);/);
  assert.match(source, /TERM_EXAM_TEXT_COLLATOR\\.compare\\(/);
  assert.match(source, /TERM_EXAM_NATURAL_COLLATOR\\.compare\\(b, a\\)/);
  assert.doesNotMatch(source, /\\.localeCompare\\([^\\n]*"zh-Hant"/);
});
