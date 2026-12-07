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


test('partial batch success refreshes existing-score list but preserves bulk rows with failures', () => {
  const start = bulkSource.indexOf('async function saveBulkScores(');
  const end = bulkSource.indexOf('\nfunction resetBulkScoreEntrySessionStateAfterLogout', start);
  const handler = bulkSource.slice(start, end);
  const existingRefresh = handler.indexOf('if (saved) renderExistingWeeklyScores();');
  const bulkRefresh = handler.indexOf('if (!failures.length) renderBulkScoreEntryRows();');
  assert.ok(existingRefresh >= 0, 'successful rows must refresh the existing-score list');
  assert.ok(bulkRefresh > existingRefresh, 'bulk inputs must only rerender when no rows failed');
});

test('partial-save cache refresh rebuilds the duplicate index used by the next retry', () => {
  const refreshStart = bulkSource.indexOf('async function refreshScoreCacheForScope(');
  const refreshEnd = bulkSource.indexOf('\\n}', refreshStart) + 2;
  const refreshHandler = bulkSource.slice(refreshStart, refreshEnd);
  const mapRebuild = refreshHandler.indexOf('bulkEntryExistingScoresByStudent = new Map(');
  const contextUpdate = refreshHandler.indexOf('bulkEntryScoreContextKey = JSON.stringify([');
  const refreshedRows = refreshHandler.indexOf('const refreshedRows = result.data || [];');

  assert.ok(refreshedRows >= 0 && mapRebuild > refreshedRows);
  assert.ok(contextUpdate > mapRebuild);
  assert.match(refreshHandler, /refreshedRows\\.map\\(item => \\[String\\(item\\.student_id\\), item\\]\\)/);

  const saveStart = bulkSource.indexOf('async function saveBulkScores(');
  const saveEnd = bulkSource.indexOf('\\nfunction resetBulkScoreEntrySessionStateAfterLogout', saveStart);
  const saveHandler = bulkSource.slice(saveStart, saveEnd);
  assert.match(saveHandler, /bulkEntryScoreContextKey === currentScoreContextKey\\s*\\? bulkEntryExistingScoresByStudent/);
  assert.match(saveHandler, /const result = duplicate\\s*\\? await db\\.from\\("scores"\\)\\.update\\(entry\\.payload\\)/);
  assert.match(saveHandler, /: await db\\.from\\("scores"\\)\\.insert\\(entry\\.payload\\)/);
});
