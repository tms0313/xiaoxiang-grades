const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "app-students.js"),
  "utf8"
);

function createHarness({ studentUpdateError = null, subjectUpsertError = null } = {}) {
  const messages = [];
  const calls = [];
  let reloadCount = 0;
  const submitButton = {
    disabled: false,
    textContent: "儲存學生資料",
    isConnected: true
  };
  const selectedSubjectCheckboxes = [
    { value: "國文", checked: true, disabled: false },
    { value: "英文", checked: true, disabled: false }
  ];
  const studentForm = {
    querySelector: () => submitButton,
    querySelectorAll(selector) {
      if (selector === "input[name='studentSubject']:checked") return selectedSubjectCheckboxes;
      if (selector === "input, select, button") return [...selectedSubjectCheckboxes, submitButton];
      return [];
    }
  };
  const elements = {
    studentEditId: { value: "student-1" },
    studentCode: { value: "G101" },
    studentName: { value: "測試學生" },
    studentClass: { value: "國一班" },
    studentForm
  };
  const context = {
    console,
    Intl,
    Map,
    Set,
    Array,
    String,
    Object,
    Error,
    appSessionGeneration: 0,
    currentUser: { id: "test-admin" },
    isCurrentAppSession: null,
    SUBJECTS: ["國文", "英文", "數學", "自然"],
    studentsCache: [{
      id: "student-1",
      student_code: "G101",
      full_name: "原姓名",
      class_name: "國一班",
      is_active: true
    }],
    studentsByIdCache: new Map([["student-1", {
      id: "student-1",
      student_code: "G101",
      full_name: "原姓名",
      class_name: "國一班",
      is_active: true
    }]]),
    studentSubjectsCache: [],
    activeSubjectsByStudentCache: new Map(),
    document: {
      querySelectorAll(selector) {
        if (selector === "input[name='studentSubject']:checked") {
          return [{ value: "國文" }, { value: "英文" }];
        }
        return [];
      }
    },
    $(id) {
      return elements[id];
    },
    showMessage(message, type) {
      messages.push({ message, type });
    },
    rebuildAdminEntityIndexes() {},
    rebuildActiveSubjectsByStudentCache() {},
    clearStudentForm() {},
    renderStudents() {},
    async loadAdminData() {
      reloadCount += 1;
    },
    db: {
      from(table) {
        if (table === "students") {
          return {
            update(payload) {
              calls.push({ table, payload });
              return {
                async eq(column, value) {
                  calls.push({ operation: "update", column, value });
                  return { error: studentUpdateError };
                }
              };
            }
          };
        }
        if (table === "student_subjects") {
          return {
            async upsert(rows, options) {
              calls.push({ table, rows, options });
              return { error: subjectUpsertError };
            }
          };
        }
        throw new Error("Unexpected table: " + table);
      }
    }
  };

  // Use an arrow closure so the session guard reads the same context object
  // that vm.runInNewContext exposes as the script's global scope.
  context.isCurrentAppSession = (generation, userId) =>
    generation === context.appSessionGeneration &&
    Boolean(context.currentUser) &&
    String(context.currentUser.id) === String(userId);

  const utilsSource = fs.readFileSync(
    path.join(__dirname, "..", "app-utils.js"),
    "utf8"
  );
  const helperStart = utilsSource.indexOf("function beginButtonLoadingState(");
  const helperEnd = utilsSource.indexOf("\n}", helperStart) + 2;
  if (helperStart < 0 || helperEnd <= helperStart) {
    throw new Error("Shared button loading helper is missing");
  }
  vm.runInNewContext(
    utilsSource.slice(helperStart, helperEnd) +
      "\nglobalThis.beginButtonLoadingState = beginButtonLoadingState;",
    context,
    { filename: "app-utils.js" }
  );
  vm.runInNewContext(source, context, { filename: "app-students.js" });
  // Keep this unit test focused on save recovery rather than rendering DOM markup.
  context.renderStudents = () => {};

  return {
    context,
    messages,
    calls,
    submitButton,
    get reloadCount() {
      return reloadCount;
    }
  };
}

test("student subject write failure reloads server state after student row was saved", async () => {
  const harness = createHarness({
    subjectUpsertError: { message: "student_subjects write denied" }
  });

  await harness.context.saveStudent({ preventDefault() {} });

  assert.equal(harness.reloadCount, 1);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages[0].message, /學生基本資料已儲存/);
  assert.match(harness.messages[0].message, /修課科目更新失敗/);
  assert.equal(harness.messages[0].type, "error");
  assert.equal(harness.submitButton.disabled, false);
});

test("student row write failure does not trigger recovery reload", async () => {
  const harness = createHarness({
    studentUpdateError: { message: "students update denied" }
  });

  await harness.context.saveStudent({ preventDefault() {} });

  assert.equal(harness.reloadCount, 0);
  assert.equal(harness.messages.length, 1);
  assert.match(harness.messages[0].message, /學生資料儲存失敗/);
  assert.equal(harness.messages[0].type, "error");
  assert.equal(harness.submitButton.disabled, false);
});

test("離班學生重新啟用按鈕只顯示啟用文字，不顯示前置符號", () => {
  assert.ok(source.includes(': "<span>啟用</span>"'));
  assert.doesNotMatch(source, /student-status-enable-icon|↻/);
});

test("學生清單每位學生只讀取一次修課科目並重用於篩選與列顯示", () => {
  const renderSource = source.slice(
    source.indexOf("function renderStudents()"),
    source.indexOf("\nfunction getNextStudentCode")
  );
  assert.match(renderSource, /const subjects = getActiveSubjects\(student\.id\);/);
  assert.match(renderSource, /subjects\.some\(function \(item\)/);
  assert.match(renderSource, /entry\.subjects\.map\(/);
  assert.doesNotMatch(renderSource, /getActiveSubjects\(student\.id\)\.map/);
  assert.match(renderSource, /visibleStudentRows\.length/);
  assert.match(source, /const STUDENT_SUBJECT_LABELS = Object\.freeze\(/);
  assert.match(renderSource, /STUDENT_SUBJECT_LABELS\[item\.subject\]/);
  assert.doesNotMatch(renderSource, /\{\s*"國文"\s*:\s*"國"/);
  assert.ok(source.includes("const STUDENT_CODE_COLLATOR = new Intl.Collator("));
  // Sorting now lives in the shared cache helper rather than renderStudents().
  assert.ok(source.includes("STUDENT_CODE_COLLATOR.compare("));
  assert.ok(!renderSource.includes("new Intl.Collator("));
});

test("學生管理清單跨篩選重用自然排序，名冊筆數或來源更新時才重新排序", () => {
  const helperStart = source.indexOf("function getSortedStudentManagementStudents()");
  const helperEnd = source.indexOf("\nfunction renderStudents()", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart);
  const helperSource = source.slice(
    source.indexOf("let studentManagementSortedSource"),
    helperEnd
  );
  const harness = {
    studentsCache: [
      { student_code: "G102", full_name: "乙" },
      { student_code: "G101", full_name: "甲" }
    ],
    STUDENT_CODE_COLLATOR: new Intl.Collator("en", { numeric: true, sensitivity: "base" }),
    Array,
    String
  };
  vm.runInNewContext(
    helperSource + "\nglobalThis.getSorted = getSortedStudentManagementStudents;",
    harness
  );

  const first = harness.getSorted();
  assert.deepEqual(Array.from(first, item => item.student_code), ["G101", "G102"]);
  assert.equal(harness.getSorted(), first);

  harness.studentsCache.push({ student_code: "G103", full_name: "丙" });
  const afterAdd = harness.getSorted();
  assert.notEqual(afterAdd, first);
  assert.deepEqual(Array.from(afterAdd, item => item.student_code), ["G101", "G102", "G103"]);

  harness.studentsCache = [
    { student_code: "G104", full_name: "丁" },
    { student_code: "G103", full_name: "丙" }
  ];
  const afterReplace = harness.getSorted();
  assert.notEqual(afterReplace, afterAdd);
  assert.deepEqual(Array.from(afterReplace, item => item.student_code), ["G103", "G104"]);

  const renderStart = source.indexOf("function renderStudents()");
  const renderEnd = source.indexOf("\nfunction getNextStudentCode", renderStart);
  const renderSource = source.slice(renderStart, renderEnd);
  assert.match(renderSource, /getSortedStudentManagementStudents\(\)\.forEach/);
  assert.doesNotMatch(renderSource, /visibleStudentRows\.sort\(/);
});

test("學生管理不保留未連接到介面的舊刪除學生處理函式", () => {
  assert.doesNotMatch(source, /function deleteStudent\s*\(/);
  assert.doesNotMatch(source, /data-delete-student/);
});
