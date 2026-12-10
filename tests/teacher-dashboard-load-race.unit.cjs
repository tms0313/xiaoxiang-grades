const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'app-teacher-dashboard.js'),
  'utf8'
);

test('teacher dashboard abandons stale score batches before appending results', () => {
  const loopStart = source.indexOf('for (let i = 0; i < teacherScoreQueries.length; i += teacherScoreConcurrency)');
  const awaitStart = source.indexOf('const batchResults = await Promise.all(', loopStart);
  const pushResults = source.indexOf('teacherScoreResults.push(...batchResults);', awaitStart);
  const loopEnd = source.indexOf('\n  }', pushResults);

  assert.ok(loopStart >= 0, 'teacher score batch loop must exist');
  assert.ok(awaitStart > loopStart, 'score batch must await its queries');
  assert.ok(pushResults > awaitStart, 'batch results must be collected');
  assert.ok(loopEnd > pushResults, 'score batch loop must close');

  const batchBlock = source.slice(awaitStart, pushResults);
  assert.match(
    batchBlock,
    /if \(requestId !== teacherDashboardRequestId\) return;/,
    'a stale request must return immediately after its current batch settles'
  );
});

test('teacher dashboard stale batch guard runs before error handling and cache writes', () => {
  const guardIndex = source.indexOf(
    'if (requestId !== teacherDashboardRequestId) return;',
    source.indexOf('const batchResults = await Promise.all(')
  );
  const errorHandlingIndex = source.indexOf(
    'for (const result of teacherScoreResults)',
    guardIndex
  );
  const cacheWriteIndex = source.indexOf(
    'teacherScoresCache = teacherScoreResults.flatMap',
    errorHandlingIndex
  );

  assert.ok(guardIndex >= 0, 'stale request guard must exist after score batch await');
  assert.ok(errorHandlingIndex > guardIndex, 'stale batch guard must precede query error handling');
  assert.ok(cacheWriteIndex > errorHandlingIndex, 'stale batch guard must precede shared score cache writes');
});


test('teacher term exam results are indexed once and preserve the first matching record', () => {
  assert.match(source, /var teacherTermExamScoresByKey = new Map\(\);/);
  assert.match(source, /function getTeacherTermExamScoreKey\(/);
  assert.match(source, /function getTeacherTermExamScore\(/);
  assert.match(
    source,
    /if \(!teacherTermExamScoresByKey\.has\(key\)\) teacherTermExamScoresByKey\.set\(key, record\);/,
    'duplicate keys must preserve the first record, matching Array.find() behavior'
  );
  assert.match(
    source,
    /teacherTermExamScoresCache\.forEach\(function \(record\)/,
    'the lookup index must be built once after the RPC results are loaded'
  );
});

test('teacher term exam rendering uses indexed lookups instead of scanning all records per student', () => {
  const renderStart = source.indexOf('function renderTeacherResults()');
  const renderBlock = source.slice(renderStart);
  assert.ok(renderStart >= 0, 'teacher result renderer must exist');
  assert.match(renderBlock, /getTeacherTermExamScore\(student\.id, selectedTermExam, subject\)/);
  assert.doesNotMatch(renderBlock, /teacherTermExamScoresCache\.find\(/);
  assert.doesNotMatch(renderBlock, /subjectTermScores\.find\(/);
});

test('teacher term exam selector options are deduplicated and sorted once per data load', () => {
  const helperStart = source.indexOf('const TEACHER_TERM_EXAM_COLLATOR =');
  const helperEnd = source.indexOf('// 依班級建立完整在學名冊索引', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'term exam option builder must exist');

  const sandbox = { Map, Array, Intl };
  require('node:vm').runInNewContext(
    source.slice(helperStart, helperEnd) +
    '\\nglobalThis.buildOptions = buildTeacherTermExamOptions;',
    sandbox
  );

  const options = sandbox.buildOptions([
    { academic_year: '2026', semester: '下學期', exam_number: 2 },
    { academic_year: '2025', semester: '上學期', exam_number: 1 },
    { academic_year: '2026', semester: '下學期', exam_number: 2 },
    { academic_year: '2026', semester: '上學期', exam_number: 1 }
  ]);
  assert.deepEqual(
    Array.from(options, item => [item.year, item.semester, item.examNumber]),
    [
      ['2025', '上學期', 1],
      ['2026', '上學期', 1],
      ['2026', '下學期', 2]
    ]
  );
});

test('teacher render reuses cached term exam options instead of rebuilding them from score rows', () => {
  assert.match(source, /var teacherTermExamOptionsCache = \[\];/);
  assert.match(source, /teacherTermExamOptionsCache = buildTeacherTermExamOptions\(teacherTermExamScoresCache\);/);
  const renderStart = source.indexOf('function renderTeacherResults()');
  const renderBlock = source.slice(renderStart);
  assert.match(renderBlock, /const teacherTermExamOptions = teacherTermExamOptionsCache;/);
  assert.doesNotMatch(renderBlock, /teacherTermExamScoresCache\.map\(/);
  assert.match(source, /teacherTermExamOptionsCache = \[\];[\s\S]*?function resetTeacherDashboardStateAfterLogout\(/);
});
