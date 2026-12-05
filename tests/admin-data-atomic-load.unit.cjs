const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-data.js'), 'utf8');
const start = source.indexOf('async function loadAdminData()');
const end = source.indexOf('\n}', start);
assert.ok(start >= 0 && end > start, 'loadAdminData must exist');
const body = source.slice(start, end + 2);

test('admin dashboard loads all required datasets before mutating shared caches', () => {
  const requestStart = body.indexOf('const results = await Promise.all([');
  const requestEnd = body.indexOf('\n  ]);', requestStart);
  const firstCacheWrite = body.indexOf('studentsCache = results[0].data || [];');
  const errorValidation = body.indexOf('for (let i = 0; i < results.length; i++)');

  assert.ok(requestStart >= 0, 'admin datasets must be requested as a single batch');
  assert.ok(requestEnd > requestStart, 'all parallel requests must settle before proceeding');
  assert.ok(errorValidation > requestEnd, 'all query errors must be checked after requests settle');
  assert.ok(firstCacheWrite > errorValidation, 'shared caches must not be mutated before validation');
});

test('admin dashboard rejects any failed dataset before writing any shared cache', () => {
  const errorValidation = body.indexOf('for (let i = 0; i < results.length; i++)');
  const firstCacheWrite = body.indexOf('studentsCache = results[0].data || [];');
  const loop = body.slice(errorValidation, firstCacheWrite);

  assert.match(loop, /if \(results\[i\]\.error\)/);
  assert.match(loop, /throw new Error\(names\[i\] \+ "讀取失敗："/);
  assert.ok(firstCacheWrite > errorValidation);
});

test('admin dashboard discards results after logout or account replacement', () => {
  const userCapture = body.indexOf('const sessionUserId = currentUser && currentUser.id;');
  const sessionGuard = body.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;');
  const firstCacheWrite = body.indexOf('studentsCache = results[0].data || [];');

  assert.ok(userCapture >= 0, 'admin load must capture the initiating account');
  assert.ok(sessionGuard > userCapture, 'admin load must verify the initiating account is still active');
  assert.ok(firstCacheWrite > sessionGuard, 'stale account results must be discarded before cache writes');
  assert.match(body, /if \(!isCurrentAppSession\(sessionGeneration, sessionUserId\)\) return;/g);
});
