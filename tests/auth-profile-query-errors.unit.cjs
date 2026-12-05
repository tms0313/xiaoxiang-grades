const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const start = source.indexOf('async function loadCurrentProfile()');
const end = source.indexOf('\n}', start);
assert.ok(start >= 0 && end > start, 'loadCurrentProfile must exist');
const body = source.slice(start, end + 2);

test('profile lookup catches rejected requests and displays a recoverable error', () => {
  const queryIndex = body.indexOf('result = await db');
  const catchIndex = body.indexOf('} catch (error) {', queryIndex);
  const messageIndex = body.indexOf('讀取使用者資料失敗：', catchIndex);
  const returnIndex = body.indexOf('return;', messageIndex);

  assert.ok(queryIndex >= 0, 'profile lookup must be awaited');
  assert.ok(catchIndex > queryIndex, 'rejected profile lookup must be caught');
  assert.ok(messageIndex > catchIndex, 'lookup failure must be shown to the user');
  assert.ok(returnIndex > messageIndex, 'failed lookup must stop profile processing');
});

test('profile lookup failure clears pending login event and ignores stale sessions', () => {
  const catchIndex = body.indexOf('} catch (error) {');
  const catchBody = body.slice(catchIndex, body.indexOf('\n  }', catchIndex));
  assert.match(catchBody, /sessionGeneration !== appSessionGeneration/);
  assert.match(catchBody, /pendingLoginEventUserId = ""/);
});
