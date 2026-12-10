const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const overviewSource = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const bulkSource = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');

function loadGuard() {
  const start = overviewSource.indexOf('function shouldApplyOverviewScoreRefresh(');
  const end = overviewSource.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'score refresh guard must exist');
  const sandbox = {};
  vm.runInNewContext(
    overviewSource.slice(start, end) + '\nglobalThis.api = { shouldApplyOverviewScoreRefresh };',
    sandbox
  );
  return sandbox.api.shouldApplyOverviewScoreRefresh;
}

const shouldApplyOverviewScoreRefresh = loadGuard();

test('score refresh may apply when no score-cache mutation occurred during the request', () => {
  assert.equal(shouldApplyOverviewScoreRefresh(7, 7), true);
});

test('score refresh rejects an old result after a score-cache mutation', () => {
  assert.equal(shouldApplyOverviewScoreRefresh(8, 7), false);
});

test('score refresh rejects an old result after multiple mutations or a reload/reset', () => {
  assert.equal(shouldApplyOverviewScoreRefresh(12, 7), false);
  assert.equal(shouldApplyOverviewScoreRefresh(1, 0), false);
});

test('refresh captures the score revision before awaiting and guards the score assignment', () => {
  const start = overviewSource.indexOf('async function refreshOverviewData(');
  const end = overviewSource.indexOf('\n}', start) + 2;
  const handler = overviewSource.slice(start, end);
  const capture = handler.indexOf('const scoresRevisionAtRequestStart = scoresCacheRevision');
  const awaitRequests = handler.indexOf('const results = await Promise.all');
  const guard = handler.indexOf('shouldApplyOverviewScoreRefresh(');
  const assignment = handler.indexOf('scoresCache = nextScores');

  assert.ok(capture >= 0 && capture < awaitRequests);
  assert.ok(guard > awaitRequests);
  assert.ok(assignment > guard);
  assert.match(handler, /if \(scoresChanged\)\s*\{\s*scoresCache = nextScores;/);
});

test('central cache rebuild and local upsert/remove operations advance the revision', () => {
  assert.match(appSource, /let scoresCacheRevision = 0/);
  assert.match(appSource, /function markScoresCacheChanged\(\)\s*\{\s*scoresCacheRevision \+= 1;/);
  assert.match(appSource, /function rebuildScoresByIdCache\(\)\s*\{\s*markScoresCacheChanged\(\);/);
  const upsertStart = appSource.indexOf('function upsertScoreToLocalCache(');
  const upsertEnd = appSource.indexOf('\n}', upsertStart) + 2;
  assert.match(appSource.slice(upsertStart, upsertEnd), /markScoresCacheChanged\(\);/);
  const removeStart = appSource.indexOf('function removeScoreFromLocalCache(');
  const removeEnd = appSource.indexOf('\n}', removeStart) + 2;
  assert.match(appSource.slice(removeStart, removeEnd), /markScoresCacheChanged\(\);/);
});

test('in-place score edit and bulk score save advance the revision', () => {
  assert.match(overviewSource, /Object\.assign\(score, result\.data\);\s*markScoresCacheChanged\(\);/);
  const start = bulkSource.indexOf('async function saveBulkScores() {');
  const end = bulkSource.indexOf('\nfunction resetBulkScoreEntrySessionStateAfterLogout', start);
  assert.ok(start >= 0 && end > start, 'bulk score save handler must exist');
  const handler = bulkSource.slice(start, end);
  assert.match(handler, /markScoresCacheChanged\(\);[\s\S]*?Promise\.all\(batch\.map/);
  assert.match(handler, /if \(batchSaved\) markScoresCacheChanged\(\);/);
  assert.doesNotMatch(bulkSource, /saveSingleBulkScoreRow|data-save-bulk-row/);
});

test('bulk scope refresh and existing-score edit rebuild the indexes after mutation', () => {
  const refreshStart = bulkSource.indexOf('async function refreshScoreCacheForScope(');
  const refreshEnd = bulkSource.indexOf('\n}', refreshStart) + 2;
  assert.match(bulkSource.slice(refreshStart, refreshEnd), /scoresCache\.length = retainedCount;[\s\S]*?scoresCache\.push\(item\);[\s\S]*?rebuildScoresByIdCache\(\);/);
  const editStart = bulkSource.indexOf('async function saveExistingWeeklyScore(');
  const editEnd = bulkSource.indexOf('\n}', editStart) + 2;
  assert.match(bulkSource.slice(editStart, editEnd), /Object\.assign\(item, result\.data\);[\s\S]*?rebuildScoresByIdCache\(\);/);
});
