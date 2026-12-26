const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("all class-highest score values and grade tags render as one inline group", () => {
  const parent = fs.readFileSync("app-parent.js", "utf8");
  const styles = fs.readFileSync("app-styles.css", "utf8");
  assert.match(parent, /parent-subject-result-value parent-class-highest-value/);
  assert.match(parent, /parent-highest-score-line/);
  assert.match(styles, /\.parent-page \.parent-class-highest-value\s*\{[^}]*display:flex;[^}]*flex-wrap:nowrap;[^}]*white-space:nowrap;[^}]*word-break:keep-all;/);
  assert.match(styles, /\.parent-page \.parent-class-highest-value \.grade-tag\s*\{[^}]*flex:0 0 auto;[^}]*white-space:nowrap;/);
  assert.match(styles, /\.parent-page \.parent-subject-result:has\(\.parent-class-highest-value\) \{ min-width:max-content; \}/);
});

test("grade-three class-highest layout keeps number, unit and grade together on mobile", () => {
  const styles = fs.readFileSync("app-styles.css", "utf8");
  assert.match(styles, /\.parent-page \.parent-subject-card:has\(\.parent-class-highest-value\)\s*\{[^}]*minmax\(132px,44%\)/);
  assert.match(styles, /\.parent-highest-score-line\s*\{[^}]*display:inline-flex;[^}]*flex-wrap:nowrap;[^}]*white-space:nowrap;/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
});

test("grade-three math score keeps its score unit on the same line", () => {
  const parent = fs.readFileSync("app-parent.js", "utf8");
  const start = parent.indexOf("function buildParentScoreTable(");
  const end = parent.indexOf("const studentCards =", start);
  assert.ok(start >= 0 && end > start, "parent score table builder must exist");
  const builder = parent.slice(start, end);
  assert.match(builder, /const grade3Math = grade3 && score\.subject === "數學";/);
  assert.match(builder, /parent-score-number/);
});
