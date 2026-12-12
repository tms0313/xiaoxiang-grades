const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const activity = fs.readFileSync(path.join(__dirname, "..", "app-activity.js"), "utf8");
const auth = fs.readFileSync(path.join(__dirname, "..", "app-auth.js"), "utf8");
const audit = fs.readFileSync(path.join(__dirname, "..", "app-admin-audit.js"), "utf8");
const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test("activity is tracked per Supabase session rather than only per user", () => {
  assert.match(activity, /session_id: sessionId/);
  assert.match(activity, /onConflict: "session_id"/);
  assert.match(activity, /getActivitySessionId\(accessToken\)/);
});

test("idle time is refreshed only by real user interaction, not visible-tab heartbeats", () => {
  assert.match(activity, /pointerdown/);
  assert.match(activity, /keydown/);
  assert.match(activity, /touchstart/);
  assert.match(activity, /scroll/);
  assert.match(activity, /function registerUserActivity\(\)/);
  assert.match(activity, /setInterval\(checkIdleTimeout, ACTIVITY_CHECK_INTERVAL_MS\)/);
  assert.doesNotMatch(activity, /recordCurrentSessionActivity\(true\);\s*\},\s*60000/);
});

test("logout marks the current session inactive and clears its heartbeat", () => {
  assert.match(activity, /async function stopActivityTracking\(skipDatabaseUpdate\)/);
  assert.match(activity, /is_active: false/);
  assert.match(activity, /clearInterval\(activityCheckTimer\)/);
  assert.match(auth, /async function handleLogout\(options\) \{[\s\S]*?await db\.auth\.signOut\(signOutOptions\)[\s\S]*?await stopActivityTracking\(true\);/);
  assert.ok(auth.indexOf("await markActivitySessionInactive();", auth.indexOf("async function handleLogout")) < auth.indexOf("await db.auth.signOut(signOutOptions)", auth.indexOf("async function handleLogout")));
  assert.match(auth, /registerUserActivity\(\);[\s\S]*?recordCurrentSessionActivity\(true\);[\s\S]*?idleLogoutTriggered = false;/);
});

test("manual login and restored sessions both initialize activity tracking", () => {
  assert.match(auth, /setActivitySession\(result\.data\.session\)/);
  assert.match(auth, /setActivitySession\(session\)/);
  assert.match(auth, /startActivityTracking\(\);\s*await renderDashboard\(\)/);
});

test("activity starts only after the user's profile role is validated", () => {
  const roleCheck = auth.indexOf('if (!["admin", "parent", "teacher"].includes(currentProfile.role))');
  const start = auth.indexOf("startActivityTracking();", roleCheck);
  assert.ok(roleCheck >= 0 && start > roleCheck);
});

test("admin login records show recent activity and derived session status", () => {
  assert.match(audit, /from\("user_activity"\)/);
  assert.match(audit, /last_activity_at/);
  assert.match(audit, /近期活動中/);
  assert.match(audit, /無近期活動/);
  assert.match(audit, /<th>最近活動<\/th><th>Session 狀態<\/th>/);
});

test("activity module is loaded before the authentication module", () => {
  assert.ok(index.indexOf("app-activity.js") >= 0);
  assert.ok(index.indexOf("app-activity.js") < index.indexOf("app-auth.js"));
});

test("teacher and parent idle limits are two hours and one hour; admins are exempt", () => {
  assert.match(activity, /role === "parent"\) return 60 \* 60 \* 1000/);
  assert.match(activity, /role === "teacher"\) return 2 \* 60 \* 60 \* 1000/);
  assert.match(activity, /return 0; \/\/ 管理員不套用閒置自動登出/);
});

test("stored activity time survives page reload without treating restore as new activity", () => {
  assert.match(activity, /localStorage\\.getItem\\(getActivityStorageKey\\(sessionId\\)\\)/);
  assert.match(activity, /localStorage\\.setItem\\(getActivityStorageKey\\(sessionId\\), String\\(timestamp\\)\\)/);
  assert.match(activity, /lastUserActivityAt = storedActivityAt \\|\\| Date\\.now\\(\\)/);
  assert.match(activity, /checkIdleTimeout\\(\\);\\s*if \\(idleLogoutTriggered\\) return;[\\s\\S]*?recordCurrentSessionActivity\\(true, lastUserActivityAt\\)/);
  assert.match(activity, /new Date\\(activityTimestamp \\|\\| Date\\.now\\(\\)\\)\\.toISOString\\(\\)/);
});

test("first-login password setup is also covered by idle logout", () => {
  assert.match(auth, /startActivityTracking\(\);\s*renderFirstLoginPasswordChange\(\)/);
});

test("idle logout revokes only the current Supabase session", () => {
  assert.match(activity, /handleLogout\(\{ scope: "local" \}\)/);
  assert.match(auth, /const signOutOptions = options && options\.scope \? \{ scope: options\.scope \} : undefined/);
  assert.match(auth, /db\.auth\.signOut\(signOutOptions\)/);
});
