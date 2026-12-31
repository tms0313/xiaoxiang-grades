const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const entry = fs.readFileSync(path.join(root, 'app-score-entry.js'), 'utf8');
const bulk = fs.readFileSync(path.join(root, 'app-score-entry-bulk.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261207075506_create_weekly_score_entries.sql'), 'utf8');

test('weekly score entry UI exposes separate pre-registration, score save, and completion actions', () => {
  assert.match(entry, /id='saveWeeklyScoreEntryButton'>預先儲存考試範圍/);
  assert.match(entry, /id='saveBulkScoresButton'>儲存已填寫的成績/);
  assert.match(entry, /id='completeWeeklyScoreEntryButton'>完成登錄/);
  assert.match(entry, /id='weeklyScoreEntryStatus'/);
  assert.match(entry, /id='savedWeeklyScoreScope'/);
});

test('saved scopes are queried by exam, class and subject and remain separate from the new-scope input', () => {
  const start = bulk.indexOf('async function loadWeeklyScoreEntryScopes()');
  const end = bulk.indexOf('async function loadWeeklyScoreEntryStatus()', start);
  assert.ok(start >= 0 && end > start, 'saved-scope loader must exist');
  const loader = bulk.slice(start, end);
  assert.match(loader, /\.eq\("exam_id", condition\.exam_id\)/);
  assert.match(loader, /\.eq\("class_name", condition\.class_name\)/);
  assert.match(loader, /\.eq\("subject", condition\.subject\)/);
  assert.match(loader, /\.order\("scope"/);
  assert.match(loader, /weeklyScoreEntryScopesRequestId/);
  assert.match(bulk, /id !== "scoreScope"\) loadWeeklyScoreEntryScopes\(\)/);
  assert.match(bulk, /savedWeeklyScoreScope.*addEventListener\("change"/);
  assert.match(bulk, /\$\("scoreScope"\)\.value = ""/);
  const saveStart = bulk.indexOf('async function saveWeeklyScoreEntryScope()');
  const saveEnd = bulk.indexOf('async function completeWeeklyScoreEntry()', saveStart);
  assert.match(bulk.slice(saveStart, saveEnd), /await loadWeeklyScoreEntryScopes\(\)/);
});
test('pre-registration persists scope metadata without inserting placeholder scores', () => {
  const start = bulk.indexOf('async function saveWeeklyScoreEntryScope()');
  const end = bulk.indexOf('async function completeWeeklyScoreEntry()', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  assert.match(handler, /db\.from\("weekly_score_entries"\)\.upsert/);
  assert.match(handler, /status: existing\.data \? existing\.data\.status : "draft"/);
  assert.match(handler, /onConflict: "exam_id,class_name,subject,scope"/);
  assert.doesNotMatch(handler, /db\.from\("scores"\)\.(insert|upsert)/);
  assert.match(handler, /尚未建立任何學生分數/);
});

test('completion requires a saved entry and validates every active subject student', () => {
  const start = bulk.indexOf('async function completeWeeklyScoreEntry()');
  const end = bulk.indexOf('function initializeWeeklyScoreEntryPanels()', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  assert.match(handler, /請先按「預先儲存考試範圍」/);
  assert.match(handler, /getSortedWeeklyScoreEntryStudents/);
  assert.match(handler, /db\.from\("scores"\)/);
  const helperStart = bulk.indexOf('function getWeeklyScoreEntryCompletionState(');
  const helperEnd = bulk.indexOf('\n}', helperStart) + 2;
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'shared completion helper must exist');
  const completionHelper = bulk.slice(helperStart, helperEnd);
  assert.match(completionHelper, /item\.grade_level === "請假"/);
  assert.match(handler, /getWeeklyScoreEntryCompletionState\(students, scoreResult\.data, condition\)/);
  assert.match(handler, /status: "completed"/);
  assert.match(handler, /尚有 .* 位學生未完成成績或請假登記/);
});

test('weekly score entry metadata table is protected by RLS and teacher assignment scope', () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /grant select, insert, update, delete on public\.weekly_score_entries to authenticated/i);
  assert.match(migration, /public\.is_admin\(\)/);
  assert.match(migration, /public\.teacher_assignments ta/);
  assert.match(migration, /ta\.class_name = weekly_score_entries\.class_name/);
  assert.match(migration, /ta\.subject = weekly_score_entries\.subject/);
  assert.match(migration, /unique \(exam_id, class_name, subject, scope\)/);
});

test('all application assets use the version declared by index.html', () => {
  const declaredVersion = html.match(/<meta\s+name=["']asset-version["']\s+content=["']([^"']+)["']/i);
  assert.ok(declaredVersion, 'index.html must declare the current asset version');
  const versions = [...html.matchAll(/(?:src|href)=["'][^"']+\?v=([^"']+)["']/g)].map(match => match[1]);
  assert.ok(versions.length > 10);
  assert.ok(versions.every(version => version === declaredVersion[1]));
});

test('existing weekly scores are independent of the new-entry scope field', () => {
  const refreshStart = bulk.indexOf('function getWeeklyScoreEntryRefreshTargets(controlId)');
  const refreshEnd = bulk.indexOf('function ', refreshStart + 10);
  assert.ok(refreshStart >= 0 && refreshEnd > refreshStart);
  const refresh = bulk.slice(refreshStart, refreshEnd);
  assert.ok(refresh.includes('controlId === "scoreScope"'));
  assert.ok(refresh.includes('"existing", "bulk"'));
  const existingStart = bulk.indexOf('function renderExistingWeeklyScores()');
  const existingEnd = bulk.indexOf('async function saveExistingWeeklyScore(', existingStart);
  assert.ok(existingStart >= 0 && existingEnd > existingStart);
  const renderer = bulk.slice(existingStart, existingEnd);
  assert.ok(renderer.includes('!examId') && renderer.includes('!className') && renderer.includes('!subject'));
  assert.doesNotMatch(renderer, /scoreScope/);
  assert.ok(renderer.includes('rows.length'));
});

test('new score entry still requires a non-empty scope', () => {
  const start = bulk.indexOf('function renderBulkScoreEntryRows()');
  const end = bulk.indexOf('function renderExistingWeeklyScores()', start);
  const renderer = bulk.slice(start, end);
  assert.ok(renderer.includes("!getActiveWeeklyScoreScope()"));
  assert.match(renderer, /請先選擇考試週期、班級、科目，並填寫考試範圍/);
});

test('saved scope selection clears the manual new-scope input and remains the active scope', () => {
  const conditionStart = bulk.indexOf('function getWeeklyScoreEntryCondition()');
  const conditionEnd = bulk.indexOf('function getWeeklyScoreEntryStatusLabel()', conditionStart);
  const condition = bulk.slice(conditionStart, conditionEnd);
  assert.match(condition, /getActiveWeeklyScoreScope\(\)/);
  const initStart = bulk.indexOf('function initializeWeeklyScoreEntryPanels()');
  const initEnd = bulk.indexOf('function getBulkScoreCondition()', initStart);
  const init = bulk.slice(initStart, initEnd);
  assert.match(init, /savedWeeklyScoreScope.*addEventListener\("change"/);
  assert.match(init, /\$\("scoreScope"\)\.value = ""/);
  assert.match(init, /savedSelect\.value = ""/);
  assert.match(init, /\$\("scoreScope"\)\.dispatchEvent/);
  const bulkConditionStart = bulk.indexOf('function getBulkScoreCondition()');
  const bulkConditionEnd = bulk.indexOf('function readBulkScoreDraft()', bulkConditionStart);
  assert.match(bulk.slice(bulkConditionStart, bulkConditionEnd), /getActiveWeeklyScoreScope\(\)/);
});


test('successful completion clears only the active scope inputs and its local draft while preserving saved scope metadata', () => {
  const completionStart = bulk.indexOf('async function completeWeeklyScoreEntry()');
  const completionEnd = bulk.indexOf('function initializeWeeklyScoreEntryPanels()', completionStart);
  const completion = bulk.slice(completionStart, completionEnd);
  assert.match(completion, /status: "completed"/);
  assert.match(completion, /resetWeeklyScoreEntryScopeInputsAfterCompletion\(condition\)/);
  assert.ok(completion.indexOf('status: "completed"') < completion.indexOf('resetWeeklyScoreEntryScopeInputsAfterCompletion(condition)'));
  assert.match(bulk, /savedScopeSelect\.value = ""/);
  assert.match(bulk, /newScopeInput\.value = ""/);
  assert.match(bulk, /renderBulkScoreEntryRows\(\)/);
  assert.match(bulk, /localStorage\.removeItem\(BULK_SCORE_DRAFT_KEY\)/);
  assert.match(bulk, /String\(saved\.scope \|\| ""\) === String\(condition\.scope \|\| ""\)/);
  assert.doesNotMatch(bulk.slice(bulk.indexOf('function resetWeeklyScoreEntryScopeInputsAfterCompletion'), completionStart), /db\.from\("weekly_score_entries"\).*delete/s);
});


test('weekly score status loading invalidates stale scope requests and guards the active session', () => {
  const start = bulk.indexOf('async function loadWeeklyScoreEntryStatus()');
  const end = bulk.indexOf('async function setWeeklyScoreEntryStatus(', start);
  assert.ok(start >= 0 && end > start, 'status loader must exist');
  const loader = bulk.slice(start, end);
  assert.match(loader, /const requestId = \+\+weeklyScoreEntryStatusRequestId/);
  assert.ok(loader.indexOf('const requestId = ++weeklyScoreEntryStatusRequestId;') <
    loader.indexOf('if (!condition.exam_id'));
  assert.match(loader, /sessionGeneration = appSessionGeneration/);
  assert.match(loader, /isCurrentAppSession\(sessionGeneration, sessionUserId\)/);
  assert.match(loader, /catch \(error\)/);
  assert.match(loader, /target.dataset.entryStatus = ""/);
});


test('weekly score status writes stop after the login session changes', () => {
  const start = bulk.indexOf('async function setWeeklyScoreEntryStatus(');
  const end = bulk.indexOf('async function saveWeeklyScoreEntryScope(', start);
  assert.ok(start >= 0 && end > start, 'status writer must exist');
  const writer = bulk.slice(start, end);
  const sessionCapture = writer.indexOf('const sessionGeneration = appSessionGeneration');
  const userCapture = writer.indexOf('const sessionUserId = currentUser && currentUser.id');
  const lookup = writer.indexOf('await db.from("weekly_score_entries").select("id")');
  const firstGuard = writer.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;');
  const write = writer.indexOf('await db.from("weekly_score_entries").update(payload)');
  const secondGuard = writer.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', firstGuard + 1);
  const insert = writer.indexOf('await db.from("weekly_score_entries").insert({');
  assert.ok(sessionCapture >= 0 && userCapture > sessionCapture && userCapture < lookup);
  assert.ok(lookup >= 0 && firstGuard > lookup && firstGuard < write);
  assert.ok(write >= 0 && secondGuard > write);
  assert.ok(insert >= 0 && secondGuard > insert);
  assert.match(writer, /target && isCurrentAppSession\(sessionGeneration, sessionUserId\)/);
});

test('bulk save refreshes the missing-score list after partial success and preserves failed drafts', () => {
  const start = bulk.indexOf('async function saveBulkScores()');
  const end = bulk.indexOf('function resetBulkScoreEntrySessionStateAfterLogout()', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  assert.match(handler, /scoreCacheRefreshSucceeded = true/);
  assert.match(handler, /if \(entries\.length\) \{[\s\S]*?await refreshScoreCacheForScope\(examId, subject, scope\)/);
  assert.match(handler, /if \(scoreCacheRefreshSucceeded\) \{\s*renderExistingWeeklyScores\(\);\s*renderBulkScoreEntryRows\(\);/);
  assert.match(handler, /if \(!isCurrentAppSession\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(handler, /await setWeeklyScoreEntryStatus\("in_progress"\)[\s\S]*?if \(!isCurrentAppSession\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(handler, /失敗項目可修正後重新儲存/);
});


test('weekly score status reconciliation checks the initiating session around reads and writes', () => {
  const start = bulk.indexOf('async function reconcileWeeklyScoreEntryStatus(');
  const end = bulk.indexOf('function getWeeklyScoreEntryStatusLabel(', start);
  assert.ok(start >= 0 && end > start);
  const helper = bulk.slice(start, end);
  const capture = helper.indexOf('const sessionGeneration = appSessionGeneration;');
  const read = helper.indexOf('await db.from("scores")');
  const afterRead = helper.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;', read);
  const write = helper.indexOf('await db.from("weekly_score_entries").update({');
  const beforeWrite = helper.lastIndexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;', write);
  const afterWrite = helper.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;', write);
  assert.ok(capture >= 0 && capture < read);
  assert.ok(afterRead > read && afterRead < write);
  assert.ok(beforeWrite > read && beforeWrite < write);
  assert.ok(afterWrite > write);
});

test('weekly score scope pre-registration stops after a stale lookup and after refreshing scopes', () => {
  const start = bulk.indexOf('async function saveWeeklyScoreEntryScope()');
  const end = bulk.indexOf('function clearCompletedWeeklyScoreEntryDraft(', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  const lookup = handler.indexOf('await db.from("weekly_score_entries").select("status")');
  const guardBeforeWrite = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', lookup);
  const write = handler.indexOf('await db.from("weekly_score_entries").upsert({');
  const refresh = handler.indexOf('await loadWeeklyScoreEntryScopes();');
  const guardAfterRefresh = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', refresh);
  const domUpdate = handler.indexOf('const savedScopeSelect = $("savedWeeklyScoreScope");');
  assert.ok(guardBeforeWrite > lookup && guardBeforeWrite < write);
  assert.ok(guardAfterRefresh > refresh && guardAfterRefresh < domUpdate);
});

test('weekly score completion checks the session after every read and before status mutation', () => {
  const start = bulk.indexOf('async function completeWeeklyScoreEntry()');
  const end = bulk.indexOf('function initializeWeeklyScoreEntryPanels()', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  const entryRead = handler.indexOf('await db.from("weekly_score_entries").select("id,status")');
  const firstGuard = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', entryRead);
  const scoreRead = handler.indexOf('await db.from("scores")');
  const secondGuard = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', firstGuard + 1);
  const update = handler.indexOf('await db.from("weekly_score_entries").update({');
  const thirdGuard = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', secondGuard + 1);
  assert.ok(firstGuard > entryRead && firstGuard < scoreRead);
  assert.ok(secondGuard > scoreRead && secondGuard < update);
  assert.ok(thirdGuard > secondGuard && thirdGuard < update);
});

test('bulk score saving rechecks the active session after overwrite confirmation and before each batch', () => {
  const start = bulk.indexOf('async function saveBulkScores()');
  const end = bulk.indexOf('function resetBulkScoreEntrySessionStateAfterLogout()', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  const confirm = handler.indexOf('if (duplicates.length && !confirm(');
  const afterConfirm = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', confirm);
  const loop = handler.indexOf('for (let start = 0; start < entries.length; start += batchSize)');
  const beforeBatch = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', loop);
  const write = handler.indexOf('Promise.all(batch.map');
  assert.ok(afterConfirm > confirm && afterConfirm < loop);
  assert.ok(beforeBatch > loop && beforeBatch < write);
});

test('single existing-score save does not report success after the session changes during status refresh', () => {
  const start = bulk.indexOf('async function saveExistingWeeklyScore(');
  const end = bulk.indexOf('async function refreshScoreCacheForScope(', start);
  assert.ok(start >= 0 && end > start);
  const handler = bulk.slice(start, end);
  const refresh = handler.indexOf('await loadWeeklyScoreEntryStatus();');
  const guard = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', refresh);
  const success = handler.indexOf('成績已更新', refresh);
  assert.ok(guard > refresh && guard < success);
});


test('weekly score completion and single-score writes require an active authenticated session before starting', () => {
  const completionStart = bulk.indexOf('async function completeWeeklyScoreEntry()');
  const completionEnd = bulk.indexOf('function initializeWeeklyScoreEntryPanels()', completionStart);
  const completion = bulk.slice(completionStart, completionEnd);
  const completionCapture = completion.indexOf('const sessionUserId = currentUser && currentUser.id;');
  const completionGuard = completion.indexOf('if (!sessionUserId) return;', completionCapture);
  const loading = completion.indexOf('beginButtonLoadingState(button, "確認中…"');
  assert.ok(completionGuard > completionCapture && completionGuard < loading);

  const saveStart = bulk.indexOf('async function saveExistingWeeklyScore(');
  const saveEnd = bulk.indexOf('async function refreshScoreCacheForScope(', saveStart);
  const save = bulk.slice(saveStart, saveEnd);
  const saveCapture = save.indexOf('const sessionUserId = currentUser && currentUser.id;');
  const saveGuard = save.indexOf('if (!sessionUserId) return;', saveCapture);
  const disable = save.indexOf('button.disabled = true;');
  assert.ok(saveGuard > saveCapture && saveGuard < disable);
});
