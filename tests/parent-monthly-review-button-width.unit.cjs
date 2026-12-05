const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');

test('mobile monthly attendance review button uses the same inset width as weekly review button', () => {
  const rule = css.match(/@media\s*\(max-width:600px\)\s*\{\s*\.parent-monthly-review-action\s*\{[^}]*\}\s*\.parent-monthly-review-btn\s*\{[^}]*\}\s*\}/);
  assert.ok(rule, 'mobile monthly review button sizing rule must exist');
  assert.match(rule[0], /\.parent-monthly-review-action\s*\{[^}]*width\s*:\s*100%/);
  assert.match(rule[0], /align-items\s*:\s*center/);
  assert.match(rule[0], /\.parent-monthly-review-btn\s*\{[^}]*width\s*:\s*90%/);
  assert.match(rule[0], /max-width\s*:\s*none/);
});
