const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const helperStart = source.indexOf('async function signOutAfterProfileAccessFailure(');
const helperEnd = source.indexOf('\n}', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'safe profile sign-out helper must exist');
const helper = source.slice(helperStart, helperEnd + 2);
const profileStart = source.indexOf('async function loadCurrentProfile()');
const profileEnd = source.indexOf('\n}', profileStart);
const profile = source.slice(profileStart, profileEnd + 2);

test('forced sign-out catches rejected requests and Supabase errors', () => {
  assert.match(helper, /try\s*\{[\s\S]*await db\.auth\.signOut\(\{\s*scope:\s*"local"\s*\}\)/);
  assert.match(helper, /if \(result && result\.error\) throw result\.error/);
  assert.match(helper, /catch \(error\)/);
  assert.match(helper, /安全登出失敗：/);
  assert.match(helper, /return false/);
});

test('profile validation routes missing and unauthorized profiles through safe sign-out', () => {
  assert.match(profile, /await signOutAfterProfileAccessFailure\("找不到使用者資料，請聯絡管理員。"/);
  assert.match(profile, /await signOutAfterProfileAccessFailure\("此帳號沒有系統使用權限。"/);
  assert.doesNotMatch(profile, /await db\.auth\.signOut\(\)/);
});
