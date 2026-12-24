const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function loadComparator() {
  const start = source.indexOf('function compareOverviewSortableRows(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, 'overview row comparator must exist');
  const context = {
    classCollator: new Intl.Collator('zh-Hant'),
    codeCollator: new Intl.Collator(undefined, { numeric: true })
  };
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = compareOverviewSortableRows;',
    context
  );
  return context.loaded;
}

const compareRows = loadComparator();

function row(date, examId = 'exam-1', className = '國三班', studentCode = 'G301', subject = '國文') {
  return { date, examId, className, subject, missing: false, studentCode, scope: '' };
}

test('weekly overview date ordering remains newest to oldest for canonical ISO dates', () => {
  const dates = ['2026-11-23', '2026-12-05', '2026-11-30', '2027-01-02'];
  const sorted = dates.slice().sort((a, b) => compareRows(
    row(a), row(b), new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
  ));
  assert.deepEqual(sorted, ['2027-01-02', '2026-12-05', '2026-11-30', '2026-11-23']);
});

test('date comparison avoids localeCompare while preserving other sort tie-breakers', () => {
  const start = source.indexOf('function compareOverviewSortableRows(');
  const end = source.indexOf('\n}', start) + 2;
  const comparatorSource = source.slice(start, end);
  assert.match(comparatorSource, /if \(a\.date !== b\.date\) return a\.date < b\.date \? 1 : -1;/);
  assert.match(comparatorSource, /a\.examId\.localeCompare\(b\.examId\)/);
  assert.match(comparatorSource, /classCollator\.compare\(a\.className, b\.className\)/);
  assert.match(comparatorSource, /codeCollator\.compare\(a\.studentCode, b\.studentCode\)/);
});

test('weekly overview groups by subject before sorting students within each subject', () => {
  const rows = [
    row('2026-12-12', 'exam-1', '國一班', 'A02', '英文'),
    row('2026-12-12', 'exam-1', '國一班', 'A01', '數學'),
    row('2026-12-12', 'exam-1', '國一班', 'A02', '國文'),
    row('2026-12-12', 'exam-1', '國一班', 'A01', '國文'),
    row('2026-12-12', 'exam-1', '國一班', 'A01', '英文'),
    row('2026-12-12', 'exam-1', '國一班', 'A02', '數學'),
    row('2026-12-12', 'exam-1', '國一班', 'A01', '自然')
  ];
  const sorted = rows.slice().sort((a, b) => compareRows(
    a, b, new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
  ));
  assert.deepEqual(
    sorted.map(item => item.subject + ':' + item.studentCode),
    [
      '國文:A01', '國文:A02',
      '數學:A01', '數學:A02',
      '英文:A01', '英文:A02',
      '自然:A01'
    ]
  );
});

test('weekly overview keeps class ordering ahead of subject ordering', () => {
  const rows = [
    row('2026-12-12', 'exam-1', '國二班', 'B01', '國文'),
    row('2026-12-12', 'exam-1', '國一班', 'A01', '自然'),
    row('2026-12-12', 'exam-1', '國一班', 'A01', '國文')
  ];
  const sorted = rows.slice().sort((a, b) => compareRows(
    a, b, new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
  ));
  assert.deepEqual(
    sorted.map(item => item.className + ':' + item.subject),
    ['國一班:國文', '國一班:自然', '國二班:國文']
  );
});


test('Grade 3 weekly overview orders mock scopes as A/B/C practice then A/B/C exam', () => {
  const scopes = [
    'B1~5題本(考)', 'C1~5題本(作)', 'A1~5題本(考)',
    'B1~5題本(作)', 'C1~5題本(考)', 'A1~5題本(作)'
  ];
  const rows = scopes.map((scope, index) => ({
    ...row('2026-12-12', 'exam-1', '國三班', 'G30' + (index + 1), '國文'),
    scope
  }));
  const sorted = rows.slice().sort((a, b) => compareRows(
    a, b, new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
  ));
  assert.deepEqual(
    sorted.map(item => item.scope),
    [
      'A1~5題本(作)', 'B1~5題本(作)', 'C1~5題本(作)',
      'A1~5題本(考)', 'B1~5題本(考)', 'C1~5題本(考)'
    ]
  );
});

test('Grade 1 and Grade 2 weekly overview keep their original student-first scope ordering', () => {
  for (const className of ['國一班', '國二班']) {
    const rows = [
      { ...row('2026-12-12', 'exam-1', className, 'G302', '國文'), scope: 'A1~5題本(作)' },
      { ...row('2026-12-12', 'exam-1', className, 'G301', '國文'), scope: 'B1~5題本(考)' }
    ];
    const sorted = rows.slice().sort((a, b) => compareRows(
      a, b, new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
    ));
    assert.deepEqual(sorted.map(item => item.studentCode), ['G301', 'G302']);
  }
});

test('Grade 3 sorts recognized scopes before unrecognized scope labels', () => {
  const rows = [
    { ...row('2026-12-12', 'exam-1', '國三班', 'G301', '國文'), scope: '其他範圍' },
    { ...row('2026-12-12', 'exam-1', '國三班', 'G302', '國文'), scope: 'A1~5題本(作)' }
  ];
  const sorted = rows.slice().sort((a, b) => compareRows(
    a, b, new Intl.Collator('zh-Hant'), new Intl.Collator(undefined, { numeric: true })
  ));
  assert.deepEqual(sorted.map(item => item.scope), ['A1~5題本(作)', '其他範圍']);
});
