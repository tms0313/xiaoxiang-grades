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

test("activity heartbeat pauses in hidden tabs and resumes when visible", () => {
  assert.match(activity, /document\.visibilityState !== "hidden"/);
  assert.match(activity, /setInterval\([\s\S]*?60000\)/);
  assert.match(activity, /document\.addEventListener\("visibilitychange"/);
});

test("logout marks the current session inactive and clears its heartbeat", () => {
  assert.match(activity, /async function stopActivityTracking\(\)/);
  assert.match(activity, /recordCurrentSessionActivity\(false\)/);
  assert.match(activity, /clearInterval\(activityHeartbeatTimer\)/);
  assert.match(auth, /async function handleLogout\(\) \{\s*await stopActivityTracking\(\);/);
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
  assert.match(audit, /已離線／逾時/);
  assert.match(audit, /<th>最近活動<\/th><th>Session 狀態<\/th>/);
});

test("activity module is loaded before the authentication module", () => {
  assert.ok(index.indexOf("app-activity.js") >= 0);
  assert.ok(index.indexOf("app-activity.js") < index.indexOf("app-auth.js"));
});
