const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const start = source.indexOf('async function initializeApp()');
const end = source.indexOf('\n}', start);
assert.ok(start >= 0 && end > start, 'initializeApp must exist');
const initializeApp = source.slice(start, end + 2);

test('auth sign-out listener is registered before session/profile initialization awaits', () => {
  const listenerIndex = initializeApp.indexOf('db.auth.onAuthStateChange');
  const sessionIndex = initializeApp.indexOf('await db.auth.getSession()');
  const profileIndex = initializeApp.indexOf('await loadCurrentProfile()');

  assert.ok(listenerIndex >= 0, 'auth state listener must be registered');
  assert.ok(sessionIndex > listenerIndex, 'listener must be registered before getSession');
  assert.ok(profileIndex > listenerIndex, 'listener must be registered before profile loading');
});

test('startup sign-out event resets session state and returns to login page', () => {
  const listenerIndex = initializeApp.indexOf('db.auth.onAuthStateChange');
  const signedOutIndex = initializeApp.indexOf('event === "SIGNED_OUT"', listenerIndex);
  const resetIndex = initializeApp.indexOf('resetSessionStateAfterLogout()', signedOutIndex);
  const loginIndex = initializeApp.indexOf('loginPage()', signedOutIndex);

  assert.ok(signedOutIndex > listenerIndex);
  assert.ok(resetIndex > signedOutIndex);
  assert.ok(loginIndex > resetIndex);
});
