const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');

test('mobile monthly attendance review button fills its action width to align with weekly review button', () => {
  const rule = css.match(/@media\s*\(max-width:600px\)\s*\{\.parent-monthly-review-action\{[^}]*\}\.parent-monthly-review-btn\{[^}]*\}\}/);
  assert.ok(rule, 'mobile monthly review sizing rule must exist');
  assert.match(rule[0], /\.parent-monthly-review-btn\{[^}]*width:100%\s*!important/);
  assert.match(rule[0], /box-sizing:border-box/);
  assert.doesNotMatch(rule[0], /width:90%/);
});
