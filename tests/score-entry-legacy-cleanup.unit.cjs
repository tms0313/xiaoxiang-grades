const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const scoreEntrySource = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');
const adminDashboardSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-dashboard.js'), 'utf8');
const authSource = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');

test('weekly score page keeps its current renderer and removes retired single-student entry helpers', () => {
  assert.match(scoreEntrySource, /function renderScoreEntry\(\)/);
  for (const retiredName of [
    'saveScore',
    'saveScoreEntryProgress',
    'restoreScoreEntryProgress',
    'clearScoreEntryDraft',
    'getScoreEntryStudents',
    'getScoreEntryStudentOptionsHtml',
    'updateScoreStudentOptions',
    'moveScoreStudent',
    'updateScoreMode',
    'updateGrade3AbsenceMode',
    'resetSingleScoreEntrySessionStateAfterLogout'
  ]) {
    assert.doesNotMatch(scoreEntrySource, new RegExp('function\\s+' + retiredName + '\\s*\\('), retiredName + ' must stay removed');
  }
  assert.doesNotMatch(scoreEntrySource, /SCORE_ENTRY_STUDENT_OPTIONS_CACHE|scoreEntrySavedCount/);
});

test('scores tab preserves batch draft capture without the obsolete single-entry draft hook', () => {
  assert.match(adminDashboardSource, /if \(typeof saveBulkScoreDraft === "function"\) saveBulkScoreDraft\(true\);/);
  assert.doesNotMatch(adminDashboardSource, /saveScoreEntryProgress/);
});

test('logout reset no longer calls the retired single-entry reset helper', () => {
  assert.doesNotMatch(authSource, /resetSingleScoreEntrySessionStateAfterLogout/);
});
