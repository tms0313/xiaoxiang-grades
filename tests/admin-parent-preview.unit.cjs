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
  assert.match(parentSource, /if \(previewMode\) content\.classList\.add\("parent-page"\);\s*else document\.body\.classList\.add\("parent-page"\)/);
  assert.doesNotMatch(parentSource, /document\.body\.classList\.add\("parent-page"\);\s*\n\s*if \(previewMode\)/);
});

test('admin preview reuses one fresh class-score query for student scores and class-highest summary', () => {
  assert.match(parentSource, /const previewClassScoresPromise = previewMode[\s\S]*?fetchAllRows\(\(\) => db\.from\("scores"\)/);
  assert.match(parentSource, /previewClassScoresPromise\.then\(result => result\.error[\s\S]*?studentIds\.includes\(score\.student_id\)/);
  assert.match(parentSource, /buildAdminParentClassHighestScores\(studentIds, latestThreeExams, true, result\.data \|\| \[\]\)/);
  assert.match(parentSource, /Array\.isArray\(scoreRowsOverride\) \? scoreRowsOverride : \(scoresCache \|\| \[\]\)/);
});

test('preview obeys the same Saturday 18:00 release gate as the real parent page', () => {
  assert.match(parentSource, /function isExamReleased\(exam\)[\s\S]*?isExamReleasedAt\(exam, new Date\(\)\)/);
  assert.doesNotMatch(parentSource, /if \(previewMode === true\) return true/);
  assert.match(parentSource, /const released = isExamReleased\(exam\)/);
  assert.match(parentSource, /\.filter\(exam => isExamReleasedAt\(exam, new Date\(\)\)\)/);
  const previewStart = adminSource.indexOf("function renderAdminParentPreview()");
  const previewEnd = adminSource.indexOf("\nfunction renderAdminTab()", previewStart);
  assert.ok(previewStart >= 0 && previewEnd > previewStart, "admin parent preview renderer must exist");
  assert.doesNotMatch(adminSource.slice(previewStart, previewEnd), /不受家長端週六 18:00 開放時間限制/);
});

test('preview reads the same student and exam review records as the real parent page but remains read-only', () => {
  assert.match(parentSource, /const profileResult = previewMode\s*\? \{ data: \[\{ student_id: options\.studentId \}\], error: null \}/);
  assert.match(parentSource, /const reviewRecord = findReviewRecord\(student, exam\)/);
  assert.match(parentSource, /\.in\("exam_id", reviewExamIds\)[\s\S]*?\.in\("student_id", studentIds\)/);
  assert.doesNotMatch(parentSource, /query\.eq\("guardian_id", previewGuardianId\)/);
  assert.match(parentSource, /\(\(previewMode \|\| reviewRecord\) \? "disabled" : ""\)/);
  assert.match(parentSource, /const canReview = canParentReviewExam\(released\)/);
  assert.match(parentSource, /\(previewMode \? "" : buildParentBottomNav\(\)\)/);
  assert.match(parentSource, /if \(previewMode\) return;\s*\n\s*const nowTimestamp/);
  assert.match(parentSource, /if \(previewMode \|\| button\.disabled\) return/);
  assert.match(parentSource, /if \(!previewMode\) bindParentActionButtons\(\)/);
});

test('admin parent preview shows monthly attendance review status as read-only', () => {
  assert.match(monthlyReviewSource, /\["parent", "admin"\]\.includes\(currentProfile\.role\)/);
  assert.match(monthlyReviewSource, /adminPreviewMode\s*\?\s*!!section\.closest\("\.admin-parent-preview-surface"\)/);
  assert.match(monthlyReviewSource, /if \(adminPreviewMode\) \{[\s\S]*?parentStudents = \(studentsCache \|\| \[\]\)/);
  assert.match(monthlyReviewSource, /button\.disabled = adminPreviewMode \|\| !!existingResult\.data/);
  assert.match(monthlyReviewSource, /if \(adminPreviewMode \|\| button\.disabled\) return/);
  assert.match(monthlyReviewSource, /from\("monthly_attendance_review_records"\)/);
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
  assert.equal(livePreviewRows.some(row => row.exam_id === 'e2'), false, 'admin preview hides scores until the parent release time');
});
