const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const scoreEntry = fs.readFileSync(path.join(root, 'app-score-entry.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'app-styles.css'), 'utf8');

test('exam period deletion is integrated into the new exam form', () => {
  assert.match(scoreEntry, /id='deleteExamByDateRangeButton'/);
  assert.match(scoreEntry, /function findExamBySelectedDateRange\(\)/);
  assert.match(scoreEntry, /function updateDeleteExamButtonState\(\)/);
  assert.match(scoreEntry, /button\.disabled = !matchedExam/);
  assert.doesNotMatch(scoreEntry, /examManagementSelect|考試週期管理|editSelectedExamButton|deleteSelectedExamButton/);
  assert.match(scoreEntry, /getScoreEntryInitialExamId\(sortedExams\)/);
});

test('exam period deletion is blocked if score lookup fails or linked scores exist', () => {
  const management = fs.readFileSync(path.join(root, 'app-exam-management.js'), 'utf8');
  assert.match(management, /select\("id", \{ count: "exact", head: true \}\)/);
  assert.match(management, /if \(scoreCheck\.error\)/);
  assert.match(management, /const sessionGeneration = appSessionGeneration/);
  assert.match(management, /if \(!isCurrentAppSession\(sessionGeneration, sessionUserId\)\) return/);
  assert.match(management, /if \(linkedScoreCount > 0\)/);
  assert.match(management, /為保護既有成績，系統不允許刪除/);
  assert.match(management, /此考試週期沒有任何成績資料/);
});

test('exam form keeps the shared 45px control height and 20px admin typography', () => {
  const selectRule = styles.match(/body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\) #appRoot select\s*\{([^}]*)\}/);
  assert.ok(selectRule, 'shared logged-in select sizing rule must exist');
  assert.match(selectRule[1], /height:\s*45px/);
  assert.match(selectRule[1], /min-height:\s*45px/);
  assert.match(selectRule[1], /max-height:\s*45px/);
  assert.match(styles, /#appRoot \*,[\s\S]*font-size:20px/);
  assert.doesNotMatch(scoreEntry + styles, /!\s*important/i);
});
