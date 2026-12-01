const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-term-exams.js'), 'utf8');

function getSaveClassSource() {
  const start = source.indexOf('async function saveClass()');
  const end = source.indexOf('function updateClasses()', start);
  assert.ok(start >= 0 && end > start, 'saveClass must exist');
  return source.slice(start, end);
}

test('term exam save UI lock disables selectors, roster inputs, save and draft-clear actions', () => {
  const controls = new Map();
  ['termAcademicYear', 'termSemester', 'termExamNumber', 'termClass', 'termSaveClassButton', 'termClearDraftButton']
    .forEach(id => controls.set(id, { disabled: false, textContent: id }));
  const inputs = [{ disabled: false }, { disabled: false }];
  controls.set('termExamRoster', { querySelectorAll: () => inputs });
  const sandbox = { $(id) { return controls.get(id) || null; } };
  const start = source.indexOf('let termExamSaveInProgress = false;');
  const end = source.indexOf('\nfunction matchesTermExamRecordFilters', start);
  assert.ok(start >= 0 && end > start, 'shared save lock helper must exist');
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.lock = setTermExamSaveUiLocked;', sandbox);

  sandbox.lock(true);
  for (const [id, control] of controls) {
    if (id !== 'termExamRoster') assert.equal(control.disabled, true, id);
  }
  assert.ok(inputs.every(input => input.disabled));
  assert.equal(controls.get('termSaveClassButton').textContent, '整班儲存中……');

  sandbox.lock(false);
  for (const [id, control] of controls) {
    if (id !== 'termExamRoster') assert.equal(control.disabled, false, id);
  }
  assert.ok(inputs.every(input => !input.disabled));
  assert.equal(controls.get('termSaveClassButton').textContent, '儲存整班成績');
});

test('term exam batch save rejects concurrent clicks and locks editing before awaiting the upsert', () => {
  const handler = getSaveClassSource();
  const duplicateGuard = handler.indexOf('if(termExamSaveInProgress)return;');
  const lockStart = handler.indexOf('termExamSaveInProgress=true;');
  const uiLock = handler.indexOf('setTermExamSaveUiLocked(true);');
  const upsert = handler.indexOf('await db.from("term_exam_scores").upsert');
  const unlock = handler.indexOf('termExamSaveInProgress=false;');

  assert.ok(duplicateGuard >= 0);
  assert.ok(lockStart > duplicateGuard);
  assert.ok(uiLock > lockStart && uiLock < upsert);
  assert.ok(upsert > uiLock);
  assert.ok(unlock > upsert);
  assert.match(handler, /finally\s*\{\s*termExamSaveInProgress=false;\s*setTermExamSaveUiLocked\(false\);/);
});

test('successful save avoids refreshing detached term exam page elements', () => {
  const handler = getSaveClassSource();
  const pageGuard = handler.indexOf('$("termExamRoster")?.isConnected&&$("termExamRecords")?.isConnected');
  const refresh = handler.indexOf('await loadRecords();renderRoster();');
  assert.ok(pageGuard >= 0 && pageGuard < refresh);
});
