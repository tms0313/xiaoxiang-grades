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
  return /body\.parent-page|\.login-wrap|\.login-card|\.login-page/.test(selector);
}

test('all non-exempt stylesheet font declarations use 16px or 20px without important overrides', () => {
  for (const [name, source] of [['app-styles.css', appStyles], ['style.css', sharedStyles]]) {
    const invalid = fontRules(source).filter(rule =>
      !isExempt(rule.selector) &&
      !['16px', '20px', 'inherit'].includes(rule.value)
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
  assert.match(appStyles, /\.bulk-score-entry-table tbody td input\[data-bulk-score\]\s*\{\s*font-size:20px;\s*\}/);
  assert.match(appStyles, /\.bulk-score-entry-table tbody td input\[data-bulk-score\]::placeholder\s*\{\s*font-size:20px;\s*\}/);
});

test('one global 16px/20px policy covers admin, teacher and admin parent preview pages', () => {
  const policy = appStyles.slice(appStyles.lastIndexOf('/* 全站唯一字級規範：'));
  assert.match(policy, /登入頁（.login-wrap／.login-page）與正式家長成績查詢頁（body.parent-page）完全排除/);
  assert.match(policy, /只允許 20px／16px/);
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(policy.includes('font-size:16px;'));
  assert.doesNotMatch(policy, /!important|font-policy-exempt/);
});

test('formal parent typography remains scoped to body.parent-page while preview uses 16px/20px', () => {
  assert.match(appStyles, /body\.parent-page \.parent-subject-card \.parent-subject-scope-text\s*\{[^}]*font-size:\s*14px(?:\s*;|\s*})/);
  assert.match(parentSource, /body\.parent-page \.parent-subject-result-value\{font-size:14px\}/);
  assert.match(parentSource, /\.admin-parent-preview-surface \.parent-subject-result-value\{font-size:20px\}/);
  assert.match(parentSource, /\.admin-parent-preview-surface \.parent-attendance-empty[^"]*font-size:16px/);
});

const attendanceSource = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const scoreEntrySource = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry.js'), 'utf8');

test('exam date range and calendar match attendance date range and calendar dimensions', () => {
  assert.match(attendanceSource, /attendance-weekly-date-range-control input\{[^}]*height:40px[^}]*font-size:20px/);
  assert.match(appStyles, /#examFormRow #examDateRangeDisplay\s*\{[^}]*height:40px[^}]*font-size:20px/);
  assert.match(attendanceSource, /attendance-weekly-date-range-control>button\{[^}]*width:36px;height:36px/);
  assert.match(appStyles, /#examFormRow \.exam-calendar-trigger\s*\{[^}]*width:36px[^}]*height:36px/);
  assert.match(attendanceSource, /attendance-weekly-date-calendar\{[^}]*max-width:400px[^}]*padding:10px/);
  assert.match(appStyles, /#examFormRow \.exam-date-calendar\s*\{[^}]*max-width:400px[^}]*padding:10px/);
  assert.match(attendanceSource, /attendance-calendar-heading strong\{[^}]*font-size:20px/);
  assert.match(attendanceSource, /attendance-calendar-weekdays\{[^}]*font-size:16px/);
  assert.match(attendanceSource, /attendance-calendar-day\{[^}]*height:44px[^}]*font-size:16px/);
  assert.match(scoreEntrySource, /formatDateInputDisplay\(start\) \+ " ～ " \+ formatDateInputDisplay\(end\)/);
});


test('admin parent preview frame matches the formal parent dashboard dimensions', () => {
  assert.match(appStyles, /\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*width:calc\(100% \+ 56px\)[^}]*max-width:1000px[^}]*margin:30px 0 30px -28px[^}]*padding:22px 24px/s);
  assert.match(appStyles, /@media\(max-width:600px\)\s*\{\s*\.admin-parent-preview-surface > \.dashboard\s*\{[^}]*width:calc\(100% \+ 2 \* var\(--admin-content-padding-mobile\)\)[^}]*max-width:none[^}]*padding:14px 12px/s);
});

test('teacher score page uses 20px for all visible text except student ID at 16px', () => {
  const policyStart = appStyles.lastIndexOf('/* 全站唯一字級規範：');
  const baselineRule = appStyles.indexOf('body:has(#appRoot):not(:has(.login-wrap)):not(:has(.login-page)):not(.parent-page),', policyStart);
  assert.ok(policyStart >= 0 && baselineRule > policyStart, 'global 20px baseline must be active, not inside a comment');
  assert.match(appStyles.slice(policyStart, baselineRule), /只允許 20px／16px[\s\S]*?\*\//);
  assert.match(appStyles, /body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\):not\(\.parent-page\):not\(:has\(\.teacher-page\)\) :is\(/);
  assert.match(appStyles, /\.teacher-scope-heading\s*\{[^}]*font-size:20px/);
  assert.match(appStyles, /\.teacher-score-value \.grade-tag\s*\{[^}]*font-size:20px/);
  assert.match(appStyles, /body\.teacher-page #appRoot \.teacher-score-value \.grade-tag\s*\{\s*font-size:20px;\s*\}/, 'teacher leave/absent status tags must remain 20px');
  assert.match(appStyles, /body\.teacher-page #appRoot \.teacher-score-student small\s*\{\s*font-size:16px;\s*\}/);
  assert.match(appStyles, /\.parent-bottom-nav \.parent-action-btn\s*\{[^}]*font-size:20px/);
  assert.match(appStyles, /\.teacher-toolbar/);
});


test('mobile logged-in dropdowns use a uniform 51px height', () => {
  const mobileRule = appStyles.match(/@media\s*\(max-width:\s*600px\)[\s\S]*?body:has\(#appRoot\):not\(:has\(\.login-wrap\)\):not\(:has\(\.login-page\)\):not\(\.parent-page\) #appRoot select\s*\{([^}]*)\}/);
  assert.ok(mobileRule, 'global mobile dropdown rule must exist');
  assert.match(mobileRule[1], /height:\s*51px/);
  assert.match(mobileRule[1], /min-height:\s*51px/);
  assert.match(mobileRule[1], /max-height:\s*51px/);
  assert.match(appStyles, /#adminContent \.guardian-filter-toolbar > #guardianClass\s*\{[^}]*height:\s*51px !important[^}]*min-height:\s*51px !important[^}]*max-height:\s*51px !important/s);
  assert.match(appStyles, /\.overview-filter-toolbar > #overviewClass,[\s\S]*?height:\s*51px !important[\s\S]*?min-height:\s*51px !important[\s\S]*?max-height:\s*51px !important/);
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

test('attendance controls are 20px while fixed student identifiers and names are 16px', () => {
  assert.match(attendanceSource, /attendance-record-table select,.attendance-record-table input\{[^}]*font-size:20px/);
  assert.match(attendanceSource, /attendance-record-table tbody td:nth-child\(1\),.attendance-record-table tbody td:nth-child\(2\)\{font-size:16px\}/);
});

test('read-only review summary values use the shared 16px helper rule', () => {
  assert.ok(appStyles.includes('  .review-summary-value,'));
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8'), /font-size\s*:\s*20px/i);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8'), /font-size\s*:\s*20px/i);
});

test('interactive controls and their placeholders use 20px on admin and teacher pages', () => {
  assert.match(appStyles, /#appRoot :is\(button, input, select, textarea, a, \[role="button"\], \[role="combobox"\]\)\s*\{\s*font-size:20px;/);
  assert.match(appStyles, /:is\(input, textarea\)::placeholder\s*\{\s*font-size:20px;/);
});

test('selectable calendar days use 20px while fixed calendar headings use 16px', () => {
  assert.match(attendanceSource, /attendance-calendar-heading strong\{[^}]*font-size:16px/);
  assert.match(attendanceSource, /attendance-calendar-day\{[^}]*font-size:20px/);
  assert.match(appStyles, /#appRoot #examDateCalendar \.attendance-calendar-heading strong \{ font-size:16px; \}/);
  assert.match(appStyles, /#appRoot #examDateCalendar \.attendance-calendar-day\s*\{\s*font-size:20px/);
});

test('admin parent preview read-only attendance summary uses 16px', () => {
  for (const selector of ['.parent-attendance-summary-title', '.parent-attendance-stat-label', '.parent-attendance-stat-value']) {
    assert.ok(appStyles.includes(selector + ',') || appStyles.includes(selector + '\n'));
  }
});
