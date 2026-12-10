const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-data.js'), 'utf8');
const bulkSource = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');

function loadRevisionGuard() {
  const start = appSource.indexOf('function isScoreCacheRevisionCurrent(');
  const end = appSource.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'shared revision guard must exist');
  const sandbox = {};
  vm.runInNewContext(
    'let scoresCacheRevision = 10;\n' +
    appSource.slice(start, end) +
    '\nglobalThis.api = { isScoreCacheRevisionCurrent, setRevision(value) { scoresCacheRevision = value; } };',
    sandbox
  );
  return sandbox.api;
}

const revisionGuard = loadRevisionGuard();

test('shared guard accepts unchanged revision and rejects a changed revision', () => {
  assert.equal(revisionGuard.isScoreCacheRevisionCurrent(10), true);
  revisionGuard.setRevision(11);
  assert.equal(revisionGuard.isScoreCacheRevisionCurrent(10), false);
});

test('admin load snapshots score revision before awaiting and conditionally applies fetched scores', () => {
  const start = adminSource.indexOf('async function loadAdminData(');
  const end = adminSource.indexOf('\n}', start) + 2;
  const handler = adminSource.slice(start, end);
  const capture = handler.indexOf('const scoreCacheRevisionAtStart = scoresCacheRevision');
  const awaitQueries = handler.indexOf('const results = await Promise.all');
  const guard = handler.indexOf('isScoreCacheRevisionCurrent(scoreCacheRevisionAtStart)');
  const assignment = handler.indexOf('scoresCache = results[3].data');

  assert.ok(capture >= 0 && capture < awaitQueries);
  assert.ok(guard > awaitQueries);
  assert.ok(assignment > guard);
  assert.match(handler, /if \(isScoreCacheRevisionCurrent\(scoreCacheRevisionAtStart\)\)\s*\{\s*scoresCache = results\[3\]\.data/);
});

test('scope refresh snapshots revision and rejects stale results before mutating scoresCache', () => {
  const start = bulkSource.indexOf('async function refreshScoreCacheForScope(');
  const end = bulkSource.indexOf('\n}', start) + 2;
  const handler = bulkSource.slice(start, end);
  const capture = handler.indexOf('const scoreCacheRevisionAtStart = scoresCacheRevision');
  const awaitQuery = handler.indexOf('const result = await db');
  const guard = handler.indexOf('isScoreCacheRevisionCurrent(scoreCacheRevisionAtStart)');
  const mutation = handler.indexOf('scoresCache[retainedCount] = item');

  assert.ok(capture >= 0 && capture < awaitQuery);
  assert.ok(guard > awaitQuery);
  assert.ok(mutation > guard);
  assert.match(handler, /if \(!isScoreCacheRevisionCurrent\(scoreCacheRevisionAtStart\)\)\s*\{[\s\S]*?bulkEntryScoreContextKey = "__stale__";[\s\S]*?throw new Error/);
});

test('confirmed successful batch writes advance revision before the final cache refresh', () => {
  const start = bulkSource.indexOf('async function saveBulkScores(');
  const end = bulkSource.indexOf('\n}', start) + 2;
  const handler = bulkSource.slice(start, end);
  const preWriteMark = handler.indexOf('markScoresCacheChanged();');
  const sendBatch = handler.indexOf('const results = await Promise.all(batch.map');
  const successCount = handler.indexOf('batchSaved += 1');
  const postWriteMark = handler.indexOf('if (batchSaved) markScoresCacheChanged()');
  const refresh = handler.lastIndexOf('await refreshScoreCacheForScope(examId, subject, scope)');

  assert.ok(preWriteMark >= 0 && preWriteMark < sendBatch);
  assert.ok(successCount > sendBatch && successCount < postWriteMark);
  assert.ok(postWriteMark > successCount && postWriteMark < refresh);
});

test('stale scope refresh invalidates the local duplicate index to force a fresh check', () => {
  const start = bulkSource.indexOf('async function refreshScoreCacheForScope(');
  const end = bulkSource.indexOf('\n}', start) + 2;
  const handler = bulkSource.slice(start, end);
  assert.match(handler, /bulkEntryExistingScoresByStudent = new Map\(\);\s*bulkEntryScoreContextKey = "__stale__";/);
});

test('admin score cache replacement rebuilds all indexes only when revision remains current', () => {
  const start = adminSource.indexOf('async function loadAdminData(');
  const end = adminSource.indexOf('\n}', start) + 2;
  const handler = adminSource.slice(start, end);
  const guardStart = handler.indexOf('if (isScoreCacheRevisionCurrent(scoreCacheRevisionAtStart))');
  const guardEnd = handler.indexOf('\n  }', guardStart) + 4;
  const guardedBlock = handler.slice(guardStart, guardEnd);
  assert.match(guardedBlock, /scoresCache = results\[3\]\.data/);
  assert.match(guardedBlock, /rebuildScoresByIdCache\(\)/);
  assert.match(guardedBlock, /invalidateAdminHighestPreviewCache\(\)/);
});


test('partial batch success refreshes missing rows only after cache confirmation and preserves failed drafts', () => {
  const start = bulkSource.indexOf('async function saveBulkScores(');
  const end = bulkSource.indexOf('\nfunction resetBulkScoreEntrySessionStateAfterLogout', start);
  const handler = bulkSource.slice(start, end);
  const refreshSuccess = handler.indexOf('scoreCacheRefreshSucceeded = true');
  const existingRefresh = handler.indexOf('if (scoreCacheRefreshSucceeded) {');
  const bulkRefresh = handler.indexOf('renderBulkScoreEntryRows();', existingRefresh);
  assert.ok(refreshSuccess >= 0, 'cache refresh success must be explicitly recorded');
  assert.ok(existingRefresh > refreshSuccess, 'score lists must refresh after cache confirmation');
  assert.ok(bulkRefresh > existingRefresh, 'missing-score rows must be reconciled after confirmed cache refresh');
  assert.match(handler, /失敗項目可修正後重新儲存/);
  assert.match(bulkSource, /function readBulkScoreDraft\(\)[\s\S]*?return Object\.keys\(condition\)\.every/);
});

test('partial-save cache refresh rebuilds the duplicate index used by the next retry', () => {
  const refreshStart = bulkSource.indexOf('async function refreshScoreCacheForScope(');
  const refreshedRows = bulkSource.indexOf('const refreshedRows = result.data || [];', refreshStart);
  const mapRebuild = bulkSource.indexOf('bulkEntryExistingScoresByStudent = new Map(', refreshedRows);
  const contextUpdate = bulkSource.indexOf('bulkEntryScoreContextKey = JSON.stringify([', mapRebuild);

  assert.ok(refreshStart >= 0 && refreshedRows > refreshStart);
  assert.ok(mapRebuild > refreshedRows);
  assert.ok(contextUpdate > mapRebuild);
  assert.match(bulkSource.slice(mapRebuild, contextUpdate), /refreshedRows\.map\(item => \[String\(item\.student_id\), item\]\)/);

  const saveStart = bulkSource.indexOf('async function saveBulkScores(');
  const saveHandler = bulkSource.slice(saveStart);
  assert.match(saveHandler, /bulkEntryScoreContextKey === currentScoreContextKey\s*\? bulkEntryExistingScoresByStudent/);
  assert.match(saveHandler, /const result = duplicate\s*\? await db\.from\("scores"\)\.update\(entry\.payload\)/);
  assert.match(saveHandler, /: await db\.from\("scores"\)\.insert\(entry\.payload\)/);
});


test('bulk save always reconciles remote scope after attempted writes, including all-error responses', () => {
  const start = bulkSource.indexOf('async function saveBulkScores(');
  const end = bulkSource.indexOf('\\nfunction resetBulkScoreEntrySessionStateAfterLogout', start);
  const handler = bulkSource.slice(start, end);
  assert.match(handler, /if \(entries\.length\) \{[\\s\\S]*?await refreshScoreCacheForScope\(examId, subject, scope\)/);
  assert.match(handler, /bulkEntryScoreContextKey = "__stale__";/);
  assert.match(handler, /if \(scoreCacheRefreshSucceeded\) \{\\s*renderExistingWeeklyScores\(\);\\s*renderBulkScoreEntryRows\(\);/);
  assert.match(handler, /即使所有請求都回報失敗，也可能是資料庫已寫入但回應在網路途中遺失/);
});
