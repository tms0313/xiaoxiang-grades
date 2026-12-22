const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf('function ' + name + '(');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start, name + ' must exist in app-overview.js');
  return source.slice(start, end);
}

function createHarness(options = {}) {
  const controls = {
    overviewSearch: { value: '王小明' },
    overviewExam: { value: 'exam-1' },
    overviewClass: { value: '國二班' },
    overviewSubject: { value: '數學' },
    overviewStatus: { value: 'missing' },
    overviewRows: {}
  };
  let intervalCallback = null;
  let resolveRefresh;
  let refreshCalls = 0;
  const renders = [];
  const scrollCalls = [];
  const errors = [];

  const context = {
    $: id => Object.prototype.hasOwnProperty.call(controls, id) ? controls[id] : null,
    document: { visibilityState: options.visibilityState || 'visible' },
    activeTab: options.activeTab || 'overview',
    overviewAutoRefreshGeneration: 0,
    overviewAutoRefreshBusy: false,
    overviewAutoRefreshTimer: null,
    overviewCurrentPage: 3,
    setInterval: callback => { intervalCallback = callback; return 1; },
    clearInterval: () => {},
    stopOverviewAutoRefresh() {
      this.overviewAutoRefreshGeneration += 1;
      this.overviewAutoRefreshBusy = false;
    },
    refreshOverviewData() {
      refreshCalls += 1;
      return new Promise(resolve => { resolveRefresh = resolve; });
    },
    window: {
      scrollY: 246,
      scrollTo: (...args) => scrollCalls.push(args)
    },
    renderOverview: (...args) => renders.push(args),
    console: { error: (...args) => errors.push(args) }
  };

  vm.createContext(context);
  vm.runInContext(
    extractFunction('getOverviewFiltersFromControls') + '\n' +
    extractFunction('areOverviewFiltersEqual') + '\n' +
    extractFunction('startOverviewAutoRefresh'),
    context
  );

  return {
    context,
    controls,
    renders,
    scrollCalls,
    errors,
    tick: () => {
      assert.equal(typeof intervalCallback, 'function', 'auto-refresh interval must be registered');
      return intervalCallback();
    },
    resolveRefresh: value => {
      assert.equal(typeof resolveRefresh, 'function', 'refresh request must have started');
      resolveRefresh(value);
    },
    get refreshCalls() { return refreshCalls; }
  };
}

test('auto refresh renders with the captured filters when controls remain unchanged', async () => {
  const harness = createHarness();
  harness.context.startOverviewAutoRefresh();

  const pending = harness.tick();
  harness.resolveRefresh(true);
  await pending;

  assert.equal(harness.renders.length, 1);
  assert.deepEqual({ ...harness.renders[0][0] }, {
    search: '王小明',
    examId: 'exam-1',
    className: '國二班',
    subject: '數學',
    status: 'missing'
  });
  assert.equal(harness.renders[0][1], false);
  assert.equal(harness.renders[0][2], 3);
  assert.equal(JSON.stringify(harness.scrollCalls), JSON.stringify([[{ top: 246, behavior: 'auto' }]]));
  assert.equal(harness.context.overviewAutoRefreshBusy, false);
});

test('a change to any one of the five filters prevents stale refresh rendering', async t => {
  const cases = [
    ['search', '陳小華'],
    ['examId', 'exam-2'],
    ['className', '國三班'],
    ['subject', '英文'],
    ['status', 'registered']
  ];

  for (const [field, changedValue] of cases) {
    await t.test(field + ' changed during refresh', async () => {
      const harness = createHarness();
      harness.context.startOverviewAutoRefresh();

      const pending = harness.tick();
      harness.controls[{
        search: 'overviewSearch',
        examId: 'overviewExam',
        className: 'overviewClass',
        subject: 'overviewSubject',
        status: 'overviewStatus'
      }[field]].value = changedValue;

      harness.resolveRefresh(true);
      await pending;

      assert.equal(harness.renders.length, 0, field + ' change must not be overwritten');
      assert.equal(harness.context.overviewAutoRefreshBusy, false);
    });
  }
});

test('auto refresh does not render after the user leaves the overview tab', async () => {
  const harness = createHarness();
  harness.context.startOverviewAutoRefresh();

  const pending = harness.tick();
  harness.context.activeTab = 'students';
  harness.resolveRefresh(true);
  await pending;

  assert.equal(harness.renders.length, 0);
  assert.equal(harness.scrollCalls.length, 0);
});

test('auto refresh does not render when fetched data is unchanged', async () => {
  const harness = createHarness();
  harness.context.startOverviewAutoRefresh();

  const pending = harness.tick();
  harness.resolveRefresh(false);
  await pending;

  assert.equal(harness.renders.length, 0);
  assert.equal(harness.context.overviewAutoRefreshBusy, false);
});

test('hidden pages and inactive tabs do not start background refresh requests', async t => {
  for (const options of [
    { visibilityState: 'hidden' },
    { activeTab: 'students' }
  ]) {
    await t.test(JSON.stringify(options), async () => {
      const harness = createHarness(options);
      harness.context.startOverviewAutoRefresh();
      await harness.tick();
      assert.equal(harness.refreshCalls, 0);
      assert.equal(harness.renders.length, 0);
    });
  }
});

test('a second timer tick cannot overlap an in-flight refresh request', async () => {
  const harness = createHarness();
  harness.context.startOverviewAutoRefresh();

  const first = harness.tick();
  await harness.tick();

  assert.equal(harness.refreshCalls, 1);
  harness.resolveRefresh(false);
  await first;
  assert.equal(harness.context.overviewAutoRefreshBusy, false);
});
