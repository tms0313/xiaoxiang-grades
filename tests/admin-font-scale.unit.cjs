const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
const dashboard = fs.readFileSync(path.join(__dirname, '..', 'app-admin-dashboard.js'), 'utf8');
const auth = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'visual-check.yml'), 'utf8');

const marker = '/* 管理端字級規範：一般內容固定 18px';
const start = css.indexOf(marker);
assert.ok(start >= 0, 'admin typography contract must exist');
const nextSection = css.indexOf('\n\n/*', start + marker.length);
const contract = css.slice(start, nextSection >= 0 ? nextSection : undefined);

test('admin typography uses 18px by default within the admin dashboard only', () => {
  assert.ok(contract.includes('#appRoot .admin-dashboard,'));
  assert.ok(contract.includes('#appRoot .admin-dashboard *,'));
  assert.ok(contract.includes('font-size:var(--admin-font-size) !important;'));
  assert.match(contract, /--admin-font-size:\s*18px/);
  assert.match(contract, /--admin-hint-font-size:\s*14px/);
  assert.doesNotMatch(contract, /\.parent-page|\.teacher-page/);
});

test('admin hint and annotation elements use 14px', () => {
  assert.match(contract, /#appRoot \.admin-dashboard small[\s\S]*?font-size:var\(--admin-hint-font-size\) !important;/);
  for (const selector of ['.score-edit-note', '.exam-calendar-hint', '.login-log-legend', '.term-roster-toolbar', '.muted', '.export-summary']) {
    assert.ok(contract.includes(selector), selector + ' must remain a 14px admin annotation');
  }
});

test('admin header and footer are marked separately from parent and teacher headers', () => {
  assert.match(dashboard, /class='topbar admin-topbar'/);
  assert.match(dashboard, /class='footer admin-footer'/);
  assert.match(contract, /#appRoot \.admin-topbar/);
  assert.match(contract, /#appRoot \.admin-footer/);
});

test('the admin font regression test runs in Visual Smoke Check CI', () => {
  assert.match(workflow, /node --check tests\/admin-font-scale\.unit\.cjs/);
  assert.match(workflow, /npm run test:admin-font-scale/);
});

test('admin content and navigation use ID-scoped overrides to outrank legacy selectors', () => {
  assert.match(contract, /#appRoot #adminContent/);
  assert.match(contract, /#appRoot #adminTabs/);
  assert.match(contract, /#appRoot #systemMessage/);
});

test('admin mobile typography explicitly keeps only 18px content and 14px annotations', () => {
  const mobileStart = contract.indexOf('/* 管理端手機版與桌面版採用相同字級');
  assert.ok(mobileStart >= 0, 'mobile typography contract must exist');
  const mobile = contract.slice(mobileStart);
  assert.match(mobile, /@media\s*\(max-width:\s*600px\)/);
  assert.ok(mobile.includes('#appRoot #adminContent *'));
  assert.ok(mobile.includes('font-size:18px !important;'));
  assert.ok(mobile.includes('font-size:14px !important;'));
  assert.ok(mobile.includes('#appRoot .admin-topbar'));
  assert.ok(mobile.includes('#appRoot .admin-footer'));
});

test('public login page remains outside the strict system-page font whitelist', () => {
  assert.ok(auth.includes('appRoot.classList.remove("standard-font-screen")'));
  assert.doesNotMatch(css, /\.login-page\s*,\s*\.login-page \*/);
  assert.doesNotMatch(css, /#clearLoginLogsButton/);
});

test('login and generic error screens use a scoped font contract without affecting parent or teacher pages', () => {
  assert.ok(auth.includes('appRoot.classList.remove("standard-font-screen")'));
  assert.ok(auth.includes('classList.remove("parent-page", "teacher-page")'));
  assert.ok(app.includes('appRoot.classList.remove("standard-font-screen")'));
  assert.ok(app.includes('appRoot.classList.add("standard-font-screen")'));
  assert.ok(css.includes('#appRoot.standard-font-screen,\n#appRoot.standard-font-screen * {\n  font-size:18px !important;'));
  assert.ok(css.includes('#appRoot.standard-font-screen .system-message,\n#appRoot.standard-font-screen .forgot-password,\n#appRoot.standard-font-screen .footer,\n#appRoot.standard-font-screen .muted {\n  font-size:14px !important;'));
});

test('teacher grade query uses only 18px content and 14px auxiliary text', () => {
  assert.match(css, /body\\.teacher-page #appRoot \\*,\\s*body\\.teacher-page \\.teacher-bottom-nav \\*[\\s\\S]*?font-size:18px !important;/);
  assert.match(css, /body\\.teacher-page #appRoot small,[\\s\\S]*?font-size:14px !important;/);
  assert.match(css, /body\\.teacher-page #appRoot strong[\\s\\S]*?font-weight: 600 !important;/);
});
