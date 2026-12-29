const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const utilsSource = read('app-utils.js');
const sandbox = {};
const helperStart = utilsSource.indexOf('function beginButtonLoadingState(');
const helperEnd = utilsSource.indexOf('\n}', helperStart) + 2;
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'shared button loading helper must exist');
vm.runInNewContext(
  utilsSource.slice(helperStart, helperEnd) + '\nglobalThis.beginButtonLoadingState = beginButtonLoadingState;',
  sandbox
);

test('shared button loading state disables the button and restores its original state', () => {
  const button = { disabled: false, textContent: '儲存資料', isConnected: true };
  const restore = sandbox.beginButtonLoadingState(button, '儲存中…', '儲存');
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '儲存中…');
  restore();
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, '儲存資料');
});

test('shared button loading state preserves an initially disabled button', () => {
  const button = { disabled: true, textContent: '暫不可用', isConnected: true };
  const restore = sandbox.beginButtonLoadingState(button, '處理中…', '執行');
  restore();
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '暫不可用');
});

test('shared button loading state uses fallback text when the original label is empty', () => {
  const button = { disabled: false, textContent: '', isConnected: true };
  sandbox.beginButtonLoadingState(button, '載入中…', '送出')();
  assert.equal(button.textContent, '送出');
});

test('shared button loading state safely handles missing or detached buttons', () => {
  assert.doesNotThrow(() => sandbox.beginButtonLoadingState(null, '處理中…')());
  const button = { disabled: false, textContent: '原始', isConnected: true };
  const restore = sandbox.beginButtonLoadingState(button, '處理中…', '執行');
  button.isConnected = false;
  restore();
  assert.equal(button.disabled, true);
  assert.equal(button.textContent, '處理中…');
});

test('four admin forms use the same helper while keeping their own business flows', () => {
  const cases = [
    ['app-students.js', 'async function saveStudent(', 'async function toggleStudentStatus('],
    ['app-exam-management.js', 'async function saveExam(', 'async function deleteExam('],
    ['app-teachers.js', 'async function saveTeacherAssignment(', 'async function deleteTeacherAssignment('],
    ['app-guardians.js', 'async function saveGuardianBinding(', 'async function removeGuardianBinding(']
  ];
  for (const [file, startMarker, endMarker] of cases) {
    const source = read(file);
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, file + ' target function must exist');
    const body = source.slice(start, end);
    assert.match(body, /beginButtonLoadingState\(/, file + ' must use shared helper');
    assert.match(body, /restoreButtonState|restoreSubmitButton/, file + ' must restore through helper');
    assert.doesNotMatch(body, /button\.disabled\s*=\s*(true|false)|submitButton\.disabled\s*=\s*(true|false)/,
      file + ' must not duplicate disabled-state handling');
  }
});

test('weekly score entry actions reuse the shared button loading state helper', () => {
  const cases = [
    ['app-score-entry-bulk.js', 'async function saveWeeklyScoreScopeEdit(', 'async function deleteWeeklyScoreScope('],
    ['app-score-entry-bulk.js', 'async function deleteWeeklyScoreScope(', 'async function saveWeeklyScoreEntryScope('],
    ['app-score-entry-bulk.js', 'async function saveWeeklyScoreEntryScope(', 'function clearCompletedWeeklyScoreEntryDraft('],
    ['app-score-entry-bulk.js', 'async function completeWeeklyScoreEntry(', 'function initializeWeeklyScoreEntryPanels('],
    ['app-score-entry-bulk.js', 'async function saveBulkScores(', 'function resetBulkScoreEntrySessionStateAfterLogout(']
  ];
  for (const [file, startMarker, endMarker] of cases) {
    const source = read(file);
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, startMarker + ' target function must exist');
    const body = source.slice(start, end);
    assert.match(body, /beginButtonLoadingState\(/, startMarker + ' must use shared helper');
    assert.match(body, /restoreButtonState\(\)/, startMarker + ' must restore through helper');
    assert.doesNotMatch(body, /button\.disabled\s*=\s*(true|false)/,
      startMarker + ' must not duplicate button disabled-state handling');
  }
});


test('term exam refresh action reuses the shared button loading state helper', () => {
  const source = read('app-term-exams.js');
  const start = source.indexOf('async () => {', source.indexOf('termExamRefreshButton'));
  const end = source.indexOf('});', start);
  assert.ok(start >= 0 && end > start, 'term exam refresh handler must exist');
  const body = source.slice(start, end);
  assert.match(body, /beginButtonLoadingState\(/, 'refresh handler must use shared helper');
  assert.match(body, /restoreButtonState\(\)/, 'refresh handler must restore through helper');
  assert.doesNotMatch(body, /button\.disabled\s*=\s*(true|false)/,
    'refresh handler must not duplicate disabled-state handling');
});


test('guardian account create, reset, and delete actions reuse shared button loading state', () => {
  const source = read('app-guardians.js');
  const cases = [
    ['async function createParentAccount(', 'async function saveGuardianBinding(', '建立中……', '建立家長帳號'],
    ['async function resetParentPassword(', 'async function deleteParentAccount(', '重設中…', '重設密碼'],
    ['async function deleteParentAccount(', '\n}', '刪除中…', '刪除帳號']
  ];

  for (const [startMarker, endMarker, loadingText, fallbackText] of cases) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, startMarker + ' target function must exist');
    const body = source.slice(start, end);
    assert.match(body, /beginButtonLoadingState\(/, startMarker + ' must use shared helper');
    assert.match(body, /restoreButtonState\(\)/, startMarker + ' must restore through helper');
    assert.doesNotMatch(body, /button\.disabled\s*=\s*(true|false)|currentButton\.disabled\s*=\s*(true|false)/,
      startMarker + ' must not duplicate disabled-state handling');
    assert.ok(body.includes(loadingText), startMarker + ' must preserve its loading label');
    assert.ok(body.includes(fallbackText), startMarker + ' must preserve its fallback label');
  }
});


test('teacher account creation and overview score edit reuse shared button loading state', () => {
  const cases = [
    ['app-teachers.js', 'async function createTeacherAccount(', 'async function manageTeacherAccount(', '建立中……', '建立教師帳號'],
    ['app-overview.js', 'const restoreButtonState = beginButtonLoadingState(saveButton', '// 7-2. 刪除單筆成績', '儲存中……', '新增成績']
  ];
  for (const [file, startMarker, endMarker, loadingText, fallbackText] of cases) {
    const source = read(file);
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, file + ' target action must exist');
    const body = source.slice(start, end);
    assert.match(body, /beginButtonLoadingState\(/, file + ' must use shared helper');
    assert.match(body, /restoreButtonState\(\)/, file + ' must restore through helper');
    assert.doesNotMatch(body, /(?:button|saveButton|currentButton)\.disabled\s*=\s*(?:true|false)/,
      file + ' must not duplicate disabled-state handling');
    assert.ok(body.includes(loadingText), file + ' must preserve loading label');
    assert.ok(body.includes(fallbackText), file + ' must preserve fallback label');
  }
});


test('alumni mock score deletion reuses the shared button loading state helper', () => {
  const source = read('app-alumni-mock.js');
  const start = source.indexOf('const deleteButton = event.target.closest("[data-alumni-delete]");');
  const end = source.indexOf('\\n  });\\n\\n  updateTotalPreview();', start);
  assert.ok(start >= 0 && end > start, 'alumni delete handler must exist');
  const body = source.slice(start, end);
  assert.match(body, /beginButtonLoadingState\\(/, 'alumni delete handler must use shared helper');
  assert.match(body, /restoreButtonState\\(\\)/, 'alumni delete handler must restore through helper');
  assert.doesNotMatch(body, /deleteButton\\.disabled\\s*=\\s*(?:true|false)/,
    'alumni delete handler must not duplicate disabled-state handling');
  assert.ok(body.includes('刪除中……'), 'alumni delete handler must preserve loading label');
  assert.ok(body.includes('"刪除"'), 'alumni delete handler must preserve fallback label');
});
