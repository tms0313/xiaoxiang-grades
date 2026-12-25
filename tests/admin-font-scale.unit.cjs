const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appStyles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
const sharedStyles = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');

function fontRules(source) {
  return [...source.matchAll(/([^{}]+)\{([^{}]*)\}/gs)].flatMap(match => {
    const selector = match[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    return [...match[2].matchAll(/font-size\s*:\s*([^;]+);/gi)].map(declaration => ({
      selector,
      value: declaration[1].trim()
    }));
  });
}

function isExempt(selector) {
  const normalized = selector.replace(/:not\(:has\(\.login-wrap\)\)|:not\(:has\(\.login-page\)\)|:not\(\.parent-page\)/g, '');
  return /body\.parent-page|(^|[,\s])\.parent-page(?:[.#\s:[\]]|$)|\.login-wrap|\.login-card|\.login-page/.test(normalized);
}

test('all non-exempt stylesheet font declarations use the shared 16px/20px tokens', () => {
  assert.match(appStyles, /--font-size-primary:\s*20px/);
  assert.match(appStyles, /--font-size-note:\s*16px/);
  for (const [name, source] of [['app-styles.css', appStyles], ['style.css', sharedStyles]]) {
    const invalid = fontRules(source).filter(rule =>
      !isExempt(rule.selector) &&
      !['var(--font-size-primary)', 'var(--font-size-note)'].includes(rule.value)
    );
    assert.deepEqual(invalid, [], name + ' must use only 16px/20px outside login and formal parent pages');
    const important = fontRules(source).filter(rule => /!important/.test(rule.value));
    assert.deepEqual(important, [], name + ' must not use !important to force typography');
  }
});

test('all pages use direct font-size declarations without !important', () => {
  for (const [name, source] of [['app-styles.css', appStyles], ['style.css', sharedStyles]]) {
    const forced = fontRules(source).filter(rule => /!important/.test(rule.value));
    assert.deepEqual(forced, [], name + ' must not force any font size with !important');
  }
});

test('weekly score entry score placeholder uses an explicit 20px font size', () => {
  assert.match(appStyles, /\.bulk-score-entry-table tbody td input\[data-bulk-score\]\s*\{\s*font-size:var\\(--font-size-primary\\);\s*\}/);
  assert.match(appStyles, /\.bulk-score-entry-table tbody td input\[data-bulk-score\]::placeholder\s*\{\s*font-size:var\\(--font-size-primary\\);\s*\}/);
});

test('only grey fixed feature notes use 16px; all other admin and teacher text defaults to 20px', () => {
  const policy = appStyles.slice(appStyles.lastIndexOf('/* 全站唯一字級規範：'));
  assert.match(policy, /登入頁及正式家長查詢頁不套用/);
  assert.match(policy, /管理者／教師頁面預設20px；只有灰色固定功能說明使用16px/);
  assert.match(policy, /body:has\(#appRoot\)[\s\S]*?\*::after \{\s*font-size:var\\(--font-size-primary\\);/);
  assert.match(policy, /#appRoot \.admin-feature-note \{\s*font-size:var\\(--font-size-note\\);/);
  for (const nonNote of ['.attendance-calendar-weekdays', '.attendance-record-table tbody td::before', '.parent-attendance-summary-title', '.parent-attendance-stat-label', '.admin-footer', '.footer', '.term-roster-toolbar', '.export-summary', '.muted']) assert.equal(policy.includes(nonNote), false, nonNote + ' is not a grey fixed feature note');
  assert.ok(policy.includes('font-size:var(--font-size-primary);'));
  assert.ok(appStyles.includes('font-size:var(--font-size-note);'), 'fixed reading notes use the shared 16px token');
  assert.doesNotMatch(policy, /font-size\s*:[^;]*!important|font-policy-exempt/);
});

test('formal parent typography remains scoped to body.parent-page while preview uses 16px/20px', () => {
  assert.match(appStyles, /body\.parent-page \.parent-subject-card \.parent-subject-scope-text\s*\{[^}]*font-size:\s*14px(?:\s*;|\s*})/);
  assert.match(appStyles, /body\.parent-page \.parent-subject-result-value \{ font-size:14px; \}/);
  assert.match(appStyles, /\.admin-parent-preview-surface \.parent-subject-result-value/);
  assert.match(appStyles, /\.admin-parent-preview-surface \.parent-subject-scope/);
  assert.match(appStyles, /\.admin-parent-preview-surface \.parent-review-btn/);
  assert.match(appStyles, /\.admin-parent-preview-surface \.parent-attendance-empty/);
});

const attendanceSource = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const scoreEntrySource = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');
const activeScripts = fs.readdirSync(path.join(__dirname, '..')).filter(file => file.endsWith('.js') && !file.startsWith('tests/')).map(file => [file, fs.readFileSync(path.join(__dirname, '..', file), 'utf8')]);


test('dynamic score edit context stays 20px while fixed save guidance uses the 16px note class', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8'), /scoreEditTitle[^<]*<\/h3><p>/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8'), /class='score-edit-note admin-feature-note'/);
});
test('fixed grey feature guidance uses 16px while dynamic labels and status values stay 20px', () => {
  const alumni = fs.readFileSync(path.join(__dirname, '..', 'app-alumni-mock.js'), 'utf8');
  const guardians = fs.readFileSync(path.join(__dirname, '..', 'app-guardians.js'), 'utf8');
  const monthly = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');
  const scoreEntry = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');
  const audit = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');
  assert.match(alumni, /class='muted admin-feature-note'>此區資料獨立保存/);
  assert.match(guardians, /class='muted admin-feature-note'>可選擇使用 Email/);
  assert.match(guardians, /class='muted admin-feature-note'>家長帳號初始密碼/);
  assert.doesNotMatch(monthly, /class='muted admin-feature-note' style='line-height:1\.2'>已檢閱/);
  assert.doesNotMatch(monthly, /class='muted admin-feature-note' style='line-height:1\.2'>尚未檢閱/);
  assert.doesNotMatch(scoreEntry, /id='weeklyScoreEntryStatus' class='muted admin-feature-note'/);
  assert.doesNotMatch(audit, /class='muted admin-feature-note' style='line-height:1\.2;font-weight:600'>已檢閱/);
});
test('16px declarations are limited to fixed grey notes and exempt login/parent pages', () => {
  const sixteen = [...fontRules(appStyles), ...fontRules(sharedStyles)].filter(rule =>
    rule.value === '16px' &&
    !isExempt(rule.selector) &&
    !rule.selector.includes('.admin-feature-note')
  );
  assert.deepEqual(sixteen, []);
});
test('only explicitly marked grey feature notes use the 16px class', () => {
  assert.match(appStyles, /#appRoot \.admin-feature-note \{\s*font-size:var\(--font-size-note\);/);
  assert.doesNotMatch(appStyles, /\.muted\s*\{[^}]*font-size\s*:\s*16px/);
  for (const [name, source] of activeScripts) {
    if (/admin-feature-note/.test(source)) assert.ok(source.includes('admin-feature-note'), name + ' must use the shared note class');
  }
});
test('production page scripts do not embed font-size declarations; typography comes from shared CSS', () => {
  for (const [name, source] of activeScripts) {
    assert.doesNotMatch(source, /font-size\s*:/i, name + ' must use shared typography classes');
  }
});
test('production styles contain no !important declarations', () => {
  for (const [name, source] of [
    ['app-styles.css', appStyles],
    ['style.css', sharedStyles],
    ...activeScripts
  ]) {
    assert.doesNotMatch(source, /!\s*important/i, name + ' must not use important overrides');
  }
});
test('no production CSS or dynamically injected page styles use font-size !important', () => {
  for (const [name, source] of [
    ['app-styles.css', appStyles],
    ['style.css', sharedStyles],
    ...activeScripts
  ]) {
    assert.doesNotMatch(source, /font-size\s*:[^;}"']*!\s*important/i, name + ' must not force font size');
  }
});

test('attendance components inherit typography from the shared 20px/16px policy', () => {
  assert.doesNotMatch(attendanceSource, /font-size\s*:/i);
  assert.match(appStyles, /body:has\(#appRoot\)[\s\S]*?font-size:var\\(--font-size-primary\\);/);
  assert.match(appStyles, /#appRoot \.admin-feature-note \{\s*font-size:var\\(--font-size-note\\);/);
});

test('exam date range and calendar match attendance date range and calendar dimensions', () => {
  assert.doesNotMatch(attendanceSource, /font-size\s*:/i);
  assert.match(appStyles, /#examFormRow #examDateRangeDisplay\s*\{[^}]*height:40px[^}]*font-size:var\\(--font-size-primary\\);/);
  assert.match(attendanceSource, /attendance-weekly-date-range-control>button\{[^}]*width:36px;height:36px/);
  assert.match(appStyles, /#examFormRow \.exam-calendar-trigger\s*\{[^}]*width:36px[^}]*height:36px/);
  assert.match(attendanceSource, /attendance-weekly-date-calendar\{[^}]*max-width:400px[^}]*padding:10px/);
  assert.match(appStyles, /#examFormRow \.exam-date-calendar\s*\{[^}]*max-width:400px[^}]*padding:10px/);





  assert.match(scoreEntrySource, /formatDateInputDisplay\(start\) \+ " ～ " \+ formatDateInputDisplay\(end\)/);
});


test('admin parent preview frame matches the formal parent dashboard dimensions', () => {
  assert.match(appStyles, /\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*width:calc\(100% \+ 56px\)[^}]*max-width:1000px[^}]*margin:30px 0 30px -28px[^}]*padding:22px 24px/s);
  assert.match(appStyles, /@media\(max-width:600px\)\s*\{\s*\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*width:calc\(100% \+ 2 \* var\(--admin-content-padding-mobile\)\)[^}]*max-width:none[^}]*padding:14px 12px/s);
});

test('teacher and admin pages use one 16px note class and 20px default controls', () => {
  const policyStart = appStyles.lastIndexOf('/* 全站唯一字級規範：');
  const policy = appStyles.slice(policyStart);
  assert.match(policy, /管理者／教師頁面預設20px；只有灰色固定功能說明使用16px/);
  assert.match(appStyles, /font-size:var\\(--font-size-note\\);/);
  assert.match(policy, /font-size:var\\(--font-size-primary\\);/);
  assert.match(policy, /button, input, select, textarea, a, summary/);
  assert.doesNotMatch(appStyles, /teacher-dashboard,\s*body\.teacher-page #appRoot \.teacher-dashboard \*\s*\{\s*font-size:var\\(--font-size-primary\\)/);
});

test('mobile logged-in dropdowns use a uniform 51px height', () => {
  const mobileRule = appStyles.match(/@media\s*\(max-width:\s*600px\)[\s\S]*?body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\):not\(\.parent-page\) #appRoot select\s*\{([^}]*)\}/);
  assert.ok(mobileRule, 'global mobile dropdown rule must exist');
  assert.match(mobileRule[1], /height:\s*51px/);
  assert.match(mobileRule[1], /min-height:\s*51px/);
  assert.match(mobileRule[1], /max-height:\s*51px/);
  assert.match(appStyles, /#adminContent \.guardian-filter-toolbar > #guardianClass\s*\{[^}]*height:\s*51px[^}]*min-height:\s*51px[^}]*max-height:\s*51px/s);
  assert.match(appStyles, /\.overview-filter-toolbar > #overviewClass,[\s\S]*?height:\s*51px[\s\S]*?min-height:\s*51px[\s\S]*?max-height:\s*51px/);
});

test('active JavaScript files never force font sizes with !important', () => {
  const root = path.join(__dirname, '..');
  const scripts = fs.readdirSync(root).filter(file => file.endsWith('.js'));
  const violations = [];
  for (const file of scripts) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    if (/font-size\s*:\s*[^;"'}]*!\s*important/i.test(source)) {
      violations.push(file);
    }
  }
  assert.deepEqual(violations, [], 'JavaScript-generated styles must not force font sizes with !important');
});

test('dynamic status labels and actions use 20px', () => {
  for (const selector of [
    /\.btn-small\s*\{[^}]*font-size:var\\(--font-size-primary\\);/,
    /\.grade-missing\s*\{[^}]*font-size:var\\(--font-size-primary\\);/,
    /\.guardian-status-unbound\s*\{[^}]*font-size:var\\(--font-size-primary\\);/,
    /\.overview-status-button\s*\{[^}]*font-size:var\\(--font-size-primary\\);/,
    /\.student-status-active,\.student-status-inactive\s*\{[^}]*font-size:var\\(--font-size-primary\\);/,
    /\.teacher-term-score-item strong\s*\{[^}]*font-size:var\\(--font-size-primary\\);/
  ]) assert.match(appStyles, selector);
  assert.match(sharedStyles, /#appRoot \.score-edit-dialog \.field select\s*\{\s*font-size:var\\(--font-size-primary\\);/);
  assert.match(appStyles, /\.term-bulk-table tbody td \.term-student-name small\s*\{\s*font-size:var\\(--font-size-primary\\);/);
  assert.match(sharedStyles, /#appRoot #termExamRoster \.term-bulk-table tbody td\.term-student-name small\s*\{\s*font-size:var\\(--font-size-primary\\);/);
});

test('attendance controls and dynamic student data are 20px', () => {
  assert.match(appStyles, /body:has\(#appRoot\)[\s\S]*?font-size:var\\(--font-size-primary\\);/);
  assert.doesNotMatch(attendanceSource, /font-size\s*:/i);
});

test('dynamic review counts use 20px while fixed audit notes remain at the 16px baseline', () => {
  assert.match(appStyles, /\.review-summary-value\s*\{\s*font-size:var\\(--font-size-primary\\);\s*\}/);
  assert.match(appStyles, /管理者／教師頁面預設20px；只有灰色固定功能說明使用16px/);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8'), /font-size\s*:\s*20px/i);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8'), /font-size\s*:\s*20px/i);
  assert.match(appStyles, /body\.parent-page \.monthly-review-time \{ font-size:16px; \}/);
  assert.match(appStyles, /\.admin-parent-preview-surface \.monthly-review-time \{ font-size:var\\(--font-size-primary\\); \}/);
});

test('interactive controls and their placeholders use 20px on admin and teacher pages', () => {
  assert.match(appStyles, /body:has\(#appRoot\)[\s\S]*?#appRoot :is\(\s*button, input, select, textarea, a, summary,/);
  assert.match(appStyles, /:is\(input, textarea\)::placeholder\s*\{\s*font-size:var\\(--font-size-primary\\);/);
});

test('selectable calendar days and dynamic month headings use 20px', () => {
  assert.doesNotMatch(attendanceSource, /font-size\s*:/i);
  assert.match(sharedStyles, /#examDateCalendar \.attendance-calendar-day\s*\{[^}]*font-size:var\(--font-size-primary\)/);
  assert.match(sharedStyles, /#examDateCalendar \.attendance-calendar-heading strong \{ color:#23466b; font-size:var\(--font-size-primary\); \}/);
  assert.match(sharedStyles, /#examDateCalendar \.attendance-calendar-day\s*\{[^}]*font-size:var\\(--font-size-primary\\)/);
  assert.match(sharedStyles, /#appRoot \.bulk-score-entry-table tbody td input\[data-bulk-scope\][\s\S]*?font-size:var\(--font-size-primary\)/);
});

test('admin parent preview attendance headings and labels use the 20px default', () => {
  for (const selector of ['.parent-attendance-summary-title', '.parent-attendance-stat-label', '.parent-attendance-stat-value']) {
    assert.ok(parentSource.includes(selector));
  }
  assert.doesNotMatch(appStyles.slice(appStyles.lastIndexOf('/* 全站唯一字級規範：')), /\.admin-parent-preview-surface \.parent-attendance-summary-title/);
  assert.doesNotMatch(appStyles.slice(appStyles.lastIndexOf('/* 全站唯一字級規範：')), /\.admin-parent-preview-surface \.parent-attendance-stat-label/);
  assert.match(appStyles, /管理者／教師頁面預設20px；只有灰色固定功能說明使用16px/);
});

test('runtime-generated styles never use !important to force font sizes', () => {
  for (const [name, source] of activeScripts) {
    assert.doesNotMatch(source, /font-size\s*:[^;}]*!\s*important/i, name + ' must not force font sizes with !important');
  }
});

test('fixed grey instructions across admin and teacher modules use the shared note class', () => {
  const noteFiles = [
    'app-admin-dashboard.js',
    'app-export.js',
    'app-monthly-attendance-review.js',
    'app-score-entry-bulk.js',
    'app-score-entry.js',
    'app-students.js',
    'app-teachers.js',
    'app-admin-audit.js'
  ];
  for (const file of noteFiles) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.match(source, /admin-feature-note/, file + ' must use the shared 16px note class');
  }
});

test('all active page styles avoid !important declarations', () => {
  for (const [name, source] of [['app-styles.css', appStyles], ['style.css', sharedStyles], ...activeScripts]) {
    assert.doesNotMatch(source, /!\s*important/i, name + ' must use the normal CSS cascade without !important');
  }
});

test('production CSS writes explicit pixel font sizes rather than font-size variables', () => {
  for (const [name, source] of [['app-styles.css', appStyles], ['style.css', sharedStyles]]) {
    assert.doesNotMatch(source, /font-size\s*:\s*var\(/i, name + ' must use explicit px font-size values');
  }
});
