const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');

function loadDefaultExamSelector() {
  const start = source.indexOf('function getDefaultStudentReviewExamId(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'default review exam selector must exist');
  const sandbox = {};
  vm.runInNewContext(
    source.slice(start, end) +
    '\nglobalThis.selectDefaultExam = getDefaultStudentReviewExamId;',
    sandbox
  );
  return sandbox.selectDefaultExam;
}

const selectDefaultExam = loadDefaultExamSelector();

test('defaults to the second newest exam period', () => {
  const exams = [{ id: 'latest' }, { id: 'previous' }, { id: 'older' }];
  assert.equal(selectDefaultExam(exams), 'previous');
});

test('uses the only available exam when there is no previous week', () => {
  assert.equal(selectDefaultExam([{ id: 'only' }]), 'only');
});

test('ignores undated records when selecting the previous exam week', () => {
  const exams = [
    { id: 'latest', start_date: '2026-11-23' },
    { id: 'previous', start_date: '2026-11-16' },
    { id: 'undated' }
  ];
  assert.equal(selectDefaultExam(exams), 'previous');
});

test('ignores end-date-only records because ordering uses start_date', () => {
  const exams = [
    { id: 'latest', start_date: '2026-11-23' },
    { id: 'previous', start_date: '2026-11-16' },
    { id: 'end-only', end_date: '2026-11-30' }
  ];
  assert.equal(selectDefaultExam(exams), 'previous');
});


test('returns an empty value when no exam period exists', () => {
  assert.equal(selectDefaultExam([]), '');
  assert.equal(selectDefaultExam(null), '');
});

test('review page uses the previous-week selector only as its default', () => {
  assert.match(
    source,
    /const currentExamId = selectedExamId \|\| getDefaultStudentReviewExamId\(examList\);/
  );
  assert.match(source, /function renderStudentReviewRecords\(selectedExamId\)/);
});
