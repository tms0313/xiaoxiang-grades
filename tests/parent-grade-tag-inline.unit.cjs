const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("crowned parent score keeps grade tag beside the score", () => {
  const parent = fs.readFileSync("app-parent.js", "utf8");
  const styles = fs.readFileSync("app-styles.css", "utf8");
  assert.match(parent, /parent-score-crowned-value[\s\S]{0,120}resultText/);
  assert.match(styles, /\.parent-score-crowned-value\s*\{[^}]*flex-direction:\s*row/);
  assert.match(styles, /\.parent-score-crowned\s*\{[^}]*align-items:\s*flex-start/);
  assert.match(styles, /\.parent-score-crowned-value\s*\{[^}]*justify-content:\s*flex-start/);
  assert.match(styles, /\.parent-score-crowned-value\s*\{[^}]*flex-wrap:\s*nowrap/);
  assert.match(styles, /parent-score-crowned-value \.grade-tag\s*\{[^}]*margin-top:\s*0\s*!important/);
});

test("non-crowned parent score and grade tag stay on one row on desktop", () => {
  const styles = fs.readFileSync("app-styles.css", "utf8");
  assert.match(styles, /\.parent-subject-result-value\s*\{[^}]*display:\s*flex/);
  assert.match(styles, /\.parent-subject-result-value\s*\{[^}]*flex-wrap:\s*nowrap/);
  assert.match(styles, /\.parent-subject-result-value \.grade-tag\s*\{[^}]*margin-top:\s*0/);
});


test("grade 3 math parent score uses the non-wrapping score-number class", () => {
  const parent = fs.readFileSync("app-parent.js", "utf8");
  assert.match(parent, /else if \(grade3Math\)[\s\S]{0,180}parent-score-number/);
});

test("mobile parent score number keeps its unit on the same line", () => {
  const styles = fs.readFileSync("app-styles.css", "utf8");
  assert.match(styles, /\.parent-page \.parent-subject-result-value \.parent-score-number\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(styles, /\.parent-page \.parent-subject-result-value \.parent-score-number\s*\{[^}]*flex-shrink:\s*0/);
});

test("parent score table evaluates the student's grade-3 class once per table", () => {
  const parent = fs.readFileSync("app-parent.js", "utf8");
  const start = parent.indexOf("function buildParentScoreTable(");
  const end = parent.indexOf("const studentCards =", start);
  assert.ok(start >= 0 && end > start, "parent score table builder must exist");
  const builder = parent.slice(start, end);
  assert.match(builder, /const grade3 = isGrade3Class\(student\.class_name\);/);
  assert.match(builder, /const grade3Math = grade3 && score\.subject === "數學";/);
  assert.doesNotMatch(builder, /displayScores\.map\(function \(score\) \{\s*const grade3 = isGrade3Class/);
});
