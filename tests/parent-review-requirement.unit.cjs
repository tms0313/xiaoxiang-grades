const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const start = source.indexOf('function hasParentExamEffectiveScore(');
const end = source.indexOf('function summarizeParentAttendanceRecords(', start);
assert.ok(start >= 0 && end > start, 'parent effective-score helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) +
  '\nglobalThis.hasParentExamEffectiveScore = hasParentExamEffectiveScore;',
  sandbox
);

test('a student with no score rows does not need to submit a review', () => {
  assert.equal(sandbox.hasParentExamEffectiveScore([]), false);
});

test('a leave-only score placeholder without a score is not an effective score', () => {
  assert.equal(sandbox.hasParentExamEffectiveScore([
    { score: null, correct_count: null, grade_level: '請假' }
  ]), false);
});

test('a valid zero-point score still requires parent review', () => {
  assert.equal(sandbox.hasParentExamEffectiveScore([
    { score: 0, correct_count: null }
  ]), true);
});

test('a valid correct-count score still requires parent review', () => {
  assert.equal(sandbox.hasParentExamEffectiveScore([
    { score: null, correct_count: 0 }
  ]), true);
});

test('a student with at least one effective score among leave records still requires review', () => {
  assert.equal(sandbox.hasParentExamEffectiveScore([
    { score: null, correct_count: null, grade_level: '請假' },
    { score: 82, correct_count: null, grade_level: 'A' }
  ]), true);
});
