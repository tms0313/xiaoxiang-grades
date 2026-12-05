const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');

test('mobile parent weekly review button is centered and inset to match attendance review button width', () => {
  const mobileRule = css.match(/@media\s*\(max-width:600px\)\s*\{[^}]*\.parent-review-action\s*\{[^}]*\}[^}]*\.parent-review-btn\s*\{[^}]*\}/);
  assert.ok(mobileRule, 'mobile parent review button rule must exist');
  assert.match(mobileRule[0], /\.parent-review-action\s*\{[^}]*justify-content\s*:\s*center/);
  assert.match(mobileRule[0], /\.parent-review-btn\s*\{[^}]*width\s*:\s*90%/);
  assert.match(mobileRule[0], /max-width\s*:\s*none/);
});
