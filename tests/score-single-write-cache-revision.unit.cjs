const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');

function getFunction(name, nextName) {
  const start = source.indexOf(`async function ${name}(`);
  const end = source.indexOf(`\nasync function ${nextName}(`, start + 1);
  assert.ok(start >= 0, `${name} must exist`);
  assert.ok(end > start, `${nextName} must follow ${name}`);
  return source.slice(start, end);
}

test('existing weekly score update advances the cache revision before and after the write', () => {
  const handler = getFunction('saveExistingWeeklyScore', 'saveBulkScores');
  const preWrite = handler.indexOf('markScoresCacheChanged();');
  const write = handler.indexOf('await db.from("scores").update({');
  const sessionGuard = handler.indexOf('isCurrentAppSession(sessionGeneration, sessionUserId)');
  const postWrite = handler.indexOf('markScoresCacheChanged();', preWrite + 1);
  const cacheMutation = handler.indexOf('Object.assign(item, result.data)');

  assert.ok(preWrite >= 0 && preWrite < write);
  assert.ok(sessionGuard > write && sessionGuard < postWrite);
  assert.ok(postWrite < cacheMutation);
});

test('batch weekly score insert or overwrite advances the cache revision before and after writes', () => {
  const start = source.indexOf('async function saveBulkScores(');
  const end = source.indexOf('\nfunction resetBulkScoreEntrySessionStateAfterLogout', start);
  assert.ok(start >= 0, 'saveBulkScores must exist');
  assert.ok(end > start, 'bulk score save handler must end before session reset helpers');
  const handler = source.slice(start, end);
  const preWrite = handler.indexOf('markScoresCacheChanged();');
  const write = handler.indexOf('Promise.all(batch.map');
  const sessionGuard = handler.indexOf('isCurrentAppSession(sessionGeneration, sessionUserId)', write);
  const postWrite = handler.indexOf('if (batchSaved) markScoresCacheChanged();');
  const refresh = handler.indexOf('await refreshScoreCacheForScope(examId, subject, scope)', postWrite + 1);

  assert.ok(preWrite >= 0 && preWrite < write);
  assert.ok(sessionGuard > write && sessionGuard < postWrite);
  assert.ok(postWrite < refresh);
  assert.doesNotMatch(source, /saveSingleBulkScoreRow|data-save-bulk-row/);
});
