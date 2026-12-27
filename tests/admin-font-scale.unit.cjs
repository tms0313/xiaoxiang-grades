const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const appStyles = fs.readFileSync(path.join(root, 'app-styles.css'), 'utf8');
const sharedStyles = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const attendanceSource = fs.readFileSync(path.join(root, 'attendance.js'), 'utf8');

const activeScripts = fs.readdirSync(root)
  .filter(file => file.endsWith('.js') && !file.startsWith('tests/'))
  .map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]);

function fontRules(source) {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/gs)].flatMap(match => {
    const selector = match[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    return [...match[2].matchAll(/font-size\s*:\s*([^;]+);/gi)].map(declaration => ({
      selector,
      value: declaration[1].trim()
    }));
  });
}

function isLoginRule(selector) {
  const normalized = selector
    .replace(/:not\(:has\(\.login-wrap\)\)|:not\(:has\(\.login-page\)\)/g, '');
  return /(^|[,\s])\.login-wrap(?:[.#\s:[\]]|$)|\.login-card|\.login-page/.test(normalized);
}

test('admin and teacher typography is controlled by one 20px baseline and one 16px note class', () => {
  const policy = appStyles.slice(appStyles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.length > 0, 'shared typography policy must be at the end of app-styles.css');
  assert.match(policy, /font-size:20px;/);
  assert.match(policy, /font-size:16px;/);
  assert.match(policy, /\.admin-feature-note/);
  assert.match(policy, /登入頁與正式家長查詢頁排除/);

  const invalid = [...fontRules(appStyles), ...fontRules(sharedStyles)].filter(rule => {
    if (isLoginRule(rule.selector)) return false;
    if (rule.selector.includes('.admin-feature-note')) return rule.value !== '16px';
    if (rule.selector.includes('.parent-')) return !['16px', '20px'].includes(rule.value);
    return rule.value !== '20px';
  });
  assert.deepEqual(invalid, [], 'admin/teacher pages must use the shared 20px baseline; only fixed grey notes use 16px');
});

test('login is the sole CSS typography exception; all parent and preview declarations stay within 16px/20px', () => {
  const outsideLogin = [...fontRules(appStyles), ...fontRules(sharedStyles)]
    .filter(rule => !isLoginRule(rule.selector));
  assert.ok(outsideLogin.length > 0);
  assert.deepEqual(
    outsideLogin.filter(rule => !['16px', '20px'].includes(rule.value)),
    [],
    'every non-login CSS font-size declaration must be 16px or 20px'
  );
  assert.match(appStyles, /\.login-card h1\s*\{[^}]*font-size:\s*24px/);
  assert.match(appStyles, /\.parent-subject-card \.parent-subject-scope-text\s*\{[^}]*font-size:\s*16px/);
  assert.doesNotMatch(appStyles, /body\.parent-page \.parent-subject-result-value\s*\{/);
  assert.doesNotMatch(appStyles, /body\.parent-page \.parent-subject-name\s*\{/);
  assert.doesNotMatch(sharedStyles, /body\.parent-page small\s*\{/);
});

test('no production CSS or JavaScript forces font size with !important', () => {
  for (const [name, source] of [
    ['app-styles.css', appStyles],
    ['style.css', sharedStyles],
    ...activeScripts
  ]) {
    assert.doesNotMatch(source, /font-size\s*:[^;}"']*!\s*important/i, name + ' must not force font size');
  }
});

test('production CSS and JavaScript do not use !important declarations or CSSOM priority overrides', () => {
  const forcedPriority = /!\s*important|\.setProperty\s*\([^)]*,\s*["']important["']\s*\)/i;
  for (const [name, source] of [
    ['app-styles.css', appStyles],
    ['style.css', sharedStyles],
    ...activeScripts
  ]) {
    assert.doesNotMatch(source, forcedPriority, name + ' must not force declarations with important priority');
  }
});

test('production page scripts do not embed font-size declarations', () => {
  for (const [name, source] of activeScripts) {
    assert.doesNotMatch(source, /font-size\s*:/i, name + ' must inherit typography from shared CSS');
  }
});

test('only fixed grey feature notes use the shared 16px class', () => {
  const noteFiles = [
    'app-admin-dashboard.js',
    'app-auth.js',
    'app-export.js',
    'app-monthly-attendance-review.js',
    'app-score-entry-bulk.js',
    'app-score-entry.js',
    'app-students.js',
    'app-teachers.js',
    'app-admin-audit.js',
    'app-overview.js',
    'app-alumni-mock.js',
    'app-guardians.js',
    'attendance.js',
    'app-teacher-dashboard.js'
  ];
  for (const file of noteFiles) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /admin-feature-note/, file + ' must use the shared fixed-note class');
  }
  assert.match(attendanceSource, /class='attendance-calendar-legend admin-feature-note'/);
  assert.match(fs.readFileSync(path.join(root, 'app-teacher-dashboard.js'), 'utf8'), /class='muted admin-feature-note'>目前顯示：/);
  assert.match(fs.readFileSync(path.join(root, 'app-overview.js'), 'utf8'), /overviewFilterHint' class='muted admin-feature-note/);
});

test('dynamic values and KPI labels are not misclassified as 16px feature notes', () => {
  const monthly = fs.readFileSync(path.join(root, 'app-monthly-attendance-review.js'), 'utf8');
  const scoreEntry = fs.readFileSync(path.join(root, 'app-score-entry.js'), 'utf8');
  const audit = fs.readFileSync(path.join(root, 'app-admin-audit.js'), 'utf8');
  const overview = fs.readFileSync(path.join(root, 'app-overview.js'), 'utf8');
  assert.doesNotMatch(monthly, /class='muted admin-feature-note' style='line-height:1\.2'>已檢閱/);
  assert.doesNotMatch(monthly, /class='muted admin-feature-note' style='line-height:1\.2'>尚未檢閱/);
  assert.doesNotMatch(scoreEntry, /id='weeklyScoreEntryStatus' class='muted admin-feature-note'/);
  assert.doesNotMatch(audit, /class='muted admin-feature-note' style='line-height:1\.2;font-weight:600'>已檢閱/);
  assert.match(overview, /scoreEditTitle[^<]*<\/h3><p>/);
  assert.match(overview, /class='score-edit-note admin-feature-note'/);
});
test('weekly score input and placeholder inherit the shared 20px control baseline', () => {
  assert.match(appStyles, /body:has\(#appRoot\)[\s\S]*?font-size:20px;/);
  assert.match(appStyles, /:is\(input, textarea\)::placeholder\s*\{\s*font-size:20px;/);
  assert.doesNotMatch(attendanceSource, /font-size\s*:/i);
});

test('admin parent preview and official parent page share student typography without legacy page-specific font overrides', () => {
  const adminSource = fs.readFileSync(path.join(root, 'app-admin-dashboard.js'), 'utf8');
  assert.match(adminSource, /admin-parent-preview-surface/);
  assert.match(appStyles, /登入頁與正式家長查詢頁排除/);
  assert.match(appStyles, /body:has\(#appRoot\)[\s\S]*?#appRoot \*/);
  assert.match(appStyles, /\.parent-subject-result-value/);
  assert.match(appStyles, /\.parent-subject-result-value \.parent-score-number/);
  assert.match(appStyles, /\.parent-subject-scope \{[^}]*font-size:16px/);
  assert.doesNotMatch(appStyles, /body\.parent-page \.parent-subject-result-value\s*\{/);
  assert.doesNotMatch(appStyles, /body\.parent-page \.topbar h1/);
});

test('parent attendance styles are defined in the shared stylesheet, not injected at runtime', () => {
  const parentSource = fs.readFileSync(path.join(root, 'app-parent.js'), 'utf8');
  assert.doesNotMatch(parentSource, /parentAttendanceSummaryStyles/);
  for (const selector of ['.parent-attendance-summary', '.parent-monthly-attendance', '.parent-attendance-summary-grid', '.parent-attendance-stat', '.parent-attendance-empty']) {
    assert.ok(appStyles.includes(selector), 'missing shared parent selector: ' + selector);
  }
});
test('official parent and admin preview student cards use the shared full-width centered frame', () => {
  assert.match(appStyles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;[^}]*margin:16px auto;/);
  assert.match(appStyles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});

test('completed monthly parent review button is gray and disabled', () => {
  assert.match(appStyles, /body\.parent-page \.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;[^}]*color:#64748b;/);
  assert.match(fs.readFileSync(path.join(root, 'app-monthly-attendance-review.js'), 'utf8'), /if \(existingResult\.data\) button\.classList\.add\("is-reviewed"\)/);
  assert.match(fs.readFileSync(path.join(root, 'app-monthly-attendance-review.js'), 'utf8'), /button\.classList\.add\("is-reviewed"\)/);
});
test('admin parent preview dashboard aligns within its surface without negative margins or overflow width', () => {
  assert.match(appStyles, /\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:0;[^}]*padding:0;[^}]*background:transparent;[^}]*box-shadow:none;/);
  assert.doesNotMatch(appStyles, /\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*width:calc\(100% \+/);
  assert.doesNotMatch(appStyles, /margin:30px 0 30px -28px/);
});

test('parent preview and official parent page share the same exam-scope badge styles', () => {
  assert.match(appStyles, /\.parent-subject-scope\s*\{/);
  assert.match(appStyles, /\.parent-subject-card \.parent-subject-scope-text\s*\{/);
  assert.doesNotMatch(appStyles, /body\.parent-page \.parent-subject-(?:scope|card \.parent-subject-scope-text)/);
  assert.match(fs.readFileSync(path.join(root, 'app-parent.js'), 'utf8'), /if \(previewMode\) content\.classList\.add\("parent-page"\)/);
});

test('admin topbar logout button keeps its red action styling above tab button defaults', () => {
  assert.match(appStyles, /\.admin-topbar \.logout-action\s*\{[^}]*background:\s*#a83e45;[^}]*color:\s*#fff;/);
  assert.match(appStyles, /\.admin-topbar \.logout-action:hover,[\s\S]*?\.admin-topbar \.logout-action:focus-visible\s*\{[^}]*background:\s*#c04d55;[^}]*color:\s*#fff;/);
});

test('all logged-in page dropdowns use a fixed 48px height; login remains excluded', () => {
  const rule = appStyles.match(/body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\) #appRoot select\s*\{([^}]*)\}/);
  assert.ok(rule, 'shared logged-in dropdown rule must exist outside any media query');
  assert.match(rule[1], /height:\s*48px/);
  assert.match(rule[1], /min-height:\s*48px/);
  assert.match(rule[1], /max-height:\s*48px/);
  assert.doesNotMatch(rule[1], /!important/i);
  assert.match(appStyles, /2026-12-27：所有登入後頁面下拉選單與按鈕統一48px[，；]登入頁維持原設計/);
  assert.match(appStyles, /\.admin-parent-preview-field > select\s*\{/);
  assert.match(appStyles, /\.parent-page/);
});


test('all authenticated single-line inputs and textareas use a fixed 48px height; login and non-text controls remain excluded', () => {
  const selector = 'body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="range"]):not([type="color"]), body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot textarea';
  const normalizedStyles = appStyles.replace(/\\s+/g, ' ');
  const normalizedSelector = selector.replace(/\\s+/g, ' ');
  const selectorStart = normalizedStyles.indexOf(normalizedSelector);
  assert.ok(selectorStart >= 0, 'shared authenticated text control rule must exist outside media queries');
  const ruleStart = normalizedStyles.indexOf('{', selectorStart);
  const ruleEnd = normalizedStyles.indexOf('}', ruleStart);
  const rule = normalizedStyles.slice(ruleStart + 1, ruleEnd);
  assert.match(rule, /height:48px/);
  assert.match(rule, /min-height:48px/);
  assert.match(rule, /max-height:48px/);
  assert.doesNotMatch(rule, /!important/i);
  assert.match(appStyles, /2026-12-27：所有登入後頁面單行輸入框與多行文字區統一48px/);
});

test('admin parent preview green exam-scope label is explicitly 16px', () => {
  assert.match(appStyles, /#appRoot \.admin-parent-preview-surface \.parent-subject-card \.parent-subject-scope-text\s*\{[^}]*font-size:\s*16px/);
});

test('preview and formal parent score typography match the requested 20px/16px contract', () => {
  assert.match(appStyles, /\.parent-subject-card \.parent-subject-scope-text\s*\{[^}]*font-size:16px/);
  assert.match(appStyles, /body:has\(#appRoot\)[\s\S]*?#appRoot \.admin-parent-preview-surface \.parent-subject-card \.parent-subject-scope-text\s*\{\s*font-size:16px/);
  assert.match(appStyles, /\.parent-page \.parent-subject-name\s*\{\s*font-size:20px/);
  assert.match(appStyles, /\.parent-page \.parent-subject-result-label\s*\{\s*font-size:20px/);
  assert.match(appStyles, /\.parent-page \.parent-subject-result-value\s*\{\s*font-size:20px/);
  assert.match(appStyles, /\.parent-page \.parent-class-highest-value\s*\{[^}]*font-size:20px/);
  assert.match(appStyles, /\.parent-page \.parent-subject-card \.parent-subject-scope-text\s*\{\s*font-size:16px/);
});

test('admin parent preview reuses the outer admin panel without a nested dashboard frame', () => {
  assert.match(appStyles, /\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*background:transparent;[^}]*box-shadow:none/);
  assert.match(appStyles, /\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*margin:0;[^}]*padding:0/);
});


test('teacher page bottom password/logout buttons and their labels remain 20px', () => {
  assert.match(appStyles, /body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\) #appRoot \.parent-bottom-nav \.parent-action-btn,\s*body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\) #appRoot \.parent-bottom-nav \.parent-action-btn span\s*\{\s*font-size:20px;/);
  assert.doesNotMatch(appStyles, /\.teacher-page\s+\.parent-bottom-nav\s+\.parent-action-btn\s*\{[^}]*font-size:16px/);
});

test('teacher and parent bottom password/logout actions and labels use 20px', () => {
  const footerStart = appStyles.indexOf('/* 2026-12-26：教師與家長頁底部');
  const footerEnd = appStyles.indexOf('body.parent-page .parent-brand h1', footerStart);
  assert.ok(footerStart >= 0 && footerEnd > footerStart, 'teacher and parent footer rule must exist');
  const footerRule = appStyles.slice(footerStart, footerEnd);
  assert.match(footerRule, /font-size:20px;/);
  assert.doesNotMatch(footerRule, /!important/);
});


test('all authenticated-page buttons and button inputs use a fixed 48px height; login remains excluded', () => {
  const selector = 'body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)) #appRoot :is(button, input[type="button"], input[type="submit"], input[type="reset"], .btn, .parent-action-btn, [role="button"])';
  const selectorStart = appStyles.indexOf(selector);
  assert.ok(selectorStart >= 0, 'shared authenticated button rule must exist outside media queries');
  const ruleStart = appStyles.indexOf('{', selectorStart);
  const ruleEnd = appStyles.indexOf('}', ruleStart);
  const rule = appStyles.slice(ruleStart + 1, ruleEnd);
  assert.match(rule, /height:48px/);
  assert.match(rule, /min-height:48px/);
  assert.match(rule, /max-height:48px/);
  assert.match(rule, /line-height:1\.2/);
  assert.doesNotMatch(rule, /!important/i);
  assert.match(appStyles, /登入後頁面下拉選單與按鈕統一48px[，；]登入頁維持原設計/);
});
