const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const start = source.indexOf('function canParentReviewExam(');
const end = source.indexOf('function summarizeParentAttendanceByStudent(', start);
assert.ok(start >= 0 && end > start, 'parent review eligibility helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.canParentReviewExam = canParentReviewExam;',
  sandbox
);

test('released exam always shows the parent review button when score rows are absent', () => {
  assert.equal(sandbox.canParentReviewExam(true), true);
});

test('released exam always shows the parent review button for leave-only records', () => {
  assert.equal(sandbox.canParentReviewExam(true), true);
});

test('released exam always shows the parent review button when there are mixed scores and leave records', () => {
  assert.equal(sandbox.canParentReviewExam(true), true);
});

test('unreleased exam keeps the parent review button hidden', () => {
  assert.equal(sandbox.canParentReviewExam(false), false);
});

test('parent score rendering reuses the already retrieved score rows for each released exam', () => {
  assert.match(source, /function buildParentScoreTable\(student, exam, scores\)/);
  assert.doesNotMatch(
    source.slice(source.indexOf('function buildParentScoreTable('), source.indexOf('const studentCards =')),
    /getStudentScores\(student, exam\)/,
    'score table builder must not fetch the same student/exam rows again'
  );
  assert.match(source, /const studentExamScores = released \? getStudentScores\(student, exam\) : \[\];/);
  assert.match(source, /buildParentScoreTable\(student, exam, studentExamScores\)/);
});
