const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "app-admin-dashboard.js"), "utf8");
const index = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const scoreEntrySource = fs.readFileSync(path.join(__dirname, "..", "app-score-entry.js"), "utf8");
const attendanceSource = fs.readFileSync(path.join(__dirname, "..", "attendance.js"), "utf8");
const overviewSourceForTest = fs.readFileSync(path.join(__dirname, "..", "app-overview.js"), "utf8");
const bulkScoreEntrySource = fs.readFileSync(path.join(__dirname, "..", "app-score-entry-bulk.js"), "utf8");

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

test("bulk weekly score drafts retain each student row across tab navigation", () => {
  assert.match(source, /bulkRow && bulkRow\.dataset && bulkRow\.dataset\.bulkStudent[\s\S]*data-bulk-score/);
  assert.match(source, /data-bulk-grade[\s\S]*data-bulk-status/);
  assert.match(bulkScoreEntrySource, /rows\[row\.dataset\.bulkStudent\] = \{/);
  assert.match(bulkScoreEntrySource, /score: input \? input\.value : ""/);
  assert.match(bulkScoreEntrySource, /grade: grade \? grade\.value : ""/);
  assert.match(bulkScoreEntrySource, /status: status \? status\.value : "normal"/);
  assert.match(bulkScoreEntrySource, /Object\.keys\(condition\)\.every\(key => String\(draft\.condition\[key\]/);
  assert.match(source, /saveBulkScoreDraft\(true\)/);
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

test("weekly overview pagination is captured and restored when returning to the tab", () => {
  assert.ok(source.includes("overviewCurrentPage: tab === \"overview\""), "overview page number is captured");
  assert.ok(source.includes("renderOverview(undefined, undefined, preservedPage)"), "saved page number is passed back to the overview renderer");
  assert.ok(overviewSourceForTest.includes("let initialPageToRestore = Number.isInteger(preservedPage)"), "overview renderer accepts a preserved page number");
});

test("overview missing-reminder selections survive leaving and returning to the overview tab", () => {
  assert.match(overviewSourceForTest, /const overviewMissingSelectionCache = new Map\(\)/);
  assert.match(overviewSourceForTest, /const selectedMissingItems = overviewMissingSelectionCache/);
  assert.match(overviewSourceForTest, /overviewMissingSelectionCache\.clear\(\)/);
});




const studentManagementSource = fs.readFileSync(path.join(__dirname, "..", "app-students.js"), "utf8");
const guardianManagementSource = fs.readFileSync(path.join(__dirname, "..", "app-guardians.js"), "utf8");
const teacherManagementSource = fs.readFileSync(path.join(__dirname, "..", "app-teachers.js"), "utf8");
const alumniManagementSource = fs.readFileSync(path.join(__dirname, "..", "app-alumni-mock.js"), "utf8");
const exportManagementSource = fs.readFileSync(path.join(__dirname, "..", "app-export.js"), "utf8");

test("all eleven admin navigation tabs are registered, rendered and state-restorable", () => {
  const registered = source.match(/const ADMIN_TAB_KEYS = new Set\(\[([\s\S]*?)\]\);/)?.[1] || "";
  const keys = [...registered.matchAll(/"([A-Za-z]+)"/g)].map(match => match[1]);
  assert.equal(keys.length, 11, "the admin navigation has eleven registered tabs");
  keys.forEach(key => {
    assert.ok(source.includes("href='#admin/" + key + "'"), key + " has a navigation link");
    assert.ok(
      source.includes('case "' + key + '": renderResult = render') ||
      (key === "overview" && source.includes('case "overview": {')),
      key + " has a renderer"
    );
  });
  assert.ok(source.includes("captureAdminTabState(activeTab);"));
  assert.ok(source.includes("activeTab = nextTab;"));
  assert.ok(source.includes("renderAdminTab();"));
  assert.ok(source.includes("restoreAdminTabState(renderedTab)"));
});

test("student management filters and unfinished form values have stable state keys", () => {
  ["studentClass", "studentName", "studentStatusFilter", "studentClassFilter", "studentSubjectFilter", "studentKeywordFilter"].forEach(id => {
    assert.ok(studentManagementSource.includes("id='" + id + "'"), id);
  });
  assert.ok(studentManagementSource.includes("name='studentSubject'"));
});

test("guardian management filters and unfinished binding selections have stable state keys", () => {
  ["newParentAccountType", "newParentAccount", "newParentStudent", "guardianParent", "guardianStudent", "guardianClass", "guardianKeyword"].forEach(id => {
    assert.ok(guardianManagementSource.includes("id='" + id + "'"), id);
  });
});

test("teacher management filters and unfinished assignment selections have stable state keys", () => {
  ["newTeacherEmail", "teacherAccountSelect", "teacherClassSelect", "teacherSubjectSelect", "teacherAssignmentFilter"].forEach(id => {
    assert.ok(teacherManagementSource.includes("id='" + id + "'"), id);
  });
});

test("alumni mock score filters and draft score fields have stable state keys", () => {
  ["alumniAcademicYear", "alumniStudentName", "alumniExamScope", "alumniExamRange", "alumniChinese", "alumniMath", "alumniEnglish", "alumniSocial", "alumniScience", "alumniYearFilter", "alumniNameFilter", "alumniTypeFilter", "alumniRangeFilter", "alumniSubjectFilter"].forEach(id => {
    assert.ok(alumniManagementSource.includes("id='" + id + "'"), id);
  });
});

test("export exam selections are checkbox controls covered by the shared state snapshot", () => {
  assert.ok(exportManagementSource.includes("class='exportExam'"));
  assert.ok(exportManagementSource.includes("id='exportSelectAll'"));
  assert.ok(source.includes('querySelectorAll("input, select, textarea")'));
  assert.ok(source.includes("checked: !!element.checked"));
});

test("restored search inputs reapply student, guardian and alumni list filters", () => {
  assert.match(source, /element\.matches\("input\[type='search'\]"\)/);
  assert.match(source, /\["overviewSearch", "termFilterStudentName", "alumniNameFilter"\]\.includes\(element\.id\)/);
  assert.match(source, /element\.dispatchEvent\(new Event\("input", \{ bubbles: true \}\)\)/);
});
