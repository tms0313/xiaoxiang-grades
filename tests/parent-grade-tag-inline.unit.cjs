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
