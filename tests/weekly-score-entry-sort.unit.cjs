const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');
const start = source.indexOf('const weeklyScoreEntryCodeCollator = new Intl.Collator(');
const end = source.indexOf('function renderBulkScoreEntryRows()', start);
assert.ok(start >= 0 && end > start, 'weekly score sorting helpers and collators must exist');

let collatorConstructionCount = 0;
class CountingCollator extends Intl.Collator {
  constructor(...args) {
    collatorConstructionCount += 1;
    super(...args);
  }
}

const sandbox = { Intl: { Collator: CountingCollator } };
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.sortWeeklyScoreEntryStudents = sortWeeklyScoreEntryStudents;\nglobalThis.getSortedWeeklyScoreEntryStudents = getSortedWeeklyScoreEntryStudents;',
  sandbox
);
const sortStudents = sandbox.sortWeeklyScoreEntryStudents;

test('creates each locale collator once when the module loads', () => {
  assert.equal(collatorConstructionCount, 2);
  sortStudents([{ student_code: 'G10' }, { student_code: 'G2' }]);
  sortStudents([{ student_code: 'G3' }, { student_code: 'G1' }]);
  assert.equal(collatorConstructionCount, 2);
});

test('sorts student codes numerically rather than lexicographically', () => {
  const input = [
    { student_code: 'G10', full_name: '十號' },
    { student_code: 'G2', full_name: '二號' },
    { student_code: 'G1', full_name: '一號' }
  ];
  assert.deepEqual(
    Array.from(sortStudents(input), student => student.student_code),
    ['G1', 'G2', 'G10']
  );
});

test('uses student name as a stable secondary ordering key for equal codes', () => {
  const input = [
    { student_code: 'A2', full_name: '陳小明' },
    { student_code: 'A2', full_name: '王小華' },
    { student_code: 'A1', full_name: '林小美' }
  ];
  assert.deepEqual(
    Array.from(sortStudents(input), student => student.full_name),
    ['林小美', '王小華', '陳小明']
  );
});

test('does not mutate the cached source array', () => {
  const input = [
    { student_code: 'G10', full_name: '十號' },
    { student_code: 'G2', full_name: '二號' }
  ];
  const originalOrder = input.map(student => student.student_code);
  const sorted = sortStudents(input);
  assert.deepEqual(input.map(student => student.student_code), originalOrder);
  assert.notStrictEqual(sorted, input);
});

test('handles missing codes and empty input without throwing', () => {
  const input = [
    { student_code: '', full_name: '乙' },
    { full_name: '甲' },
    { student_code: 'A1', full_name: '丙' }
  ];
  assert.equal(sortStudents(input).length, 3);
  assert.equal(sortStudents(null).length, 0);
});

test('reuses the sorted list for the same source array reference', () => {
  const input = [
    { student_code: 'G10', full_name: '十號' },
    { student_code: 'G2', full_name: '二號' }
  ];
  const first = sandbox.getSortedWeeklyScoreEntryStudents(input);
  const second = sandbox.getSortedWeeklyScoreEntryStudents(input);
  assert.strictEqual(second, first);
  assert.deepEqual(Array.from(second, student => student.student_code), ['G2', 'G10']);
});

test('re-sorts when a rebuilt student list has a new array reference', () => {
  const firstList = [
    { student_code: 'G10', full_name: '十號' },
    { student_code: 'G2', full_name: '二號' }
  ];
  const firstSorted = sandbox.getSortedWeeklyScoreEntryStudents(firstList);
  const rebuiltList = [
    { student_code: 'G3', full_name: '三號' },
    { student_code: 'G1', full_name: '一號' }
  ];
  const rebuiltSorted = sandbox.getSortedWeeklyScoreEntryStudents(rebuiltList);
  assert.notStrictEqual(rebuiltSorted, firstSorted);
  assert.deepEqual(Array.from(rebuiltSorted, student => student.student_code), ['G1', 'G3']);
});

test('cached sorting preserves the original student list order', () => {
  const input = [
    { student_code: 'G10', full_name: '十號' },
    { student_code: 'G2', full_name: '二號' }
  ];
  const before = input.map(student => student.student_code);
  sandbox.getSortedWeeklyScoreEntryStudents(input);
  sandbox.getSortedWeeklyScoreEntryStudents(input);
  assert.deepEqual(input.map(student => student.student_code), before);
});
