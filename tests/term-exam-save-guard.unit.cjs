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
  const duplicateGuard = handler.indexOf('if(termExamSaveInProgress||termExamDeleteInProgress)return;');
  const lockStart = handler.indexOf('termExamSaveInProgress=true;');
  const uiLock = handler.indexOf('setTermExamSaveUiLocked(true);');
  const upsert = handler.indexOf('await db.from("term_exam_scores").upsert');
  const unlock = handler.indexOf('termExamSaveInProgress=false;');

  assert.ok(duplicateGuard >= 0);
  assert.ok(lockStart > duplicateGuard);
  assert.ok(uiLock > lockStart && uiLock < upsert);
  assert.ok(upsert > uiLock);
  assert.ok(unlock > upsert);
  assert.match(handler, /finally\\s*\\{\\s*termExamSaveInProgress=false;\\s*if \\(!isCurrentAppSession\\(sessionGeneration, sessionUserId\\)\\) return;\\s*setTermExamSaveUiLocked\\(false\\);/);
});

test('save and delete mutations are mutually exclusive', () => {
  const save = getSaveClassSource();
  const deleteHandler = getDeleteHandlerSource();
  assert.ok(save.includes('if(termExamSaveInProgress||termExamDeleteInProgress)return;'));
  assert.ok(deleteHandler.includes('!del || del.disabled || termExamDeleteInProgress || termExamSaveInProgress'));
  assert.ok(deleteHandler.includes('if (termExamSaveInProgress||termExamDeleteInProgress) return;'));
});

test('save refreshes only the original connected page instance', () => {
  const handler = getSaveClassSource();
  assert.ok(handler.includes('const rosterRoot=$("termExamRoster"),recordsRoot=$("termExamRecords");'));
  const pageGuard = handler.indexOf('rosterRoot.isConnected&&$("termExamRoster")===rosterRoot&&recordsRoot.isConnected&&$("termExamRecords")===recordsRoot');
  const refresh = handler.indexOf('await loadRecords(recordsRoot,true)');
  assert.ok(pageGuard >= 0 && pageGuard < refresh);
});

test('loadRecords discards stale responses after the originating page is detached', () => {
  const start = source.indexOf('async function loadRecords(expectedRoot,forceReload)');
  const end = source.indexOf('\n  const saved=read(prefKey,{})', start);
  assert.ok(start >= 0 && end > start, 'loadRecords with expected root must exist');
  const loader = source.slice(start, end);
  const responseGuard = loader.indexOf('if(expectedRoot&&(!expectedRoot.isConnected||$("termExamRecords")!==expectedRoot))return false;');
  const cacheWrite = loader.indexOf('records=res.data||[];');
  assert.ok(responseGuard >= 0 && responseGuard < cacheWrite);
});


function getDeleteHandlerSource() {
  const start = source.indexOf('$("termExamRecords").addEventListener("click", async e => {');
  const end = source.indexOf('\n    });\n  }catch(error)', start);
  assert.ok(start >= 0 && end > start, 'term exam record action handler must exist');
  return source.slice(start, end);
}

test('term exam delete UI lock disables both edit and delete actions', () => {
  const buttons = [{ disabled: false }, { disabled: false }, { disabled: false }];
  const root = { querySelectorAll(selector) {
    assert.equal(selector, '[data-term-edit], [data-term-delete]');
    return buttons;
  }};
  const start = source.indexOf('let termExamDeleteInProgress = false;');
  const end = source.indexOf('\nfunction matchesTermExamRecordFilters', start);
  assert.ok(start >= 0 && end > start, 'shared delete lock helper must exist');
  const sandbox = { $() { return null; } };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.lock = setTermExamDeleteUiLocked;', sandbox);
  sandbox.lock(root, true);
  assert.ok(buttons.every(button => button.disabled));
  sandbox.lock(root, false);
  assert.ok(buttons.every(button => !button.disabled));
});

test('term exam delete blocks concurrent edit/delete actions and locks controls before awaiting deletion', () => {
  const handler = getDeleteHandlerSource();
  assert.match(handler, /if \(termExamSaveInProgress\|\|termExamDeleteInProgress\) return;/);
  assert.match(handler, /!del \|\| del\.disabled \|\| termExamDeleteInProgress \|\| termExamSaveInProgress/);
  const lock = handler.indexOf('termExamDeleteInProgress = true;');
  const uiLock = handler.indexOf('setTermExamDeleteUiLocked(recordsRoot, true);');
  const deletion = handler.indexOf('await db.from("term_exam_scores").delete()');
  assert.ok(lock >= 0 && uiLock > lock && deletion > uiLock);
  assert.match(handler, /finally\s*\{\s*termExamDeleteInProgress = false;/);
});

test('term exam delete refreshes only the same connected page that initiated it', () => {
  const handler = getDeleteHandlerSource();
  const pageGuard = handler.indexOf('recordsRoot.isConnected && $("termExamRecords") === recordsRoot');
  const refresh = handler.indexOf('await loadRecords(recordsRoot);');
  assert.ok(pageGuard >= 0 && pageGuard < refresh);
  assert.match(handler, /rosterRoot\.isConnected && \$\("termExamRoster"\) === rosterRoot/);
});

test('successful database save is not reported as failed when overview refresh rejects', () => {
  const handler = getSaveClassSource();
  const upsert = handler.indexOf('await db.from("term_exam_scores").upsert');
  const draftCleanup = handler.indexOf('delete all[cid(c)];');
  const refreshCall = handler.indexOf('const refreshed=await loadRecords(recordsRoot,true);');
  const refreshTry = handler.lastIndexOf('try{', refreshCall);
  const refreshCatch = handler.indexOf('}catch(refreshError){', refreshTry);
  const savedNotice = handler.indexOf('整班成績已成功儲存，但段考總覽更新失敗', refreshCatch);
  const outerFailure = handler.indexOf('整班儲存失敗：', refreshCatch);
  assert.ok(upsert >= 0 && draftCleanup > upsert);
  assert.ok(refreshTry > draftCleanup && refreshCatch > refreshTry);
  assert.ok(savedNotice > refreshCatch);
  assert.ok(outerFailure > savedNotice);
  assert.ok(handler.includes('輸入暫存仍保留，可修正後再試。'));
});

test('editing a historical term exam record temporarily includes an inactive student in the roster', () => {
  const renderStart = source.indexOf('function renderRoster(');
  const renderEnd = source.indexOf('async function saveClass()', renderStart);
  const render = source.slice(renderStart, renderEnd);
  const editStart = source.indexOf('const edit = e.target.closest("[data-term-edit]");');
  const editEnd = source.indexOf('const del = e.target.closest("[data-term-delete]");', editStart);
  const edit = source.slice(editStart, editEnd);
  assert.match(render, /function renderRoster\(extraStudentId\)/);
  assert.match(render, /const students=\[\.\.\.\(termStudentsByClass\.get\(rosterClass\(c\.year,c\.className\)\) \|\| \[\]\)\]/);
  assert.match(render, /studentsCache\.find\(student=>String\(student\.id\)===String\(extraStudentId\)\)/);
  assert.match(edit, /renderRoster\(rec\.student_id\)/);
  assert.match(edit, /找不到這筆段考成績所屬的學生資料，無法載入修改畫面/);
  assert.match(source, /if \(student\.is_active === false\) return;/);
});


test('clearing term exam drafts affects only the currently selected class and resets stale field focus', () => {
  const start = source.indexOf('$("termClearDraftButton").addEventListener("click"');
  const end = source.indexOf('});', start) + 3;
  assert.ok(start >= 0 && end > start, 'draft clear handler must exist');
  const handler = source.slice(start, end);
  assert.match(handler, /if\(!confirm\(/);
  assert.match(handler, /const current=criteria\(\),all=drafts\(\)/);
  assert.match(handler, /delete all\[cid\(current\)\]/);
  assert.match(handler, /write\(draftKey,all\)/);
  assert.match(handler, /write\(prefKey,current\)/);
  assert.ok(handler.indexOf('write(prefKey,current)') < handler.indexOf('renderRoster()'));
  assert.ok(source.includes('cid=c=>[c.year,c.semester,c.exam,c.className].join("|")'));
});

test('successful term exam batch save clears only the saved criteria draft after database confirmation', () => {
  const handler = getSaveClassSource();
  const upsert = handler.indexOf('await db.from("term_exam_scores").upsert');
  const clear = handler.indexOf('const all=drafts();delete all[cid(c)];write(draftKey,all);');
  assert.ok(upsert >= 0 && clear > upsert);
  assert.match(handler, /if\\(result\\.error\\)throw result\\.error;\\s*if \\(!isCurrentAppSession\\(sessionGeneration, sessionUserId\\)\\) return;\\s*const all=drafts\\(\\);delete all\\[cid\\(c\\)\\]/);
});

test('failed term exam batch save preserves the local draft', () => {
  const handler = getSaveClassSource();
  const upsert = handler.indexOf('await db.from("term_exam_scores").upsert');
  const clear = handler.indexOf('delete all[cid(c)];');
  const catchBlock = handler.indexOf('}catch(error){', upsert);
  assert.ok(upsert >= 0 && catchBlock > upsert);
  assert.ok(clear > upsert && clear < catchBlock);
  assert.match(handler.slice(catchBlock), /輸入暫存仍保留，可修正後再試/);
});


test('batch save replaces old subject values with the current roster inputs', () => {
  const handler = getSaveClassSource();
  assert.match(handler, /const mergedScores=vals\.map\(value=>value===""\?null:Number\(value\)\)/);
  assert.doesNotMatch(handler, /old&&old\[key\]/);
  assert.match(handler, /class_rank:cr===""\?null:Number\(cr\)/);
  assert.match(handler, /school_rank:sr===""\?null:Number\(sr\)/);
});

test('batch save clears stale total when any subject is blank', () => {
  const handler = getSaveClassSource();
  assert.match(handler, /const mergedTotal=mergedScores\.every\(value=>value!==null\)[\s\S]*?:\s*null/);
  assert.doesNotMatch(handler, /old&&old\.total_score/);
});

test('batch save includes existing students even when all current fields are blank', () => {
  const handler = getSaveClassSource();
  assert.match(handler, /if\(!has&&!ranked&&!old\)continue/);
  assert.doesNotMatch(handler, /if\(!has&&!ranked\)continue/);
});


test('term exam overview shows a dash instead of a stale total unless all seven subjects exist', () => {
  const start = source.indexOf('function renderRecords()');
  const end = source.indexOf('async function loadRecords(', start);
  assert.ok(start >= 0 && end > start, 'renderRecords must exist');
  const render = source.slice(start, end);
  assert.match(render, /completeTotal=keys\.every\(key=>r\[key\]!=null\)/);
  assert.match(render, /chosen\.key==="total_score"&&!completeTotal\?null:r\[chosen\.key\]/);
});

test('term exam overview supplements every selected exam class with active roster students who have no score rows', () => {
  const start = source.indexOf('function renderRecords()');
  const end = source.indexOf('async function loadRecords(', start);
  const render = source.slice(start, end);
  assert.match(render, /const overviewRecords=records\.slice\(\)/);
  assert.match(render, /if\(p\.year&&p\.semester&&p\.exam&&p\.className\)/);
  assert.match(render, /termStudentsByClass\.get\(rosterClass\(group\.year,group\.className\)\)/);
  assert.match(render, /if\(!exists\)overviewRecords\.push\(/);
  assert.match(render, /id:null[\s\S]*?subject_natural:null[\s\S]*?total_score:null/);
  assert.match(render, /r\.id==null\?"—"/);
  assert.match(render, /getSortedTermExamRecords\(records,studentsById,p,chosen\.key,overviewSortedCache,overviewRecords\)/);
});

test('term exam overview sorting can use roster-completed rows rather than only saved score records', () => {
  assert.match(source, /function getSortedTermExamRecords\(records, studentsById, filters, sortKey, cache, sourceRecords = records\)/);
  assert.match(source, /const sorted = sourceRecords\.filter\(/);
});


test('term exam batch save is bound to the initiating authenticated session', () => {
  const handler = getSaveClassSource();
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration');
  const confirm = handler.indexOf('if(oldCount&&!confirm(');
  const beforeWrite = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', confirm);
  const upsert = handler.indexOf('await db.from("term_exam_scores").upsert');
  const afterWrite = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', upsert);
  const draftClear = handler.indexOf('const all=drafts();delete all[cid(c)];');
  const catchBlock = handler.indexOf('}catch(error){', upsert);
  const catchGuard = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', catchBlock);
  const finallyBlock = handler.indexOf('finally{', catchBlock);
  const finallyGuard = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', finallyBlock);
  assert.ok(capture >= 0 && capture < confirm);
  assert.ok(beforeWrite > confirm && beforeWrite < upsert);
  assert.ok(afterWrite > upsert && afterWrite < draftClear);
  assert.ok(catchGuard > catchBlock);
  assert.ok(finallyGuard > finallyBlock);
});

test('term exam record deletion checks the initiating session before and after the database mutation', () => {
  const start = source.indexOf('const del = e.target.closest("[data-term-delete]");');
  const end = source.indexOf('});', start);
  const handler = source.slice(start, end);
  const capture = handler.indexOf('const sessionGeneration = appSessionGeneration');
  const confirm = handler.indexOf('confirm("確定刪除這筆段考成績嗎？")');
  const beforeDelete = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', confirm);
  const deletion = handler.indexOf('await db.from("term_exam_scores").delete()');
  const afterDelete = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', deletion);
  const refresh = handler.indexOf('await loadRecords(recordsRoot)');
  const afterRefresh = handler.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;', refresh);
  assert.ok(capture >= 0 && capture < confirm);
  assert.ok(beforeDelete > confirm && beforeDelete < deletion);
  assert.ok(afterDelete > deletion && afterDelete < refresh);
  assert.ok(afterRefresh > refresh);
  assert.match(handler, /catch \(error\) \{\s*if \(!isCurrentAppSession\(sessionGeneration, sessionUserId\)\) return;/);
  assert.match(handler, /finally \{\s*termExamDeleteInProgress = false;\s*if \(!isCurrentAppSession\(sessionGeneration, sessionUserId\)\) return;/);
});

test('term exam record loading cannot apply a response from a stale authenticated session', () => {
  const start = source.indexOf('async function loadRecords(');
  const end = source.indexOf('const saved=read(prefKey', start);
  const loader = source.slice(start, end);
  const capture = loader.indexOf('const sessionGeneration = appSessionGeneration');
  const query = loader.indexOf('await db.from("term_exam_scores").select');
  const guard = loader.indexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return false;', query);
  const cacheWrite = loader.indexOf('termExamRecordsCache=records');
  const renderGuard = loader.lastIndexOf('if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return false;');
  assert.ok(capture >= 0 && capture < query);
  assert.ok(guard > query && guard < cacheWrite);
  assert.ok(renderGuard > cacheWrite);
});

test('term exam page initialization is bound to its initiating authenticated session', () => {
  assert.match(source, /async function renderTermExamEntry\(\) \{\s*const pageSessionGeneration = appSessionGeneration;\s*const pageSessionUserId = currentUser && currentUser.id;\s*if \(!pageSessionUserId\) return;/);
  const initialLoad = source.indexOf('await loadRecords(initialRecordsRoot, false);');
  const guard = source.indexOf('if (!isCurrentAppSession(pageSessionGeneration, pageSessionUserId)) return;', initialLoad);
  assert.ok(initialLoad >= 0 && guard > initialLoad);
});
