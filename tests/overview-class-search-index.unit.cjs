const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadFunction(name, globals = {}) {
  const start = source.indexOf('function ' + name + '(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name + ' helper must exist');
  const sandbox = globals;
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = ' + name + ';',
    sandbox
  );
  return sandbox.loaded;
}

const getMatchedStudentIds = loadFunction('getOverviewMatchedStudentIds');
const getScoreCandidates = loadFunction('getOverviewScoreCandidates');
const overviewGlobals = {
  studentsCache: [],
  studentsByIdCache: new Map(),
  scoresCache: [],
  missingExclusionsCache: [],
  studentSubjectsCache: []
};
const buildIndexes = loadFunction('buildOverviewIndexes', overviewGlobals);

test('overview class index groups all students by their exact class name', () => {
  const students = [
    { id: 's1', full_name: '王小明', student_code: '001', class_name: '國一班', is_active: true },
    { id: 's2', full_name: '林小華', student_code: '002', class_name: '國二班', is_active: false },
    { id: 's3', full_name: '陳小美', student_code: '003', class_name: '國一班', is_active: true },
    { id: 's4', full_name: '無班級', student_code: '004', class_name: '', is_active: true }
  ];
  overviewGlobals.studentsCache = students;
  overviewGlobals.studentsByIdCache = new Map(students.map(student => [String(student.id), student]));
  overviewGlobals.scoresCache = [];
  overviewGlobals.missingExclusionsCache = [];
  overviewGlobals.studentSubjectsCache = [];
  const indexes = buildIndexes();

  assert.deepEqual(Array.from(indexes.studentsByClass.get('國一班'), student => student.id), ['s1', 's3']);
  assert.deepEqual(Array.from(indexes.studentsByClass.get('國二班'), student => student.id), ['s2']);
  assert.equal(indexes.studentsByClass.has(''), false);
});

test('class-filtered search scans only the selected class index and matches names', () => {
  const students = [
    { id: 's1', class_name: '國一班' },
    { id: 's2', class_name: '國二班' },
    { id: 's3', class_name: '國一班' }
  ];
  const searchIndex = new Map([
    ['s1', '王小明\u001f001'],
    ['s2', '王小華\u001f002'],
    ['s3', '林小美\u001f003']
  ]);
  const studentsByClass = new Map([
    ['國一班', [students[0], students[2]]],
    ['國二班', [students[1]]]
  ]);

  assert.deepEqual(
    Array.from(getMatchedStudentIds('王', '國一班', students, searchIndex, studentsByClass)),
    ['s1']
  );
});

test('class-filtered search still includes inactive students in the selected class', () => {
  const inactiveStudent = { id: 's2', class_name: '國二班', is_active: false };
  const ids = getMatchedStudentIds(
    '', '國二班',
    [{ id: 's1', class_name: '國一班' }, inactiveStudent],
    new Map([['s2', '林小華\u001f002']]),
    new Map([['國二班', [inactiveStudent]]])
  );
  assert.deepEqual(Array.from(ids), ['s2']);
});

test('search without a class filter continues to scan all students', () => {
  const students = [
    { id: 's1', class_name: '國一班' },
    { id: 's2', class_name: '國二班' }
  ];
  const ids = getMatchedStudentIds(
    '王', '', students,
    new Map([['s1', '王小明\u001f001'], ['s2', '林小華\u001f002']]),
    new Map([['國一班', [students[0]]], ['國二班', [students[1]]]])
  );
  assert.deepEqual(Array.from(ids), ['s1']);
});

test('student score index groups records by student ID', () => {
  const students = [
    { id: 's1', class_name: '國一班' },
    { id: 's2', class_name: '國二班' }
  ];
  overviewGlobals.studentsCache = students;
  overviewGlobals.studentsByIdCache = new Map(students.map(student => [String(student.id), student]));
  overviewGlobals.scoresCache = [
    { id: 'score-1', student_id: 's1', exam_id: 'e1', subject: '數學' },
    { id: 'score-2', student_id: 's1', exam_id: 'e2', subject: '英文' },
    { id: 'score-3', student_id: 's2', exam_id: 'e1', subject: '數學' }
  ];
  overviewGlobals.missingExclusionsCache = [];
  overviewGlobals.studentSubjectsCache = [];
  const indexes = buildIndexes();

  assert.deepEqual(
    Array.from(indexes.scoresByStudent.get('s1'), score => score.id),
    ['score-1', 'score-2']
  );
  assert.deepEqual(
    Array.from(indexes.scoresByStudent.get('s2'), score => score.id),
    ['score-3']
  );
});

test('student search uses the smaller matched-student score candidate set', () => {
  const studentScores = new Map([
    ['s1', [{ id: 'score-1', student_id: 's1' }]],
    ['s2', [{ id: 'score-2', student_id: 's2' }]]
  ]);
  const allScores = [
    { id: 'score-1', student_id: 's1' },
    { id: 'score-2', student_id: 's2' },
    { id: 'score-3', student_id: 's3' },
    { id: 'score-4', student_id: 's4' }
  ];
  const indexes = {
    scoresByExam: new Map(),
    scoresByClass: new Map(),
    scoresBySubject: new Map(),
    scoresByStudent: studentScores
  };

  const result = getScoreCandidates('', '', '', '王', new Set(['s1', 's2']), allScores, indexes);
  assert.deepEqual(Array.from(result, score => score.id), ['score-1', 'score-2']);
});

test('student search keeps a smaller exam candidate set instead of building a larger student set', () => {
  const examScores = [{ id: 'score-1', student_id: 's1' }];
  const allScores = [
    ...examScores,
    { id: 'score-2', student_id: 's2' },
    { id: 'score-3', student_id: 's3' }
  ];
  const indexes = {
    scoresByExam: new Map([['e1', examScores]]),
    scoresByClass: new Map(),
    scoresBySubject: new Map(),
    scoresByStudent: new Map([
      ['s1', examScores],
      ['s2', [{ id: 'score-2', student_id: 's2' }]]
    ])
  };

  const result = getScoreCandidates('e1', '', '', '王', new Set(['s1', 's2']), allScores, indexes);
  assert.strictEqual(result, examScores);
});

test('overview renderer passes the class index to matched-student lookup', () => {
  const start = source.indexOf('function renderOverview(');
  const end = source.indexOf('\n}', start) + 2;
  const renderer = source.slice(start, end);
  assert.match(renderer, /studentsByClass,/);
  assert.match(renderer, /search, className, studentsCache, studentSearchIndex, studentsByClass/);
});


test('student search builds a smaller candidate list in one pass without changing student order', () => {
  const first = [{ id: 'score-1', student_id: 's1' }, { id: 'score-2', student_id: 's1' }];
  const second = [{ id: 'score-3', student_id: 's2' }];
  const indexes = {
    scoresByExam: new Map(),
    scoresByClass: new Map(),
    scoresBySubject: new Map(),
    scoresByStudent: new Map([['s1', first], ['s2', second]])
  };
  const result = getScoreCandidates(
    '', '', '', '王', new Set(['s1', 's2']),
    [...first, ...second, { id: 'score-4', student_id: 's3' }],
    indexes
  );
  assert.deepEqual(Array.from(result, score => score.id), ['score-1', 'score-2', 'score-3']);
});

test('student search abandons its temporary candidate list when it is not smaller', () => {
  const allScores = [
    { id: 'score-1', student_id: 's1' },
    { id: 'score-2', student_id: 's2' }
  ];
  const indexes = {
    scoresByExam: new Map(),
    scoresByClass: new Map(),
    scoresBySubject: new Map(),
    scoresByStudent: new Map([
      ['s1', [allScores[0]]],
      ['s2', [allScores[1]]]
    ])
  };
  const result = getScoreCandidates('', '', '', '王', new Set(['s1', 's2']), allScores, indexes);
  assert.strictEqual(result, allScores);
});


test('student search with no matched students returns immediately without reading score indexes', () => {
  const indexes = new Proxy({}, {
    get() {
      throw new Error('score indexes must not be accessed for an empty student match');
    }
  });
  const allScores = [{ id: 'score-1', student_id: 's1' }];
  const result = getScoreCandidates('', '', '', '不存在的學生', new Set(), allScores, indexes);
  assert.deepEqual(Array.from(result), []);
});
