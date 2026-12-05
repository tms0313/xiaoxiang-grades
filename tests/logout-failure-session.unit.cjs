const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const start = source.indexOf('async function handleLogout()');
const end = source.indexOf('\n}', start);
assert.ok(start >= 0 && end > start, 'handleLogout must exist');
const body = source.slice(start, end + 2);

test('logout checks Supabase returned errors before resetting the session', () => {
  const signOutIndex = body.indexOf('await db.auth.signOut()');
  const errorCheckIndex = body.indexOf('if (result && result.error) throw result.error;');
  const catchIndex = body.indexOf('} catch (error) {');
  const resetIndex = body.indexOf('resetSessionStateAfterLogout()');

  assert.ok(signOutIndex >= 0);
  assert.ok(errorCheckIndex > signOutIndex);
  assert.ok(catchIndex > errorCheckIndex);
  assert.ok(resetIndex > catchIndex);
});

test('failed logout reports an error and returns without clearing session state', () => {
  const catchIndex = body.indexOf('} catch (error) {');
  const returnIndex = body.indexOf('return;', catchIndex);
  const resetIndex = body.indexOf('resetSessionStateAfterLogout()', catchIndex);
  const loginIndex = body.indexOf('loginPage()', catchIndex);

  assert.ok(body.indexOf('登出失敗：', catchIndex) > catchIndex);
  assert.ok(returnIndex > catchIndex);
  assert.ok(resetIndex > returnIndex);
  assert.ok(loginIndex > returnIndex);
});
