const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const activity = fs.readFileSync(path.join(__dirname, "..", "app-activity.js"), "utf8");
const auth = fs.readFileSync(path.join(__dirname, "..", "app-auth.js"), "utf8");
const audit = fs.readFileSync(path.join(__dirname, "..", "app-admin-audit.js"), "utf8");
const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const idleMigration = fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", "20261215153000_enforce_role_idle_session_timeout.sql"), "utf8");
const shorterIdleMigration = fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", "20261215160000_shorten_role_idle_session_timeouts.sql"), "utf8");
const trackedSessionTimeoutMigration = fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", "20261215170000_remove_account_wide_idle_timeout_exemptions.sql"), "utf8");

test("activity is tracked per Supabase session rather than only per user", () => {
  assert.ok(activity.includes('db.rpc("record_session_activity_checked"'));
  assert.match(activity, /getActivitySessionId\(accessToken\)/);
  assert.doesNotMatch(activity, /from\("user_activity"\)\.upsert/);
});


test("protected pages require a positive database activity-write acknowledgement", () => {
  assert.ok(activity.includes('db.rpc("record_session_activity_checked"'));
  assert.ok(activity.includes("result.data !== true"));
  assert.ok(activity.includes("if (!activityRecorded) return false;"));
  assert.ok(auth.includes("if (!trackingReady) {")); assert.ok(auth.includes("signOutAfterProfileAccessFailure"));
  assert.match(auth, /無法確認登入活動紀錄/);
});

test("idle timeout follows the latest real activity and observes other tabs", () => {
  assert.ok(activity.includes("function registerUserActivity()"));
  assert.ok(activity.includes("saveStoredActivityTime(currentActivitySessionId, now)"));
  assert.ok(activity.includes("readStoredSessionStart(trackingSessionId)"));
  assert.ok(activity.includes("const latestStoredActivityAt = readStoredActivityTime(currentActivitySessionId)"));
  assert.ok(activity.includes("if (latestStoredActivityAt > lastUserActivityAt) lastUserActivityAt = latestStoredActivityAt"));
  assert.ok(activity.includes("Date.now() - lastUserActivityAt >= timeout"));
  assert.ok(activity.includes('handleLogout({ scope: "local", preserveActivityOnFailure: true })'));
  assert.ok(activity.includes("setInterval(checkIdleTimeout, ACTIVITY_CHECK_INTERVAL_MS)"));
});

test("logout marks the current session inactive and clears its heartbeat", () => {
  assert.match(activity, /async function stopActivityTracking\(skipDatabaseUpdate\)/);
  assert.match(activity, /is_active: false/);
  assert.match(activity, /clearInterval\(activityCheckTimer\)/);
  assert.match(auth, /async function handleLogout\(options\) \{[\s\S]*?await db\.auth\.signOut\(signOutOptions\)[\s\S]*?await stopActivityTracking\(true\);/);
  assert.ok(auth.indexOf("await markActivitySessionInactive();", auth.indexOf("async function handleLogout")) < auth.indexOf("await db.auth.signOut(signOutOptions)", auth.indexOf("async function handleLogout")));
  assert.ok(auth.includes("if (!(options && options.preserveActivityOnFailure)) {"));
  assert.match(auth, /return false;/);
  assert.match(auth, /return true;/);});

test("visual role audits do not create production login events", () => {
  assert.match(auth, /params\.get\("automation-audit"\) === "1"/);
  assert.match(auth, /params\.get\("automation-admin-tab-performance"\) === "1"/);
  assert.match(auth, /params\.get\("automation-visual-audit"\) === "1"/);
  assert.match(auth, /pendingLoginEventUserId = !isAutomatedAuditSession\(\)/);
  assert.match(auth, /if \(pendingLoginEventUserId === String\(profileUserId\)\) \{[\s\S]*?recordSuccessfulLogin\(profileUserId\)/);
});

test("manual login and restored sessions both initialize activity tracking", () => {
  assert.match(auth, /setActivitySession\(result\.data\.session, true\)/);
  assert.match(auth, /setActivitySession\(session\)/);
  assert.ok(auth.includes("const trackingReady = await startActivityTracking();")); assert.ok(auth.includes("await renderDashboard();"));
});

test("activity starts only after the user's profile role is validated", () => {
  const roleCheck = auth.indexOf('if (!["admin", "parent", "teacher"].includes(currentProfile.role))');
  const start = auth.indexOf("await startActivityTracking();", roleCheck);
  assert.ok(roleCheck >= 0 && start > roleCheck);
});

test("admin login records show only identity and login time", () => {
  assert.doesNotMatch(audit, /from\("user_activity"\)/);
  assert.doesNotMatch(audit, /last_activity_at/);
  assert.doesNotMatch(audit, /近期活動中|無近期活動|Session 狀態/);
  assert.match(audit, /<th>登入身分<\/th><th>登入時間<\/th>/);
  assert.doesNotMatch(audit, /<th>最近活動<\/th>|<th>Session 狀態<\/th>/);
});

test("activity module is loaded before the authentication module", () => {
  assert.ok(index.indexOf("app-activity.js") >= 0);
  assert.ok(index.indexOf("app-activity.js") < index.indexOf("app-auth.js"));
});

test("teacher and parent idle limits are one hour and thirty minutes; admins are exempt", () => {
  assert.match(activity, /role === "parent"\) return 30 \* 60 \* 1000/);
  assert.match(activity, /role === "teacher"\) return 60 \* 60 \* 1000/);
  assert.match(activity, /Date\.now\(\) - lastUserActivityAt >= timeout/);
  assert.match(activity, /return 0; \/\/ 管理員不套用閒置自動登出/);
});

test("stored activity and fixed session start survive page reload", () => {
  assert.ok(activity.includes("localStorage.getItem(getActivityStorageKey(sessionId))"));
  assert.ok(activity.includes("localStorage.setItem(getActivityStorageKey(sessionId), String(timestamp))"));
  assert.ok(activity.includes("lastUserActivityAt = storedActivityAt || sessionStartedAt"));
  assert.ok(activity.includes("readStoredSessionStart(sessionId)"));
  assert.ok(activity.includes("saveStoredSessionStart(currentActivitySessionId, now)"));
});

test("first-login password setup is also covered by idle logout", () => {
  assert.ok(auth.includes("await startActivityTracking();")); assert.ok(auth.includes("renderFirstLoginPasswordChange();"));
});

test("idle logout revokes only the current Supabase session", () => {
   assert.match(activity, /idleLogoutPending = true/);
  assert.match(activity, /系統正在撤銷本裝置的登入狀態/);
 assert.match(activity, /handleLogout\(\{ scope: "local", preserveActivityOnFailure: true \}\)/);
  assert.match(auth, /const signOutOptions = \{ scope: options && options\.scope \? options\.scope : "local" \}/);
  assert.match(auth, /db\.auth\.signOut\(signOutOptions\)/);
});

test("automated browser audits do not write user activity records", () => {
  assert.match(activity, /function shouldRecordActivitySession\(\)[\s\S]*?return typeof isAutomatedAuditSession !== "function" \|\| !isAutomatedAuditSession\(\)/);
  assert.ok(activity.includes("async function recordCurrentSessionActivity(isActive, activityTimestamp)")); assert.ok(activity.includes("result.data !== true"));
  assert.match(activity, /async function markActivitySessionInactive\(\) \{\s*if \(!shouldRecordActivitySession\(\)\) return;/);
  assert.ok(activity.includes("async function startActivityTracking()")); assert.ok(activity.includes("recordCurrentSessionActivity(true, lastUserActivityAt)")); assert.ok(activity.includes("Promise.race([")); assert.ok(activity.includes("setInterval(checkIdleTimeout, ACTIVITY_CHECK_INTERVAL_MS)"));
});


test("database records activity with server time and revokes expired role sessions", () => {
  assert.ok(activity.includes('db.rpc("record_session_activity_checked"'));
  assert.match(idleMigration, /create extension if not exists pg_cron/i);
  assert.match(idleMigration, /auth\.sessions/i);
  assert.match(idleMigration, /p\.role = 'parent'[\s\S]*?interval '1 hour'/i);
  assert.match(idleMigration, /p\.role = 'teacher'[\s\S]*?interval '2 hours'/i);
  assert.match(idleMigration, /abc12345@yahoo\.com/i);
  assert.match(idleMigration, /abc1234@yahoo\.com/i);
  assert.match(idleMigration, /cron\.schedule/i);
  assert.match(shorterIdleMigration, /p\.role = 'parent'[\s\S]*?interval '30 minutes'/i);
  assert.match(shorterIdleMigration, /p\.role = 'teacher'[\s\S]*?interval '1 hour'/i);
});


test("server-side idle timeout applies to tracked sessions without exempting whole guardian accounts", () => {
  assert.match(trackedSessionTimeoutMigration, /p\.role = 'parent'[\s\S]*?interval '30 minutes'/i);
  assert.match(trackedSessionTimeoutMigration, /p\.role = 'teacher'[\s\S]*?interval '1 hour'/i);
  assert.doesNotMatch(trackedSessionTimeoutMigration, /abc12345@yahoo\.com|abc1234@yahoo\.com/i);
  assert.doesNotMatch(trackedSessionTimeoutMigration, /join auth\.users/i);
  assert.match(trackedSessionTimeoutMigration, /join public\.user_activity ua[\s\S]*?ua\.is_active is true/i);
});
