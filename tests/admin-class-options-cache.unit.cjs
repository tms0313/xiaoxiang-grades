const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
const dashboardSource = fs.readFileSync(path.join(__dirname, "..", "app-admin-dashboard.js"), "utf8");

function extractFunction(source, signature, nextDeclaration) {
  const start = source.indexOf(signature);
  const end = source.indexOf(nextDeclaration, start);
  assert.ok(start >= 0 && end > start, signature + " must exist");
  return source.slice(start, end).trim();
}

const rebuildSource = extractFunction(
  appSource,
  "function rebuildAdminEntityIndexes()",
  "\nlet scoresCache"
);

function createIndexHarness(students) {
  const sandbox = {
    studentsCache: students,
    profilesCache: [],
    studentsByIdCache: new Map(),
    activeStudentsCache: [],
    explicitlyActiveStudentsCache: [],
    activeStudentsByClassCache: new Map(),
    studentClassNamesCache: new Set(),
    parentProfilesByIdCache: new Map(),
    Map,
    Set,
    String
  };
  vm.runInNewContext(
    rebuildSource + "\nglobalThis.rebuild = rebuildAdminEntityIndexes;",
    sandbox
  );
  return sandbox;
}

test("student class-name index includes active and inactive students but excludes blank classes", () => {
  const harness = createIndexHarness([
    { id: "1", class_name: "國一班", is_active: true },
    { id: "2", class_name: "已停用班", is_active: false },
    { id: "3", class_name: "", is_active: true },
    { id: "4", class_name: null, is_active: true }
  ]);

  harness.rebuild();

  assert.deepEqual(
    Array.from(harness.studentClassNamesCache),
    ["國一班", "已停用班"]
  );
  assert.equal(harness.activeStudentsByClassCache.has("已停用班"), false);
});

test("rebuilding student indexes replaces class names after student class changes", () => {
  const harness = createIndexHarness([
    { id: "1", class_name: "國一班", is_active: true }
  ]);

  harness.rebuild();
  harness.studentsCache = [
    { id: "1", class_name: "國二班", is_active: true }
  ];
  harness.rebuild();

  assert.deepEqual(Array.from(harness.studentClassNamesCache), ["國二班"]);
});

test("admin highest-score preview reuses indexed class names instead of rescanning students", () => {
  const renderStart = dashboardSource.indexOf("function renderAdminClassHighestPreview()");
  const renderEnd = dashboardSource.indexOf("\nfunction resetAdminDashboardStateAfterLogout()", renderStart);
  assert.ok(renderStart >= 0 && renderEnd > renderStart);

  const renderSource = dashboardSource.slice(renderStart, renderEnd);
  assert.match(dashboardSource, /const ADMIN_PREVIEW_KNOWN_CLASS_NAMES = new Set\(/);
  assert.match(renderSource, /const availableClassNames = studentClassNamesCache;/);
  assert.match(renderSource, /const knownClassNames = ADMIN_PREVIEW_KNOWN_CLASS_NAMES;/);
  assert.doesNotMatch(renderSource, /studentsCache\.map\(student => student\.class_name\)/);
});

test("admin preview keeps class ordering available when cached rows are reused", () => {
  const renderStart = dashboardSource.indexOf("function renderAdminClassHighestPreview()");
  const renderEnd = dashboardSource.indexOf("\nfunction resetAdminDashboardStateAfterLogout()", renderStart);
  const renderSource = dashboardSource.slice(renderStart, renderEnd);
  const cacheBranch = renderSource.indexOf("if (!cachedPreview)");
  const classOrderDeclaration = renderSource.indexOf('const classOrder = ["國一班", "國二班", "國三班"];');
  const classOptionsUse = renderSource.indexOf("const classOptions = classOrder.filter");
  assert.ok(classOrderDeclaration >= 0);
  assert.ok(classOrderDeclaration < cacheBranch);
  assert.ok(classOptionsUse > cacheBranch);
});

test("admin highest-score preview reuses one Traditional Chinese collator for text sorting", () => {
  assert.equal(
    (dashboardSource.match(/new Intl\.Collator\("zh-Hant"\)/g) || []).length,
    1
  );

  const renderStart = dashboardSource.indexOf("function renderAdminClassHighestPreview()");
  const renderEnd = dashboardSource.indexOf("\nfunction resetAdminDashboardStateAfterLogout()", renderStart);
  assert.ok(renderStart >= 0 && renderEnd > renderStart);
  const renderSource = dashboardSource.slice(renderStart, renderEnd);

  assert.equal(
    (renderSource.match(/ADMIN_PREVIEW_TEXT_COLLATOR\.compare/g) || []).length,
    3
  );
  assert.equal((renderSource.match(/localeCompare/g) || []).length, 1);
  assert.match(renderSource, /String\(score\.grade_level \|\| ""\)\.localeCompare\(/);
});
