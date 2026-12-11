const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const auditSource = fs.readFileSync(path.join(__dirname, "..", "app-admin-audit.js"), "utf8");
const attendanceSource = fs.readFileSync(path.join(__dirname, "..", "attendance.js"), "utf8");

test("weekly review cache invalidator clears cached exam snapshots", () => {
  const sandbox = { studentReviewDataCache: new Map([
    ["exam-1", { reviewMap: new Map(), weeklySessions: [], attendanceByStudentSession: new Map() }],
    ["exam-2", { reviewMap: new Map(), weeklySessions: [], attendanceByStudentSession: new Map() }]
  ]) };
  const start = auditSource.indexOf("function invalidateStudentReviewDataCache()");
  const end = auditSource.indexOf("\n}", start);
  assert.ok(start >= 0 && end > start, "weekly review cache invalidator must exist");
  vm.runInNewContext(auditSource.slice(start, end + 2) +
    "\nglobalThis.invalidate = invalidateStudentReviewDataCache;", sandbox);
  sandbox.invalidate();
  assert.equal(sandbox.studentReviewDataCache.size, 0);
});

test("successful attendance save invalidates weekly review cache after the database write", () => {
  const saveStart = attendanceSource.indexOf("async function saveAttendanceSessionRecords()");
  const saveEnd = attendanceSource.indexOf("\nfunction confirmAttendanceSessionClear", saveStart);
  const saveBody = attendanceSource.slice(saveStart, saveEnd);
  const writeSuccess = saveBody.indexOf("if (saveResult.error) throw saveResult.error;");
  const invalidation = saveBody.indexOf("invalidateStudentReviewDataCache()");
  assert.ok(writeSuccess >= 0, "attendance record write must be checked");
  assert.ok(invalidation > writeSuccess, "cache invalidation must happen only after successful attendance write");
});

test("successful attendance session deletion invalidates weekly review cache", () => {
  const clearStart = attendanceSource.indexOf("async function clearAttendanceSessionRecords()");
  const clearEnd = attendanceSource.indexOf("\nfunction resetAttendanceStateAfterLogout", clearStart);
  const clearBody = attendanceSource.slice(clearStart, clearEnd);
  const deleteSuccess = clearBody.indexOf("if (result.error) throw result.error;");
  const invalidation = clearBody.indexOf("invalidateStudentReviewDataCache()");
  assert.ok(deleteSuccess >= 0, "attendance session deletion must be checked");
  assert.ok(invalidation > deleteSuccess, "cache invalidation must follow successful deletion");
});

test("attendance module tolerates contexts where admin review module is not present", () => {
  assert.match(attendanceSource, /if \(typeof invalidateStudentReviewDataCache === "function"\) invalidateStudentReviewDataCache\(\);/g);
});
