const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "app-overview.js"), "utf8");

function extractAsyncFunction(name, nextMarker) {
  const start = source.indexOf("async function " + name + "(");
  const end = source.indexOf(nextMarker, start);
  assert.ok(start >= 0 && end > start, name + " must exist");
  return source.slice(start, end);
}

test("overview session guard delegates to the shared current-session check", () => {
  const start = source.indexOf("function isOverviewSessionCurrent(");
  const end = source.indexOf("\n}", start) + 2;
  assert.ok(start >= 0 && end > start);
  const sandbox = {
    isCurrentAppSession: (generation, userId) =>
      generation === 7 && userId === "admin-current"
  };
  vm.runInNewContext(
    source.slice(start, end) + "\nglobalThis.check = isOverviewSessionCurrent;",
    sandbox
  );
  assert.equal(sandbox.check(7, "admin-current"), true);
  assert.equal(sandbox.check(6, "admin-current"), false);
  assert.equal(sandbox.check(7, "admin-previous"), false);
});

test("single and batch missing-reminder mutations guard stale sessions before cache or DOM updates", () => {
  const batch = extractAsyncFunction("excludeMissingRemindersBatch", "\n// ==================================================");
  const single = extractAsyncFunction("excludeMissingReminder", "\n\n\n// ==================================================");
  assert.match(batch, /const sessionGeneration = appSessionGeneration/);
  assert.match(batch, /await insertOrGetOverviewMissingExclusion\(item\);\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(batch, /if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;\s*renderOverview/);
  assert.match(single, /await insertOrGetOverviewMissingExclusion\(item\);\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(single, /catch \(error\) \{\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
});

test("restore reminder and score mutations guard stale sessions before applying returned data", () => {
  const restore = extractAsyncFunction("restoreMissingReminder", "\n\n\n// ==================================================");
  const edit = extractAsyncFunction("editScore", "\nasync function deleteScore");
  const remove = extractAsyncFunction("deleteScore", "\n}");
  assert.match(restore, /if \(result\.error\) throw result\.error;\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(restore, /catch \(error\) \{\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(edit, /if \(result\.error\) throw result\.error;\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(edit, /if \(isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) restoreButtonState\(\)/);
  assert.match(remove, /if \(result\.error\) throw result.error;\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(remove, /catch \(error\) \{\s*if \(!isOverviewSessionCurrent\(sessionGeneration, sessionUserId\)\) return;/);
});
