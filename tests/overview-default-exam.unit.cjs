const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');
const start = source.indexOf('function getOverviewInitialExamId(');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'overview default exam helper must exist');

const sandbox = {};
vm.runInNewContext(
  source.slice(start, end) + '\nglobalThis.getOverviewInitialExamId = getOverviewInitialExamId;',
  sandbox
);
const getInitialExamId = sandbox.getOverviewInitialExamId;

test('defaults to the latest exam when opening the overview without preserved filters', () => {
  const exams = [{ id: 42 }, { id: 41 }, { id: 40 }];
  assert.equal(getInitialExamId(undefined, exams), '42');
});

test('preserves an explicitly selected exam when the overview is re-rendered', () => {
  const exams = [{ id: 42 }, { id: 41 }];
  assert.equal(getInitialExamId({ examId: '41' }, exams), '41');
});

test('preserves an explicit all-period selection instead of resetting it to latest', () => {
  const exams = [{ id: 42 }, { id: 41 }];
  assert.equal(getInitialExamId({ examId: '' }, exams), '');
});

test('returns all periods when there are no exams to select', () => {
  assert.equal(getInitialExamId(undefined, []), '');
  assert.equal(getInitialExamId(undefined, null), '');
});


function loadOverviewFunction(name, globals = {}) {
  const start = source.indexOf('function ' + name + '(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name + ' helper must exist');
  const sandbox = { ...globals };
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = ' + name + ';',
    sandbox
  );
  return sandbox.loaded;
}

function loadOverviewIndexes(fixtures) {
  return loadOverviewFunction('buildOverviewIndexes', {
    studentsCache: fixtures.students,
    studentsByIdCache: new Map(fixtures.students.map(student => [String(student.id), student])),
    scoresCache: fixtures.scores,
    missingExclusionsCache: fixtures.exclusions,
    studentSubjectsCache: fixtures.enrollments
  })();
}

const getMatchedStudentIds = loadOverviewFunction('getOverviewMatchedStudentIds');
const getScoreCandidates = loadOverviewFunction('getOverviewScoreCandidates');
const matchesScoreFilters = loadOverviewFunction('matchesOverviewScoreFilters');
const buildStatusRows = loadOverviewFunction('buildOverviewStatusRows');
const compareSortableRows = loadOverviewFunction('compareOverviewSortableRows');
const buildMissingRows = loadOverviewFunction('buildOverviewMissingRows');

test('overview indexes group registered scores by exam, class, and subject', () => {
  const indexes = loadOverviewIndexes({
    students: [
      { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班', is_active: true },
      { id: 's2', full_name: '林小華', student_code: '002', class_name: '國二班', is_active: true }
    ],
    scores: [
      { id: '1', student_id: 's1', exam_id: 'e1', subject: '數學', scope: ' 第一章 ', grade_level: '正常', score: 85 },
      { id: '2', student_id: 's2', exam_id: 'e1', subject: '英文', scope: 'Unit 1', grade_level: '正常', score: 90 },
      { id: '3', student_id: 's1', exam_id: 'e2', subject: '數學', scope: '第二章', grade_level: '正常', score: 75 }
    ],
    exclusions: [],
    enrollments: []
  });

  assert.equal(indexes.scoresByExam.get('e1').length, 2);
  assert.equal(indexes.scoresByClass.get('國一班').length, 2);
  assert.equal(indexes.scoresBySubject.get('數學').length, 2);
  assert.equal(indexes.studentSearchIndex.get('s1'), '王小明\u001f001'.toLowerCase());
  assert.equal(indexes.scoreKeys.has('e1\u001fs1\u001f數學\u001f第一章'), true);
});

test('registered groups ignore leave records and empty scopes while normalizing scope whitespace', () => {
  const indexes = loadOverviewIndexes({
    students: [
      { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班' },
      { id: 's2', full_name: '林小華', student_code: '002', class_name: '國一班' }
    ],
    scores: [
      { id: '1', student_id: 's1', exam_id: 'e1', subject: '數學', scope: ' 第一章 ', grade_level: '正常' },
      { id: '2', student_id: 's2', exam_id: 'e1', subject: '數學', scope: '第二章', grade_level: '正常' },
      { id: '3', student_id: 's1', exam_id: 'e1', subject: '英文', scope: '第三章', grade_level: '請假' },
      { id: '4', student_id: 's2', exam_id: 'e1', subject: '自然', scope: '   ', grade_level: '正常' }
    ],
    exclusions: [],
    enrollments: []
  });

  const groups = indexes.registeredGroupsByExam.get('e1');
  assert.equal(groups.size, 1);
  const mathGroup = groups.get('e1' + '\u001f' + '國一班' + '\u001f' + '數學');
  assert.deepEqual(Array.from(mathGroup.scopes), ['第一章', '第二章']);
  assert.equal(indexes.registeredGroupsByExam.has('e2'), false);
  assert.equal(indexes.scoreKeys.has('e1\u001fs1\u001f英文\u001f第三章'), true);
});

test('enrollment indexes include active students once and preserve exclusion keys', () => {
  const indexes = loadOverviewIndexes({
    students: [
      { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班', is_active: true },
      { id: 's2', full_name: '林小華', student_code: '002', class_name: '國一班', is_active: false },
      { id: 's3', full_name: '陳小美', student_code: '003', class_name: '國二班', is_active: true }
    ],
    scores: [],
    exclusions: [
      { exam_id: 'e1', student_id: 's1', subject: '數學', scope: ' 第一章 ' }
    ],
    enrollments: [
      { student_id: 's1', subject: '數學', is_active: true },
      { student_id: 's1', subject: '數學', is_active: true },
      { student_id: 's2', subject: '數學', is_active: true },
      { student_id: 's3', subject: '英文', is_active: false }
    ]
  });

  const mathGroup = indexes.enrolledStudentsByClassSubject.get('國一班\u001f數學');
  assert.equal(mathGroup.students.length, 1);
  assert.equal(String(mathGroup.students[0].id), 's1');
  assert.equal(indexes.enrolledStudentsByClassSubject.has('國二班\u001f英文'), false);
  assert.equal(indexes.exclusionKeys.has('e1\u001fs1\u001f數學\u001f第一章'), true);
});

test('student search matches either name or student code and respects class filter', () => {
  const students = [
    { id: 's1', full_name: '王小明', student_code: 'A001', class_name: '國一班' },
    { id: 's2', full_name: '林小華', student_code: 'B002', class_name: '國二班' },
    { id: 's3', full_name: '王小美', student_code: 'C003', class_name: '國一班' }
  ];
  const searchIndex = new Map([
    ['s1', '王小明\u001fa001'],
    ['s2', '林小華\u001fb002'],
    ['s3', '王小美\u001fc003']
  ]);

  assert.deepEqual(Array.from(getMatchedStudentIds('王小明', '', students, searchIndex)).sort(), ['s1']);
  assert.deepEqual(Array.from(getMatchedStudentIds('b002', '', students, searchIndex)).sort(), ['s2']);
  assert.deepEqual(Array.from(getMatchedStudentIds('王', '國一班', students, searchIndex)).sort(), ['s1', 's3']);
  assert.deepEqual(Array.from(getMatchedStudentIds('', '國二班', students, searchIndex)).sort(), ['s2']);
});

test('exam, class, and subject filters choose the smallest indexed candidate set and verify exact matches', () => {
  const e1 = [
    { id: '1', exam_id: 'e1', student_id: 's1', subject: '數學' },
    { id: '2', exam_id: 'e1', student_id: 's2', subject: '英文' },
    { id: '3', exam_id: 'e1', student_id: 's3', subject: '數學' }
  ];
  const byExam = new Map([['e1', e1]]);
  const byClass = new Map([['國一班', [e1[0], e1[1]]]]);
  const bySubject = new Map([['數學', [e1[0], e1[2]]]]);
  const byStudent = new Map([['s1', [e1[0], e1[2]]], ['s2', [e1[1]]]]);
  const indexes = {
    scoresByExam: byExam,
    scoresByClass: byClass,
    scoresBySubject: bySubject,
    scoresByStudent: byStudent
  };

  const matchedIds = new Set(['s1', 's2']);
  const candidates = getScoreCandidates('e1', '國一班', '數學', '王', matchedIds, e1, indexes);
  assert.equal(candidates.length, 2);
  assert.equal(matchesScoreFilters(candidates[0], 'e1', '數學', matchedIds), true);
  assert.equal(matchesScoreFilters(candidates[1], 'e1', '數學', matchedIds), false);
  assert.equal(matchesScoreFilters(e1[1], 'e1', '數學', matchedIds), false);
  assert.equal(matchesScoreFilters(e1[0], 'e2', '數學', matchedIds), false);
});

test('status filtering distinguishes missing, leave, absent, low, and all records', () => {
  const student = { class_name: '國一班' };
  const exam = { id: 'e1', end_date: '2026-11-20' };
  const makeRow = (id, gradeLevel, score, missing = false) => ({
    id, student, exam, missing,
    score: missing ? null : { grade_level: gradeLevel, score, subject: '數學', scope: '第一章' }
  });
  const rows = [
    makeRow('normal', '正常', 80),
    makeRow('low', '正常', 45),
    makeRow('leave', '請假', null),
    makeRow('absent', '缺考', 0),
    makeRow('missing', null, null, true)
  ];
  const scoreClass = score => score < 60 ? 'low-score' : 'normal-score';

  const all = buildStatusRows(rows, 'all', scoreClass);
  assert.equal(all.sortableRows.length, 5);
  assert.equal(all.missingCount, 1);
  assert.deepEqual(Array.from(buildStatusRows(rows, 'missing', scoreClass).sortableRows, x => x.item.id), ['missing']);
  assert.deepEqual(Array.from(buildStatusRows(rows, 'leave', scoreClass).sortableRows, x => x.item.id), ['leave']);
  assert.deepEqual(Array.from(buildStatusRows(rows, 'absent', scoreClass).sortableRows, x => x.item.id), ['absent']);
  assert.deepEqual(Array.from(buildStatusRows(rows, 'low', scoreClass).sortableRows, x => x.item.id), ['low']);
});

test('overview sorting prioritizes date, exam, class, registered scores, student code, then scope', () => {
  const collator = new Intl.Collator('zh-Hant', { numeric: true });
  const rows = [
    { id: 'older', date: '2026-11-01', examId: 'e1', className: '國一班', missing: false, studentCode: '1', scope: 'A' },
    { id: 'missing', date: '2026-11-20', examId: 'e1', className: '國一班', missing: true, studentCode: '1', scope: 'A' },
    { id: 'code2', date: '2026-11-20', examId: 'e1', className: '國一班', missing: false, studentCode: '2', scope: 'A' },
    { id: 'code10', date: '2026-11-20', examId: 'e1', className: '國一班', missing: false, studentCode: '10', scope: 'A' }
  ];
  rows.sort((a, b) => compareSortableRows(a, b, collator, collator));
  assert.deepEqual(rows.map(row => row.id), ['code2', 'code10', 'missing', 'older']);
});


test('missing comparison respects class, subject, enrollment, existing scores, and exclusions', () => {
  const students = [
    { id: 's1', class_name: '國一班', student_code: '001' },
    { id: 's2', class_name: '國一班', student_code: '002' },
    { id: 's3', class_name: '國二班', student_code: '003' }
  ];
  const keyOf = (...parts) => parts.map(value => String(value == null ? '' : value).trim()).join('\u001f');
  const mathKey = keyOf('國一班', '數學');
  const englishKey = keyOf('國二班', '英文');
  const indexes = {
    keyOf,
    registeredGroupsByExam: new Map([
      ['e1', new Map([
        ['math', { className: '國一班', subject: '數學', scopes: new Set(['Unit 1', 'Unit 2', 'Unit 3']) }],
        ['english', { className: '國二班', subject: '英文', scopes: new Set(['Lesson 1']) }]
      ])],
      ['e2', new Map([
        ['math', { className: '國一班', subject: '數學', scopes: new Set(['Unit 1']) }]
      ])]
    ]),
    enrolledStudentsByClassSubject: new Map([
      [mathKey, { students: [students[0], students[1], students[2]] }],
      [englishKey, { students: [students[2]] }]
    ]),
    scoreKeys: new Set([keyOf('e1', 's1', '數學', 'Unit 1')]),
    exclusionKeys: new Set([keyOf('e1', 's2', '數學', 'Unit 2')])
  };
  const exams = [{ id: 'e1' }, { id: 'e2' }];
  const result = buildMissingRows(exams, '國一班', '數學', new Set(['s1', 's2']), indexes);

  assert.equal(result.registeredGroupsCheckedCount, 3);
  assert.equal(result.matchedEnrolledGroupCount, 1);
  assert.equal(result.rows.length, 6);
  assert.equal(result.rows.some(row => row.student.id === 's3'), false);
  assert.equal(result.rows.some(row => row.subject === '英文'), false);
  assert.equal(result.rows.some(row => row.exam.id === 'e1' && row.student.id === 's1' && row.scope === 'Unit 1'), false);
  assert.equal(result.rows.some(row => row.exam.id === 'e1' && row.student.id === 's2' && row.scope === 'Unit 2'), false);
  assert.equal(result.rows.every(row => row.missing === true), true);
});


test('shared overview filter reader preserves every current filter value', () => {
  const values = {
    overviewSearch: '王小明',
    overviewExam: 'exam-2',
    overviewClass: '國二班',
    overviewSubject: '數學',
    overviewStatus: 'missing'
  };
  const filters = loadOverviewFunction('getOverviewFiltersFromControls', {
    $(id) {
      return Object.prototype.hasOwnProperty.call(values, id) ? { value: values[id] } : null;
    }
  })();
  assert.deepEqual(JSON.parse(JSON.stringify(filters)), {
    search: '王小明',
    examId: 'exam-2',
    className: '國二班',
    subject: '數學',
    status: 'missing'
  });
});

test('shared overview filter reader uses the original defaults when controls are absent', () => {
  const filters = loadOverviewFunction('getOverviewFiltersFromControls', { $: () => null })();
  assert.deepEqual(JSON.parse(JSON.stringify(filters)), {
    search: '',
    examId: '',
    className: '',
    subject: '',
    status: 'all'
  });
});
