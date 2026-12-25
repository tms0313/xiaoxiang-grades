const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');

test('weekly review summary labels use semibold 600 weight', () => {
  for (const label of ['已檢閱', '未檢閱', '完成率']) {
    assert.ok(
      source.includes(`<div class='muted admin-feature-note' style='line-height:1.2;font-weight:600'>${label}</div>`),
      `${label} label should use font-weight 600`
    );
  }
});
