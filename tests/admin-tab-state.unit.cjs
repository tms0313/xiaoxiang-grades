const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "app-admin-dashboard.js"), "utf8");
const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const scoreEntrySource = fs.readFileSync(path.join(__dirname, "..", "app-score-entry.js"), "utf8");
const attendanceSource = fs.readFileSync(path.join(__dirname, "..", "attendance.js"), "utf8");
const overviewSourceForTest = fs.readFileSync(path.join(__dirname, "..", "app-overview.js"), "utf8");

test("admin navigation snapshots the outgoing page before switching", () => {
  assert.match(source, /captureAdminTabState\(activeTab\);\s*activeTab = nextTab;/);
});
test("state captures controls, nested scroll positions and focus", () => {
  assert.match(source, /querySelectorAll\("input, select, textarea"\)/);
  assert.match(source, /top:\s*element\.scrollTop/);
  assert.match(source, /windowScrollY:\s*window\.scrollY/);
  assert.match(source, /focusKey:\s*focusKey/);
  assert.match(source, /focusTarget\.focus\(\{ preventScroll: true \}\)/);
});
test("restored select and search values refresh dependent results", () => {
  assert.match(source, /dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/);
  assert.match(source, /dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/);
});
test("legacy single-entry progress save safely skips the bulk-only score page", () => {
  assert.match(scoreEntrySource, /requiredControls = \["scoreExam", "scoreClass", "scoreStudent", "scoreSubject", "scoreScope"\]/);
  assert.match(scoreEntrySource, /if \(!requiredControls\.every\(id => \$\(id\)\)\) return/);
});

test("weekly score drafts flush before leaving score entry", () => {
  assert.match(source, /if \(tab === "scores"\)[\s\S]*saveScoreEntryProgress\(\)[\s\S]*saveBulkScoreDraft\(true\)/);
});
test("async renderers restore only after completion and only for the active tab", () => {
  assert.match(source, /renderResult\.then\(restore\)/);
  assert.match(source, /activeTab === renderedTab/);
});
test("tab state is cleared on logout and static asset version is advanced", () => {
  assert.match(source, /ADMIN_TAB_STATE_CACHE\.clear\(\)/);
  const assetVersion = index.match(/<meta name="asset-version" content="([^"]+)">/)?.[1];
  assert.ok(assetVersion, "index.html declares the current asset version");
  const referencedVersions = [...index.matchAll(/(?:src|href)="[^"]+\\?v=([^"]+)"/g)].map(match => match[1]);
  assert.ok(referencedVersions.length > 0, "index.html references versioned assets");
  assert.ok(referencedVersions.every(version => version === assetVersion), "all assets use the declared current version");
  assert.doesNotMatch(index, /20261208-parent-monthly-attendance-v46/);
});

test("attendance page restores the previously selected class session after tab navigation", () => {
  assert.match(attendanceSource, /attendanceSelectedSession = sessions\.find\(item =>[\s\S]*item\.className === attendanceSelectedSession\.className[\s\S]*item\.subject === attendanceSelectedSession\.subject[\s\S]*item\.time === attendanceSelectedSession\.time/);
  assert.match(attendanceSource, /if \(attendanceSelectedSession\) loadAttendanceSessionStudents\(\)/);
  assert.match(attendanceSource, /attendanceSelectedSession && attendanceSelectedSession\.className === item\.className[\s\S]*\? " active" : ""/);
  assert.match(attendanceSource, /正在恢復課堂學生名單/);
});

test("changing attendance date clears the previous selected class session", () => {
  assert.match(attendanceSource, /attendanceSelectedDate = this\.dataset\.attendanceCalendarDate;\s*attendanceSelectedSession = null;/);
});


test("checkbox and radio state restoration dispatches change before filters rerender controls", () => {
  const restoreStart = source.indexOf("// 先還原核取方塊／單選按鈕");
  const checkboxChange = source.indexOf('element.dispatchEvent(new Event("change", { bubbles: true }))', restoreStart);
  const selectChange = source.indexOf('element.tagName === "SELECT"', restoreStart);
  assert.ok(restoreStart >= 0, "checkbox restoration phase exists");
  assert.ok(checkboxChange >= 0 && checkboxChange < selectChange,
    "checkbox/radio change handlers run before select filters can rerender the DOM");
  assert.match(source, /dataset\.selectionKey\) return "selection:" \+ element\.dataset\.selectionKey/);
});

test("overview missing-reminder selections survive leaving and returning to the overview tab", () => {
  assert.match(overviewSourceForTest, /const overviewMissingSelectionCache = new Map\(\)/);
  assert.match(overviewSourceForTest, /const selectedMissingItems = overviewMissingSelectionCache/);
  assert.match(overviewSourceForTest, /overviewMissingSelectionCache\.clear\(\)/);
});
