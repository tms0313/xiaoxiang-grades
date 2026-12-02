const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "app-admin-dashboard.js"),
  "utf8"
);

test("週考檢閱紀錄頁籤緊接在段考成績登錄之後", () => {
  const weeklyScoreEntry = source.indexOf("data-tab='scores'");
  const termExamEntry = source.indexOf("data-tab='termScores'");
  const weeklyReview = source.indexOf("data-tab='reviews'");
  const studentManagement = source.indexOf("data-tab='students'");

  assert.ok(weeklyScoreEntry >= 0, "週成績登錄頁籤應存在");
  assert.ok(termExamEntry > weeklyScoreEntry, "段考成績登錄應排在週成績登錄之後");
  assert.ok(weeklyReview > termExamEntry, "週考檢閱紀錄應排在段考成績登錄之後");
  assert.ok(studentManagement > weeklyReview, "週考檢閱紀錄應位於學生管理之前");
});
