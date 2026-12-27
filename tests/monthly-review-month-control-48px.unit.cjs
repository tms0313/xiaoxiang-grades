const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'app-monthly-attendance-review.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'app-styles.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

test('monthly attendance review month picker uses a compact 48px control', () => {
  assert.match(js, /id='monthlyReviewMonth' class='monthly-review-month-input' type='month'/);
  assert.doesNotMatch(js, /id='monthlyReviewMonth'[^>]*style=/);

  const selector = 'body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot .monthly-review-month-input';
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(escaped + '\\s*\\{([^{}]*)\\}'));
  assert.ok(match, 'month picker must have a dedicated authenticated-page rule');
  const rule = match[1];
  assert.match(rule, /width:\\s*240px/);
  assert.match(rule, /max-width:\\s*100%/);
  assert.match(rule, /height:\\s*48px/);
  assert.match(rule, /min-height:\\s*48px/);
  assert.match(rule, /max-height:\\s*48px/);
  assert.match(rule, /padding:\\s*0\\s+10px/);
  assert.doesNotMatch(rule, /!important/);
});
