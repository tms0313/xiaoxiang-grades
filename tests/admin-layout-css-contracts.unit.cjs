const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');

function ruleBlocks(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('(?:^|\\})\\s*' + escaped + '\\s*\\{([^}]*)\\}', 'g');
  return [...css.matchAll(pattern)].map(match => match[1]);
}

function declaration(block, property, value) {
  const escaped = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|;)\\s*' + escaped + '\\s*:\\s*' + value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?:;|$)').test(block);
}

test('admin layout and panel tokens are declared once at the root', () => {
  const rootBlocks = ruleBlocks(':root');
  assert.equal(rootBlocks.length, 1, 'app-styles.css must have one root token block');

  const expected = [
    '--admin-content-max-width',
    '--admin-content-gutter',
    '--admin-content-top-gap',
    '--admin-content-padding',
    '--admin-content-gutter-mobile',
    '--admin-content-padding-mobile',
    '--admin-content-top-gap-mobile',
    '--admin-panel-background',
    '--admin-panel-border',
    '--admin-panel-radius',
    '--admin-panel-padding',
    '--admin-panel-gap'
  ];

  for (const token of expected) {
    const matches = rootBlocks[0].match(new RegExp('(?:^|;)\\s*' + token + '\\s*:', 'g')) || [];
    assert.equal(matches.length, 1, token + ' must be declared exactly once');
  }
});

test('shared panel styling consumes the shared panel tokens', () => {
  const blocks = ruleBlocks('.panel');
  assert.equal(blocks.length, 1, 'the shared .panel base rule must be unique');

  for (const [property, token] of [
    ['background', '--admin-panel-background'],
    ['border', '--admin-panel-border'],
    ['border-radius', '--admin-panel-radius'],
    ['padding', '--admin-panel-padding'],
    ['margin-bottom', '--admin-panel-gap']
  ]) {
    assert.ok(blocks[0].includes('var(' + token + ')'), '.panel ' + property + ' must use ' + token);
  }
});

test('admin dashboard desktop and mobile containers use the shared layout tokens', () => {
  const blocks = ruleBlocks('.dashboard.admin-dashboard');
  assert.equal(blocks.length, 2, 'admin dashboard should have one base rule and one mobile override');

  const desktop = blocks[0];
  const mobile = blocks[1];
  for (const token of ['--admin-content-max-width', '--admin-content-gutter', '--admin-content-top-gap', '--admin-content-padding']) {
    assert.ok(desktop.includes('var(' + token + ')'), 'desktop container must use ' + token);
  }
  for (const token of ['--admin-content-gutter-mobile', '--admin-content-padding-mobile', '--admin-content-top-gap-mobile']) {
    assert.ok(mobile.includes('var(' + token + ')'), 'mobile container must use ' + token);
  }
});

test('parent and teacher presentation overrides remain role-scoped', () => {
  assert.equal(ruleBlocks('.parent-page .panel').length, 2,
    'parent panel overrides should remain limited to desktop and mobile rules');
  assert.equal(ruleBlocks('.teacher-page .teacher-class-panel').length, 1,
    'teacher class panel override must remain explicitly teacher-scoped');
  assert.equal(ruleBlocks('.teacher-page .panel').length, 0,
    'do not add a broad teacher panel override that changes all teacher panels');
});
