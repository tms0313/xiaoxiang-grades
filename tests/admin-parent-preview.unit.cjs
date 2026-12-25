const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const adminSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-dashboard.js'), 'utf8');
const monthlyReviewSource = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');

test('admin parent preview excludes students marked inactive and includes reactivated students', () => {
  assert.match(adminSource, /studentsCache \|\| \[\]\)\.filter\(student => student\.is_active !== false\)/);
  const activeStudents = [
    { id: 'active', is_active: true },
    { id: 'legacy-active', is_active: null },
    { id: 'left', is_active: false },
    { id: 'reactivated', is_active: true }
  ].filter(student => student.is_active !== false);
  assert.deepEqual(activeStudents.map(student => student.id), ['active', 'legacy-active', 'reactivated']);
});

test('admin parent preview selects a class first and limits the student selector to that class', () => {
  assert.match(adminSource, /id='adminParentPreviewClass'/);
  assert.match(adminSource, /id='adminParentPreviewStudent'/);
  assert.match(adminSource, /const classNames = Array\.from\(new Set\(students\.map\(student => String\(student\.class_name \|\| "未分班"\)\)\)\)/);
  assert.match(adminSource, /(?:const|let) classStudents = students\.filter/);
  assert.match(adminSource, /adminParentPreviewClassName = this\.value;[\s\S]*?adminParentPreviewStudentId = "";[\s\S]*?renderAdminParentPreview\(\)/);
});

test('admin preview uses the parent renderer but requires an admin role and a selected student', () => {
  assert.match(parentSource, /async function renderParentDashboard\(options\)/);
  assert.match(parentSource, /previewMode && \(!currentProfile \|\| currentProfile\.role !== "admin"\)/);
  assert.match(adminSource, /case "parentPreview": renderResult = renderAdminParentPreview\(\); break;/);
  assert.match(adminSource, /href='#admin\/parentPreview' data-tab='parentPreview'>家長頁面預覽/);
});

test('preview scopes parent page styles to its own container and rejects inactive students', () => {
  assert.match(parentSource, /student\.is_active !== false\)/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8'), /body\.parent-page \.parent-subject-result-value\s*\{\s*font-size:14px;\s*\}/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8'), /body:has\(#appRoot\)[\s\S]*?#appRoot \*/);
  assert.doesNotMatch(parentSource, /class='parent-subject-result-value' style='font-size:/);
  assert.match(parentSource, /if \(previewMode\) content\.classList\.add\("parent-page"\);\s*else document\.body\.classList\.add\("parent-page"\)/);
  assert.doesNotMatch(parentSource, /document\.body\.classList\.add\("parent-page"\);\s*\n\s*if \(previewMode\)/);
});

test('admin preview reuses one fresh class-score query for student scores and class-highest summary', () => {
  assert.match(parentSource, /const previewClassScoresPromise = previewMode[\s\S]*?fetchAllRows\(\(\) => db\.from\("scores"\)/);
  assert.match(parentSource, /previewClassScoresPromise\.then\(result => result\.error[\s\S]*?studentIds\.includes\(score\.student_id\)/);
  assert.match(parentSource, /buildAdminParentClassHighestScores\(studentIds, latestThreeExams, true, result\.data \|\| \[\]\)/);
  assert.match(parentSource, /Array\.isArray\(scoreRowsOverride\) \? scoreRowsOverride : \(scoresCache \|\| \[\]\)/);
});

test('admin preview bypasses the parent release gate and omits review controls', () => {
  assert.match(parentSource, /const released = previewMode \? true : isExamReleased\(exam\)/);
  assert.match(parentSource, /previewMode \|\| reviewExamIds\.length === 0 \|\| studentIds\.length === 0/);
  assert.match(parentSource, /const reviewRecord = previewMode \? null : findReviewRecord\(student, exam\)/);
  assert.match(parentSource, /const reviewButton = !previewMode && canReview/);
  assert.match(parentSource, /\(previewMode \? "" : "<div class='footer'>© 小象文教機構<\/div>" \+ buildParentBottomNav\(\)\)/);
  assert.match(monthlyReviewSource, /if \(adminPreviewMode\) \{[\s\S]*?section\.dataset\.monthlyReviewReady = "true";[\s\S]*?return;/);
  assert.match(adminSource, /即時顯示所選學生最新成績與出缺席資訊，不受家長端週六 18:00 成績開放時間限制/);
});

test('admin preview does not render monthly attendance review state or query review records', () => {
  assert.match(monthlyReviewSource, /if \(adminPreviewMode\) \{[\s\S]*?section\.dataset\.monthlyReviewReady = "true";[\s\S]*?return;/);
  assert.doesNotMatch(monthlyReviewSource.slice(monthlyReviewSource.indexOf("async function decorateParentMonthlySections"), monthlyReviewSource.indexOf("async function decorateParentMonthlySections") + 2200), /monthly_attendance_review_records/);
});


test('admin highest-score summary matches the parent RPC class, release, exclusion and Grade 3 value rules', () => {
  const start = parentSource.indexOf('function buildAdminParentClassHighestScores(');
  const end = parentSource.indexOf('\nasync function renderParentDashboard(', start);
  assert.ok(start >= 0 && end > start, 'admin summary helper must exist');
  const sandbox = {
    studentsCache: [
      { id: 'g1', class_name: '國一班' },
      { id: 'g2', class_name: '國一班' },
      { id: 'other', class_name: '國二班' },
      { id: 'g3a', class_name: '國三班' },
      { id: 'g3b', class_name: '國三班' }
    ],
    scoresCache: [
      { id: '1', student_id: 'g1', exam_id: 'e1', subject: '英文', scope: 'A', score: 80, correct_count: null, grade_level: 'B' },
      { id: '2', student_id: 'g2', exam_id: 'e1', subject: '英文', scope: 'A', score: 95, correct_count: null, grade_level: 'A' },
      { id: '3', student_id: 'other', exam_id: 'e1', subject: '英文', scope: 'A', score: 100, correct_count: null, grade_level: 'A++' },
      { id: '4', student_id: 'g2', exam_id: 'e1', subject: '英文', scope: '補考', score: 100, correct_count: null, grade_level: 'A++' },
      { id: '5', student_id: 'g2', exam_id: 'e1', subject: '數學', scope: 'A', score: 100, correct_count: null, grade_level: '缺考' },
      { id: '6', student_id: 'g3b', exam_id: 'e1', subject: '自然', scope: 'B', score: 99, correct_count: 33, grade_level: 'A' },
      { id: '7', student_id: 'g3b', exam_id: 'e1', subject: '數學', scope: 'B', score: 91, correct_count: 50, grade_level: 'A' },
      { id: '8', student_id: 'g2', exam_id: 'e2', subject: '英文', scope: 'A', score: 100, correct_count: null, grade_level: 'A++' }
    ],
    isExamReleasedAt: exam => exam.released
  };
  vm.runInNewContext(parentSource.slice(start, end) + '\nglobalThis.build = buildAdminParentClassHighestScores;', sandbox);
  const rows = sandbox.build(['g1', 'g3a'], [
    { id: 'e1', released: true },
    { id: 'e2', released: false }
  ]);
  const english = rows.find(row => row.student_id === 'g1' && row.subject === '英文');
  assert.equal(english.highest_score, 95);
  assert.equal(english.highest_grade_level, 'A');
  const science = rows.find(row => row.student_id === 'g3a' && row.subject === '自然');
  assert.equal(science.highest_score, 33);
  assert.equal(science.value_unit, '題');
  const math = rows.find(row => row.student_id === 'g3a' && row.subject === '數學');
  assert.equal(math.highest_score, 91);
  assert.equal(math.value_unit, '分');
  assert.equal(rows.some(row => row.exam_id === 'e2'), false);
  const livePreviewRows = sandbox.build(['g1'], [
    { id: 'e1', released: true },
    { id: 'e2', released: false }
  ], true);
  assert.equal(livePreviewRows.some(row => row.exam_id === 'e2'), true, 'admin preview shows scores before the parent release time');
});


test('admin parent preview uses only 16px and 20px without changing the formal parent page', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(adminSource, /id='adminParentPreviewSurface' class='admin-parent-preview-surface'/);
  const policyStart = styles.lastIndexOf('/* 全站統一字級：');
  const policy = styles.slice(policyStart);
  assert.match(policy, /管理者／教師頁面一般文字20px；灰色固定功能說明16px/);
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.doesNotMatch(styles, /#appRoot #adminContent #adminParentPreviewSurface[^{}]*\\{[^}]*font-size:/i);
  assert.match(parentSource, /if \(previewMode\) content\.classList\.add\("parent-page"\);\s*else document\.body\.classList\.add\("parent-page"\)/);
  assert.doesNotMatch(styles, /body\.parent-page[^{}]*adminParentPreviewSurface/);
});


test('leave and absent grade tags use the same alert colors', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.grade-absent,\.grade-leave\s*\{\s*color:#d32626; background:#fde8e8;/);
  assert.doesNotMatch(styles, /\.grade-leave\s*\{[^}]*background:#fff0cf/i);
});

test('admin parent preview class and student selectors stay grouped and readable on mobile', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(adminSource, /<div class='admin-parent-preview-field'>[\s\S]*?<label for='adminParentPreviewClass'>[\s\S]*?<select id='adminParentPreviewClass'>[\s\S]*?<\/div>[\s\S]*?<div class='admin-parent-preview-field'>[\s\S]*?<label for='adminParentPreviewStudent'>[\s\S]*?<select id='adminParentPreviewStudent'>/);
  assert.match(styles, /\.admin-parent-preview-toolbar\s*\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(styles, /\.admin-parent-preview-field > select\s*\{[^}]*height:46px;[^}]*min-height:46px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{\s*\.admin-parent-preview-toolbar\s*\{[^}]*grid-template-columns:minmax\(0,1fr\)/);
});


test('admin parent preview uses the current teaching week while formal parents retain the Saturday 18:00 release gate', () => {
  const start = parentSource.indexOf('function getParentAttendanceWeekPeriod(');
  const end = parentSource.indexOf('\n\n// 依學生直接彙總月出缺席資料', start);
  assert.ok(start >= 0 && end > start, 'attendance week period helper must exist');
  const sandbox = {};
  vm.runInNewContext(parentSource.slice(start, end) + '\nglobalThis.getPeriod = getParentAttendanceWeekPeriod;', sandbox);

  const friday = { year: '2026', month: '12', day: '25', hour: '10' };
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getPeriod(friday, true))),
    { start: '2026-12-21', end: '2026-12-26' },
    'admin preview on Friday shows the current Monday-to-Saturday teaching week'
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getPeriod(friday, false))),
    { start: '2026-12-14', end: '2026-12-19' },
    'formal parent page still shows the latest released week before Saturday 18:00'
  );

  const saturdayBeforeRelease = { year: '2026', month: '12', day: '26', hour: '17' };
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getPeriod(saturdayBeforeRelease, true))),
    { start: '2026-12-21', end: '2026-12-26' }
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getPeriod(saturdayBeforeRelease, false))),
    { start: '2026-12-14', end: '2026-12-19' }
  );
  const saturdayAfterRelease = { year: '2026', month: '12', day: '26', hour: '18' };
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.getPeriod(saturdayAfterRelease, false))),
    { start: '2026-12-21', end: '2026-12-26' }
  );
  assert.match(parentSource, /getParentAttendanceWeekPeriod\(taiwanToday, previewMode\)/);
});


test('parent attendance styles are centralized in shared stylesheet and preserve 16px/20px typography', () => {
  assert.doesNotMatch(parentSource, /parentAttendanceSummaryStyles/);
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-attendance-summary-title\s*\{/);
  assert.match(styles, /\.parent-attendance-stat-label\s*\{/);
  assert.match(styles, /\.parent-attendance-stat-value\s*\{/);
  assert.match(styles, /body\.parent-page \.parent-attendance-summary-title \{ font-size:20px; \}/);
  assert.match(styles, /body\.parent-page \.parent-attendance-stat-label \{ font-size:16px; \}/);
  assert.match(styles, /body\.parent-page \.parent-attendance-stat-value,[\s\S]*?font-size:20px;/);
});
test('all class-highest values keep score and grade badge on one unbroken line', () => {
  const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(parentSource, /parent-subject-result-value parent-class-highest-value/);
  assert.match(styles, /\.parent-page \.parent-class-highest-value\s*\{[^}]*display:flex;[^}]*flex-wrap:nowrap;[^}]*white-space:nowrap;[^}]*word-break:keep-all;/);
  assert.match(styles, /\.parent-page \.parent-class-highest-value \.grade-tag\s*\{[^}]*flex:0 0 auto;[^}]*white-space:nowrap;/);
  assert.match(styles, /\.parent-page \.parent-subject-result:has\(\.parent-class-highest-value\) \{ min-width:max-content; \}/);
});
test('grade-three class highest score and grade badge stay on one line', () => {
  const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(parentSource, /parent-highest-score-line/);
  assert.match(styles, /\.parent-highest-score-line\s*\{[^}]*display:inline-flex;[^}]*flex-wrap:nowrap;[^}]*white-space:nowrap;/);
  assert.match(styles, /grid-template-columns:minmax\(0,1fr\) minmax\(124px,44%\)/);
});
test('official parent student typography inherits the admin preview rules without overrides or !important', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value\s*\{[^}]*font-size:/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value \.grade-tag[^}]*font-size:/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
  assert.match(styles, /\.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;/);
  assert.match(styles, /parent-monthly-attendance/);
});
test('official parent student cards use shared preview typography and no legacy overrides', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.parent-subject-name\s*\{\s*font-size:20px;/);
  assert.match(styles, /\.parent-page \.parent-subject-scope,[\s\S]*?\.parent-page \.parent-attendance-stat-label \{ font-size:16px; \}/);
  assert.match(styles, /\.parent-page \.parent-subject-result-value,[\s\S]*?font-size:20px;/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /\.parent-page \.parent-subject-result-value\s*\{[^}]*flex-wrap:wrap/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent student typography inherits the admin preview rules without overrides or !important', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value\s*\{[^}]*font-size:/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value \.grade-tag[^}]*font-size:/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
  assert.match(styles, /\.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;/);
  assert.match(styles, /parent-monthly-attendance/);
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent student typography inherits the admin preview rules without overrides or !important', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value\s*\{[^}]*font-size:/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value \.grade-tag[^}]*font-size:/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
  assert.match(styles, /\.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;/);
  assert.match(styles, /parent-monthly-attendance/);
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('grade-three class highest score and grade badge stay on one line', () => {
  const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(parentSource, /parent-highest-score-line/);
  assert.match(styles, /\.parent-highest-score-line\s*\{[^}]*display:inline-flex;[^}]*flex-wrap:nowrap;[^}]*white-space:nowrap;/);
  assert.match(styles, /grid-template-columns:minmax\(0,1fr\) minmax\(124px,44%\)/);
});
test('official parent student typography inherits the admin preview rules without overrides or !important', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value\s*\{[^}]*font-size:/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value \.grade-tag[^}]*font-size:/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
  assert.match(styles, /\.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;/);
  assert.match(styles, /parent-monthly-attendance/);
});
test('official parent student cards use shared preview typography and no legacy overrides', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.parent-subject-name\s*\{\s*font-size:20px;/);
  assert.match(styles, /\.parent-page \.parent-subject-scope,[\s\S]*?\.parent-page \.parent-attendance-stat-label \{ font-size:16px; \}/);
  assert.match(styles, /\.parent-page \.parent-subject-result-value,[\s\S]*?font-size:20px;/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /\.parent-page \.parent-subject-result-value\s*\{[^}]*flex-wrap:wrap/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent student typography inherits the admin preview rules without overrides or !important', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value\s*\{[^}]*font-size:/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value \.grade-tag[^}]*font-size:/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
  assert.match(styles, /\.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;/);
  assert.match(styles, /parent-monthly-attendance/);
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent student typography inherits the admin preview rules without overrides or !important', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value\s*\{[^}]*font-size:/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value[^}]*font-size:18px/);
  assert.doesNotMatch(styles, /body\.parent-page \.parent-subject-result-value \.grade-tag[^}]*font-size:/);
  assert.doesNotMatch(styles, /font-size\s*:[^;}]+!important/i);
  assert.match(styles, /\.parent-review-btn:disabled\s*\{[^}]*background:#e2e7ec;/);
  assert.match(styles, /parent-monthly-attendance/);
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
test('official parent page and admin preview share the same student dashboard frame', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  assert.match(styles, /\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:1000px;[^}]*margin:30px auto;[^}]*padding:22px 24px;/);
  assert.match(styles, /@media\(max-width:600px\)\s*\{[\s\S]*?\.parent-page \.dashboard\s*\{[^}]*width:100%;[^}]*max-width:none;[^}]*margin:14px 0;[^}]*padding:14px 12px;/);
  assert.match(styles, /\.parent-page \.student-card\s*\{[^}]*box-sizing:border-box;[^}]*width:100%;[^}]*max-width:920px;/);
  assert.match(styles, /\.parent-page \.parent-score-list\s*\{[^}]*width:100%;[^}]*min-width:0;/);
});


test('authenticated system pages default to 20px with fixed notes at 16px; login and formal parent results are exempt', () => {
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
  const policy = styles.slice(styles.lastIndexOf('/* 全站統一字級：'));
  assert.ok(policy.includes('font-size:20px;'));
  assert.ok(styles.includes('font-size:16px;'), 'fixed reading notes retain 16px');
  assert.doesNotMatch(policy, /font-size:\s*(?:14|18)px/);
  assert.doesNotMatch(policy, /!important/);
  assert.match(styles, /登入頁與正式家長查詢頁排除/);
});


test('desktop and mobile rendered audits exempt login and formal parent results while covering teacher and admin parent preview', () => {
  const desktop = fs.readFileSync(path.join(__dirname, 'font-audit.spec.js'), 'utf8');
  const mobile = fs.readFileSync(path.join(__dirname, 'font-audit-mobile.spec.js'), 'utf8');
  for (const source of [desktop, mobile]) {
    assert.match(source, /\['parentPreview', '家長頁面預覽'\]/);
    assert.match(source, /!\['parent', 'public'\]\.includes\(row\.role\)[\s\S]*row\.fontSize === '16px' && !row\.noteContext/);
    assert.match(source, /\[\.\.\.controlRows, \.\.\.loginControlRows\]/);
  }
});
