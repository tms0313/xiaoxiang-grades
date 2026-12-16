const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const start = source.indexOf('async function handleLogout(options)');
const end = source.indexOf('\n}', start);
assert.ok(start >= 0 && end > start, 'handleLogout must exist');
const body = source.slice(start, end + 2);

test('logout persists inactive status before sign-out and checks Supabase returned errors', () => {
  const markInactiveIndex = body.indexOf('await markActivitySessionInactive();');
  const signOutIndex = body.indexOf('await db.auth.signOut(signOutOptions)');
  const errorCheckIndex = body.indexOf('if (result && result.error) throw result.error;');
  const catchIndex = body.indexOf('} catch (error) {');
  const resetIndex = body.indexOf('resetSessionStateAfterLogout()');

  assert.ok(markInactiveIndex >= 0);
  assert.ok(signOutIndex > markInactiveIndex);
  assert.ok(errorCheckIndex > signOutIndex);
  assert.ok(catchIndex > errorCheckIndex);
  assert.ok(resetIndex > catchIndex);
});

test('failed logout restores activity tracking and returns without clearing session state', () => {
  const catchIndex = body.indexOf('} catch (error) {');
  const resumeIndex = body.indexOf('registerUserActivity();', catchIndex);
  const recordActiveIndex = body.indexOf('recordCurrentSessionActivity(true);', catchIndex);
  const returnIndex = body.indexOf('return false;', catchIndex);
  const resetIndex = body.indexOf('resetSessionStateAfterLogout()', catchIndex);
  const loginIndex = body.indexOf('loginPage()', catchIndex);

  assert.ok(resumeIndex > catchIndex);
  assert.ok(recordActiveIndex > resumeIndex);
  assert.ok(body.indexOf('登出失敗：', catchIndex) > catchIndex);
  assert.ok(returnIndex > recordActiveIndex);
  assert.ok(resetIndex > returnIndex);
  assert.ok(loginIndex > returnIndex);
});


test("manual logout defaults to the current browser session only", () => {
  assert.match(body, /const signOutOptions = \{ scope: options && options\.scope \? options\.scope : "local" \};/);
});
