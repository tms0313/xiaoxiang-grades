const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "app-auth.js"), "utf8");

function section(startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, startText + " must exist");
  return source.slice(start, end);
}

test("a persisted session on page initialization does not create a login event", () => {
  const initialize = section("async function initializeApp()", "\n}\n");
  assert.match(initialize, /await loadCurrentProfile\(\);/);
  assert.doesNotMatch(initialize, /recordSuccessfulLogin/);
});

test("only explicit password sign-in marks a login event as pending", () => {
  const handle = section("async function handleLogin(event)", "function resetSessionStateAfterLogout()");
  assert.match(handle, /db\.auth\.signInWithPassword\(loginCredentials\)/);
  assert.match(handle, /pendingLoginEventUserId = !isAutomatedAuditSession\(\) && currentUser && currentUser\.id/);
  assert.match(handle, /\? String\(currentUser\.id\)\s*: ""/);
  assert.match(handle, /catch \(error\) \{\s*pendingLoginEventUserId = ""/);
});

test("the event is written only after the same user's profile and role are validated", () => {
  const load = section("async function loadCurrentProfile()", "async function recordSuccessfulLogin(");
  assert.match(load, /!\["admin", "parent", "teacher"\]\.includes\(currentProfile\.role\)/);
  assert.match(load, /pendingLoginEventUserId === String\(profileUserId\)/);
  assert.match(load, /recordSuccessfulLogin\(profileUserId\)/);
  assert.match(load, /pendingLoginEventUserId = ""/);
});

test("login event inserts the captured user id, not mutable global session state", () => {
  const record = section("async function recordSuccessfulLogin(userId)", "function renderFirstLoginPasswordChange()");
  assert.match(record, /if \(!userId\) return/);
  assert.match(record, /insert\(\{ user_id: userId \}\)/);
  assert.doesNotMatch(record, /currentUser\.id/);
});

test("first-login password completion can finish the pending login record", () => {
  const load = section("async function loadCurrentProfile()", "async function recordSuccessfulLogin(");
  const save = section("async function saveTeacherFirstLoginPassword(event)", "async function changeOwnPassword()");
  assert.match(load, /must_change_password === true\) \{\s*const trackingReady = await startActivityTracking\(\);[\s\S]*?if \(!trackingReady\) \{[\s\S]*?return;\s*\}[\s\S]*?renderFirstLoginPasswordChange\(\);\s*return;/);
  assert.match(save, /await loadCurrentProfile\(\);/);
});

test("logout clears a pending login event", () => {
  const reset = section("function resetSessionStateAfterLogout()", "async function handleLogout(options)");
  assert.match(reset, /pendingLoginEventUserId = ""/);
});

test("all automated browser audits that sign in opt out of production login-event recording", () => {
  const auditMarkers = [
    "automation-audit",
    "automation-admin-tab-performance",
    "automation-visual-audit"
  ];
  const detector = source.slice(source.indexOf("function isAutomatedAuditSession()"), source.indexOf("// 只在使用者明確輸入帳密"));
  for (const marker of auditMarkers) {
    assert.match(detector, new RegExp('get\\("' + marker + '"\\) === "1"'));
  }

  const handle = section("async function handleLogin(event)", "function resetSessionStateAfterLogout()");
  assert.match(handle, /!isAutomatedAuditSession\(\) && currentUser && currentUser\.id/);

  for (const file of ["font-audit.spec.js", "font-audit-mobile.spec.js"]) {
    const auditSource = fs.readFileSync(path.join(__dirname, file), "utf8");
    assert.match(auditSource, /page\.goto\('\/\?automation-audit=1'\)/);
  }
  const performanceAudit = fs.readFileSync(path.join(__dirname, "admin-tab-performance.spec.js"), "utf8");
  assert.match(performanceAudit, /page\.goto\('\/\?automation-admin-tab-performance=1'\)/);

  const roleAudit = fs.readFileSync(path.join(__dirname, "visual-regression-roles.spec.js"), "utf8");
  assert.match(roleAudit, /page\.goto\('\/\?automation-visual-audit=1'\)/);
});


test("login audit history cannot be bulk-deleted from the admin UI or authenticated database role", () => {
  const adminAudit = fs.readFileSync(path.join(__dirname, "..", "app-admin-audit.js"), "utf8");
  assert.doesNotMatch(adminAudit, /clearLoginLogsButton|clearAllLoginLogs|清除全部登入紀錄/);
  const migration = fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", "20261215120000_make_login_events_append_only.sql"), "utf8");
  assert.match(migration, /drop policy if exists login_admin_delete on public\.login_events/i);
});
