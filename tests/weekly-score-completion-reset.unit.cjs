const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' must exist');
  const brace = source.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error('Unclosed function: ' + name);
}

test('completion removes only the matching local draft and cancels its pending autosave', () => {
  const store = new Map();
  const condition = { exam_id: 'exam-1', class_name: '國一班', subject: '數學', scope: '第1課' };
  store.set('xiaoxiang_bulk_score_entry_draft_v1', JSON.stringify({
    condition: { examId: 'exam-1', className: '國一班', subject: '數學', scope: '第1課' },
    rows: { student1: { score: '88' } }
  }));
  let clearedTimer = null;
  const context = {
    BULK_SCORE_DRAFT_KEY: 'xiaoxiang_bulk_score_entry_draft_v1',
    bulkScoreDraftSaveTimer: 123,
    clearTimeout: id => { clearedTimer = id; },
    localStorage: {
      getItem: key => store.get(key) || null,
      removeItem: key => store.delete(key)
    }
  };
  vm.runInNewContext(extractFunction('clearCompletedWeeklyScoreEntryDraft'), context);
  vm.runInNewContext('clearCompletedWeeklyScoreEntryDraft(condition)', { ...context, condition });
  assert.equal(clearedTimer, 123);
  assert.equal(context.bulkScoreDraftSaveTimer, null);
  assert.equal(store.has('xiaoxiang_bulk_score_entry_draft_v1'), false);

  store.set('xiaoxiang_bulk_score_entry_draft_v1', JSON.stringify({
    condition: { examId: 'exam-1', className: '國一班', subject: '數學', scope: '第2課' },
    rows: { student2: { score: '92' } }
  }));
  const otherContext = {
    ...context,
    bulkScoreDraftSaveTimer: null,
    localStorage: context.localStorage
  };
  vm.runInNewContext(extractFunction('clearCompletedWeeklyScoreEntryDraft'), otherContext);
  vm.runInNewContext('clearCompletedWeeklyScoreEntryDraft(condition)', { ...otherContext, condition });
  assert.equal(store.has('xiaoxiang_bulk_score_entry_draft_v1'), true);
});

test('completion reset clears visible scope selectors but leaves saved-scope options intact', () => {
  const savedSelect = { value: '第1課', options: ['第1課', '第2課'] };
  const manualInput = { value: '第3課' };
  const status = { dataset: { entryStatus: 'completed' }, textContent: '已完成' };
  let rendered = false;
  let conditionRead = false;
  const context = {
    clearCompletedWeeklyScoreEntryDraft: () => {},
    $: id => ({
      savedWeeklyScoreScope: savedSelect,
      scoreScope: manualInput,
      weeklyScoreEntryStatus: status
    }[id] || null),
    getBulkScoreCondition: () => { conditionRead = true; return { scope: '' }; },
    renderBulkScoreEntryRows: () => { rendered = true; },
    bulkEntryRenderedCondition: null
  };
  vm.runInNewContext(extractFunction('resetWeeklyScoreEntryScopeInputsAfterCompletion'), context);
  vm.runInNewContext('resetWeeklyScoreEntryScopeInputsAfterCompletion({})', context);
  assert.equal(savedSelect.value, '');
  assert.equal(manualInput.value, '');
  assert.deepEqual(savedSelect.options, ['第1課', '第2課']);
  assert.equal(status.textContent, '已完成（可選擇下一個考試範圍）');
  assert.equal(conditionRead, true);
  assert.equal(rendered, true);
});
