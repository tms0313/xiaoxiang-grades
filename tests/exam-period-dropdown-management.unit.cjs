const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const scoreEntry = fs.readFileSync(path.join(root, 'app-score-entry.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app-styles.css'), 'utf8');

test('weekly exam management uses a compact year-grouped dropdown instead of an expanding table', () => {
  assert.match(scoreEntry, /id='examManagementSelect'/);
  assert.match(scoreEntry, /<optgroup label='/);
  assert.match(scoreEntry, /考試週期管理/);
  assert.match(scoreEntry, /id='editSelectedExamButton'/);
  assert.match(scoreEntry, /id='deleteSelectedExamButton'/);
  assert.doesNotMatch(scoreEntry, /exam-management-table/);
  assert.doesNotMatch(scoreEntry, /data-edit-exam=/);
  assert.match(scoreEntry, /getScoreEntryInitialExamId\(sortedExams\)/);
});

test('exam management dropdown inherits the fixed 45px control height and 20px admin typography', () => {
  const selectRule = styles.match(/body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\) #appRoot select\s*\{([^}]*)\}/);
  assert.ok(selectRule, 'shared logged-in select sizing rule must exist');
  assert.match(selectRule[1], /height:\s*45px/);
  assert.match(selectRule[1], /min-height:\s*45px/);
  assert.match(selectRule[1], /max-height:\s*45px/);
  assert.match(styles, /#appRoot \*,[\s\S]*font-size:20px/);
  assert.doesNotMatch(scoreEntry + styles, /!\s*important/i);
});
