const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBlocks(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A selector can follow either a completed rule or an @media block opener.
  const pattern = new RegExp('(?:^|\\n)\\s*' + escaped + '\\s*\\{([^{}]*)\\}', 'g');
  return [...css.matchAll(pattern)].map(match => match[1]);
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

  for (const token of [
    '--admin-panel-background',
    '--admin-panel-border',
    '--admin-panel-radius',
    '--admin-panel-padding',
    '--admin-panel-gap'
  ]) {
    assert.ok(blocks[0].includes('var(' + token + ')'), '.panel must use ' + token);
  }
});

test('admin dashboard desktop and mobile containers use the shared layout tokens', () => {
  const blocks = ruleBlocks('.dashboard.admin-dashboard');
  assert.equal(blocks.length, 2, 'admin dashboard should have one base rule and one mobile override');

  for (const token of [
    '--admin-content-max-width',
    '--admin-content-gutter',
    '--admin-content-top-gap',
    '--admin-content-padding'
  ]) {
    assert.ok(blocks[0].includes('var(' + token + ')'), 'desktop admin container must use ' + token);
  }
  for (const token of [
    '--admin-content-gutter-mobile',
    '--admin-content-padding-mobile',
    '--admin-content-top-gap-mobile'
  ]) {
    assert.ok(blocks[1].includes('var(' + token + ')'), 'mobile admin container must use ' + token);
  }
});

test('parent and teacher presentation overrides remain role-scoped', () => {
  assert.equal(ruleBlocks('.parent-page .panel').length, 0,
    'parent page should inherit the shared panel rule without a duplicate override');
  assert.equal(ruleBlocks('.teacher-page .teacher-class-panel').length, 1,
    'teacher class panel override must remain explicitly teacher-scoped');
  assert.equal(ruleBlocks('.teacher-page .panel').length, 0,
    'do not add a broad teacher panel override that changes all teacher panels');
});

test('admin weekly overview keeps exam period column compact beside class column', () => {
  const desktopBlocks = ruleBlocks('.overview-table th:nth-child(1),.overview-table td:nth-child(1)');
  assert.equal(desktopBlocks.length, 1, 'desktop exam-period column rule must be unique');
  assert.match(desktopBlocks[0], /width:\s*16%/);
  assert.match(desktopBlocks[0], /min-width:\s*190px/);
  assert.match(desktopBlocks[0], /white-space:\s*nowrap/);

});


test('term exam roster input sizing is not redeclared by the shared bulk-entry rule', () => {
  const termInputSelector = '.term-bulk-table input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"])';
  assert.equal(css.split(termInputSelector).length - 1, 1,
    'term roster input sizing must remain in its dedicated base rule only');
});

test('mobile weekly overview filters use bounded two-column grid tracks', () => {
  const overview = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
  assert.match(overview, /class='toolbar overview-filter-toolbar'/);
  assert.match(overview, /class='overview-status-filters'/);

  const mobileStart = css.lastIndexOf('@media (max-width: 600px)');
  assert.notEqual(mobileStart, -1, 'mobile overview filter rules must be scoped to the mobile breakpoint');
  const mobileRules = css.slice(mobileStart);
  assert.match(mobileRules, /\.overview-filter-toolbar\s*\{[^}]*display:grid/s);
  assert.match(mobileRules, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(mobileRules, /#overviewSearch,\s*\.overview-filter-toolbar\s*>\s*\.overview-status-filters,\s*\.overview-filter-toolbar\s*>\s*\.muted\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/s);
  assert.match(mobileRules, /\.overview-status-filters\s*\{[^}]*display:grid/s);
  assert.match(mobileRules, /\.overview-filter-toolbar\s*>\s*\.overview-status-filters\s*>\s*#overviewStatus,\s*\.overview-filter-toolbar\s*>\s*\.overview-status-filters\s*>\s*#toggleExcludedReminders\s*\{[^}]*width:\s*100%/s);
});

// The guardian selector shares the existing mobile breakpoint to preserve legacy layout contracts.
test('mobile guardian class filter keeps 20px select text inside a 45px control', () => {
  const guardians = fs.readFileSync(path.join(__dirname, '..', 'app-guardians.js'), 'utf8');
  assert.match(guardians, /class='toolbar guardian-filter-toolbar'/);
  assert.match(guardians, /<select id='guardianClass'>/);

  const mobileStart = css.lastIndexOf('@media (max-width: 600px)');
  const mobileRules = css.slice(mobileStart);
  assert.match(mobileRules, /#adminContent \.guardian-filter-toolbar\s*>\s*#guardianClass\s*\{[^}]*height:\s*45px/s);
  assert.match(mobileRules, /#adminContent \.guardian-filter-toolbar\s*>\s*#guardianClass\s*\{[^}]*min-height:\s*45px/s);
  const typography = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(typography, /全站統一字級[\s\S]*?font-size:20px;/);
  assert.doesNotMatch(mobileRules, /#adminContent \.guardian-filter-toolbar\s*>\s*#guardianClass\s*\{[^}]*font-size:/s);
  assert.match(mobileRules, /#adminContent \.guardian-filter-toolbar\s*>\s*label\s*\{[^}]*align-items:\s*center/s);
});


test('new exam form save and clear buttons vertically center their labels', () => {
  const blocks = ruleBlocks('#examFormRow > button[type=submit], #examFormRow > button#examCancel');
  assert.equal(blocks.length, 1, 'save and clear buttons must share one alignment rule');
  assert.match(blocks[0], /display:\s*inline-flex/);
  assert.match(blocks[0], /align-items:\s*center/);
  assert.match(blocks[0], /justify-content:\s*center/);
  assert.match(blocks[0], /height:\s*45px/);
  assert.match(blocks[0], /line-height:\s*1\.2/);
  assert.doesNotMatch(blocks[0], /!important/);
});


test('all authenticated dropdowns and functional buttons use 45px while text fields remain 48px', () => {
  const selectSelector = 'body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot select';
  const buttonSelector = 'body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot :is(button, input[type="button"], input[type="submit"], input[type="reset"], .btn, .parent-action-btn, [role="button"])';
  const inputSelector = 'body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="range"]):not([type="color"]),\nbody:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot textarea';
  const select = ruleBlocks(selectSelector);
  const button = ruleBlocks(buttonSelector);
  const input = ruleBlocks(inputSelector);
  assert.equal(select.length, 1, 'authenticated dropdown rule must be unique');
  assert.equal(button.length, 1, 'authenticated functional button rule must be unique');
  assert.equal(input.length, 1, 'authenticated text input and textarea rule must be unique');
  for (const block of [select[0], button[0]]) {
    assert.match(block, /height:\\s*45px/);
    assert.match(block, /min-height:\\s*45px/);
    assert.match(block, /max-height:\\s*45px/);
    assert.doesNotMatch(block, /!important/);
  }
  assert.match(input[0], /height:\\s*48px/);
  assert.match(input[0], /min-height:\\s*48px/);
  assert.match(input[0], /max-height:\\s*48px/);
});
