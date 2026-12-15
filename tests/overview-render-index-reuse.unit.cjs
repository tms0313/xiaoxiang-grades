const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

test('weekly overview score rows reuse student and exam objects already attached to each result', () => {
  const renderStart = source.indexOf('function renderOverviewPage()');
  const renderEnd = source.indexOf('\n  // 搜尋學生集合', renderStart);
  assert.ok(renderStart >= 0 && renderEnd > renderStart, 'overview page renderer must exist');
  const renderer = source.slice(renderStart, renderEnd);

  assert.match(
    renderer,
    /buildOverviewRow\(item\.score, item\.student, item\.exam, showExamRange\)/,
    'score row rendering must reuse the student and exam references on the filtered row'
  );

  const rowBuilderStart = source.indexOf('function buildOverviewRow(');
  const rowBuilderEnd = source.indexOf('\n}\n\nfunction renderOverview(', rowBuilderStart) + 2;
  assert.ok(rowBuilderStart >= 0 && rowBuilderEnd > rowBuilderStart, 'score row builder must exist');
  const rowBuilder = source.slice(rowBuilderStart, rowBuilderEnd);

  assert.match(rowBuilder, /function buildOverviewRow\(score, student, exam, showExamRange\)/);
  assert.doesNotMatch(rowBuilder, /getStudent\(|getExam\(/);
});

test('both score and missing overview rows retain pre-resolved student and exam references', () => {
  const rendererStart = source.indexOf('function renderOverview(');
  const rendererEnd = source.indexOf('\n}', rendererStart) + 2;
  assert.ok(rendererStart >= 0 && rendererEnd > rendererStart, 'overview renderer must exist');
  const renderer = source.slice(rendererStart, rendererEnd);

  assert.match(renderer, /nextBaseRows\.push\(\{\s*score:\s*score,\s*student:\s*student,\s*exam:\s*exam\s*\}\)/);
  assert.match(source, /rows\.push\(\{\s*missing:\s*true,\s*student:\s*student,\s*exam:\s*selectedExam/);
});
