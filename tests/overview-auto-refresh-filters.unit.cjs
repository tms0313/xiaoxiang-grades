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
  vm.runInNewContext(
    source.slice(start, end) + '\nglobalThis.loaded = ' + name + ';',
    globals
  );
  return globals.loaded;
}

const controls = {
  overviewSearch: { value: '王小明' },
  overviewExam: { value: 'exam-1' },
  overviewClass: { value: '國二班' },
  overviewSubject: { value: '數學' },
  overviewStatus: { value: 'missing' }
};
const getFilters = loadFunction('getOverviewFiltersFromControls', {
  $: id => Object.prototype.hasOwnProperty.call(controls, id) ? controls[id] : null
});
const equalFilters = loadFunction('areOverviewFiltersEqual');

test('overview filter reader returns all five current control values', () => {
  assert.deepEqual({ ...getFilters() }, {
    search: '王小明',
    examId: 'exam-1',
    className: '國二班',
    subject: '數學',
    status: 'missing'
  });
});

test('overview filter reader preserves defaults when controls are absent', () => {
  const readDefaults = loadFunction('getOverviewFiltersFromControls', { $: () => null });
  assert.deepEqual({ ...readDefaults() }, {
    search: '',
    examId: '',
    className: '',
    subject: '',
    status: 'all'
  });
});

test('overview filter equality accepts identical snapshots', () => {
  const filters = { search: '', examId: 'e1', className: '國一班', subject: '國文', status: 'all' };
  assert.equal(equalFilters(filters, { ...filters }), true);
});

test('overview filter equality detects a change in each filter field', () => {
  const original = { search: '', examId: 'e1', className: '國一班', subject: '國文', status: 'all' };
  for (const field of Object.keys(original)) {
    const changed = { ...original, [field]: original[field] + '-changed' };
    assert.equal(equalFilters(original, changed), false, field + ' change must be detected');
  }
});

test('overview filter equality safely rejects null and non-object inputs', () => {
  const filters = { search: '', examId: '', className: '', subject: '', status: 'all' };
  assert.equal(equalFilters(null, filters), false);
  assert.equal(equalFilters(filters, null), false);
  assert.equal(equalFilters(undefined, filters), false);
  assert.equal(equalFilters(filters, 'invalid'), false);
});

test('auto refresh uses the shared reader for its snapshot and comparison', () => {
  const start = source.indexOf('function startOverviewAutoRefresh(');
  const end = source.indexOf('\n}', start) + 2;
  const refresh = source.slice(start, end);
  assert.match(refresh, /const currentFilters = getOverviewFiltersFromControls\(\)/);
  assert.match(refresh, /areOverviewFiltersEqual\(\s*currentFilters,\s*getOverviewFiltersFromControls\(\)\s*\)/);
  assert.doesNotMatch(refresh, /\$\("overview(Search|Exam|Class|Subject|Status)"\)/);
});
