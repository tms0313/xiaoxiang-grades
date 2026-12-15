const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const term = read("app-term-exams.js");
const audit = read("app-admin-audit.js");

test("term exam records survive tab unmount and return without another query", () => {
  assert.match(term, /let termExamRecordsCache = null/);
  assert.match(term, /Array\.isArray\(termExamRecordsCache\)/);
  assert.match(term, /if\(!forceReload&&Array\.isArray\(termExamRecordsCache\)\)/);
  assert.match(term, /termExamRecordsCache=records/);
  assert.match(term, /\$\("termExamRefreshButton"\)\.addEventListener\("click"/);
});

test("weekly review cache is shared across page renders and can be force-refreshed", () => {
  assert.match(audit, /const studentReviewDataCache = new Map\(\)/);
  assert.match(audit, /studentReviewDataCache\.get\(String\(selectedExamId\)\)/);
  assert.match(audit, /studentReviewDataCache\.set\(String\(selectedExamId\)/);
  assert.match(audit, /loadRecords\(true\)/);
});

test("login log and profile caches survive tab navigation and provide manual refresh", () => {
  assert.match(audit, /let loginLogsDataCache = null/);
  assert.match(audit, /let loginProfilesDataCache = new Map\(\)/);
  assert.match(audit, /if \(forceReload \|\| !Array\.isArray\(logs\)\)/);
  assert.match(audit, /missingProfileIds/);
  assert.match(audit, /id='refreshLoginLogsButton'/);
  assert.match(audit, /renderLoginLogs\(true\)/);
});

test("logout reset clears all three admin page caches", () => {
  const state = read("app-state.js");
  assert.match(state, /termExamRecordsCache = null/);
  assert.match(state, /loginLogsDataCache = null/);
  assert.match(state, /loginProfilesDataCache\.clear\(\)/);
  assert.match(state, /studentReviewDataCache\.clear\(\)/);
});

test("append-only login audit keeps manual refresh but has no bulk-delete cache path", () => {
  assert.doesNotMatch(audit, /clearLoginLogsButton|clearAllLoginLogs|清除全部登入紀錄/);
  assert.match(audit, /id='refreshLoginLogsButton'/);
  assert.match(audit, /renderLoginLogs\\(true\\)/);
});st test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");
const term = read("app-term-exams.js");
const audit = read("app-admin-audit.js");

test("term exam records survive tab unmount and return without another query", () => {
  assert.match(term, /let termExamRecordsCache = null/);
  assert.match(term, /Array\.isArray\(termExamRecordsCache\)/);
  assert.match(term, /if\(!forceReload&&Array\.isArray\(termExamRecordsCache\)\)/);
  assert.match(term, /termExamRecordsCache=records/);
  assert.match(term, /\$\("termExamRefreshButton"\)\.addEventListener\("click"/);
});

test("weekly review cache is shared across page renders and can be force-refreshed", () => {
  assert.match(audit, /const studentReviewDataCache = new Map\(\)/);
  assert.match(audit, /studentReviewDataCache\.get\(String\(selectedExamId\)\)/);
  assert.match(audit, /studentReviewDataCache\.set\(String\(selectedExamId\)/);
  assert.match(audit, /loadRecords\(true\)/);
});

test("login log and profile caches survive tab navigation and provide manual refresh", () => {
  assert.match(audit, /let loginLogsDataCache = null/);
  assert.match(audit, /let loginProfilesDataCache = new Map\(\)/);
  assert.match(audit, /if \(forceReload \|\| !Array\.isArray\(logs\)\)/);
  assert.match(audit, /missingProfileIds/);
  assert.match(audit, /id='refreshLoginLogsButton'/);
  assert.match(audit, /renderLoginLogs\(true\)/);
});

test("logout reset clears all three admin page caches", () => {
  const state = read("app-state.js");
  assert.match(state, /termExamRecordsCache = null/);
  assert.match(state, /loginLogsDataCache = null/);
  assert.match(state, /loginProfilesDataCache\.clear\(\)/);
  assert.match(state, /studentReviewDataCache\.clear\(\)/);
});

test("clearing login events invalidates both login caches", () => {
  assert.match(audit, /loginLogsDataCache = null;\s*loginProfilesDataCache\.clear\(\);\s*await renderLoginLogs\(true\)/);
});
