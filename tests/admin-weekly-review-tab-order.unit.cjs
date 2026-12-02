const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "app-admin-dashboard.js"),
  "utf8"
);

test("管理員導覽列順序：週考檢閱在段考登錄後，出缺席管理在學生管理前", () => {
  const weeklyScoreEntry = source.indexOf("data-tab='scores'");
  const termExamEntry = source.indexOf("data-tab='termScores'");
  const weeklyReview = source.indexOf("data-tab='reviews'");
  const attendanceManagement = source.indexOf("data-tab='attendance'");
  const studentManagement = source.indexOf("data-tab='students'");

  assert.ok(weeklyScoreEntry >= 0, "週成績登錄頁籤應存在");
  assert.ok(termExamEntry > weeklyScoreEntry, "段考成績登錄應排在週成績登錄之後");
  assert.ok(weeklyReview > termExamEntry, "週考檢閱紀錄應排在段考成績登錄之後");
  assert.ok(attendanceManagement > weeklyReview, "出缺席管理應排在週考檢閱紀錄之後");
  assert.ok(studentManagement > attendanceManagement, "學生管理應排在出缺席管理之後");
});
