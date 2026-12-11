const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const authSource = fs.readFileSync(path.join(__dirname, '..', 'app-auth.js'), 'utf8');
const stateSource = fs.readFileSync(path.join(__dirname, '..', 'app-state.js'), 'utf8');
const attendanceSource = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const parentSource = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');
const teacherDashboardSource = fs.readFileSync(path.join(__dirname, '..', 'app-teacher-dashboard.js'), 'utf8');
const bulkSource = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');
const adminDashboardSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-dashboard.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const adminDataSource = fs.readFileSync(path.join(__dirname, '..', 'app-admin-data.js'), 'utf8');
const overviewSource = fs.readFileSync(path.join(__dirname, '..', 'app-overview.js'), 'utf8');

function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' must exist');
  const end = source.indexOf('\n}', start);
  assert.ok(end > start, name + ' must have a closing brace');
  return source.slice(start, end + 2);
}

function loadLogoutReset() {
  const start = authSource.indexOf('function resetSessionStateAfterLogout()');
  const end = authSource.indexOf('async function handleLogout()', start);
  assert.ok(start >= 0 && end > start, 'logout reset helper must exist');

  const clearedIntervals = [];
  const clearedTimeouts = [];
  const sandbox = {
    clearedIntervals,
    clearedTimeouts,
    window: { parentDashboardStudentCache: { guardianId: 'old-parent', students: [{ id: 'old-student' }] }, clearTimeout(value) { clearedTimeouts.push(value); } },
    clearInterval(value) { clearedIntervals.push(value); },
    clearTimeout(value) { clearedTimeouts.push(value); }
  };
  const declarations = `
    let appSessionGeneration = 7;
    let dashboardRenderRequestId = 1;
    let parentDashboardRequestId = 2;
    let teacherDashboardRequestId = 3;
    let attendanceLoadRequestId = 4;
    let attendanceCalendarRequestId = 5;
    let attendanceWeeklyOverviewRequestId = 6;
    let overviewAutoRefreshTimer = 101;
    let parentExamReleaseRefreshTimer = 202;
    let overviewAutoRefreshBusy = true;
    let overviewAutoRefreshGeneration = 0;
    let overviewSearchTimer = 404;
    let overviewSearchGeneration = 0;
    const overviewMissingSelectionCache = new Map([['old-selection', {}]]);
    overviewMissingSelectionCache.set('stale-selection', {});
    let currentUser = { id: 'old-user' };
    let pendingLoginEventUserId = 'old-user';
    let currentProfile = { role: 'admin' };
    let profileRolesCache = [{ role: 'teacher' }];
    let teacherRoleIdsCache = new Set(['old-teacher']);
    let studentsCache = [{ id: 'old-student' }];
    let examsCache = [{ id: 'old-exam', start_date: '2026-01-01' }];
    let examsByIdCache = new Map([['old-exam', {}]]);
    let examsByDateDescCache = [{ id: 'old-exam' }];
    let profilesCache = [{ id: 'old-parent' }];
    let studentsByIdCache = new Map([['old-student', {}]]);
    let activeStudentsCache = [{}];
    let explicitlyActiveStudentsCache = [{}];
    let activeStudentsByClassCache = new Map([['國一班', []]]);
    let parentProfilesByIdCache = new Map([['old-parent', {}]]);
    let scoresCache = [{ id: 'old-score' }];
    let scoresByIdCache = new Map([['old-score', {}]]);
    let scoresByStudentExamSubjectScopeCache = new Map([['old-key', {}]]);
    let adminHighestPreviewCache = new Map([['old-preview', {}]]);
    let missingExclusionsCache = [{ id: 'old-exclusion' }];
    let guardianLinksCache = [{ guardian_id: 'old-parent', student_id: 'old-student' }];
    let guardiansWithBindingsCache = new Set(['old-parent']);
    let guardianStudentBindingKeysCache = new Set(['old-binding']);
    let studentSubjectsCache = [{ student_id: 'old-student' }];
    let activeSubjectsByStudentCache = new Map([['old-student', []]]);
    let teacherProfilesCache = [{}];
    let teacherProfilesByIdCache = new Map([['old-teacher', {}]]);
    let teacherAssignmentsCache = [{}];
    let teacherStudentsCache = [{}];
    let teacherExamsCache = [{}];
    let teacherExamsByIdCache = new Map([['old-exam', {}]]);
    let teacherExamOptionsCache = 'old-options';
    let teacherScoresCache = [{}];
    let teacherStudentSubjectsCache = [{}];
    let teacherPermittedSubjectsByClass = new Map([['國一班', new Set()]]);
    let teacherStudentsByClassSubject = new Map([['key', []]]);
    let teacherScoresByStudentExamSubject = new Map([['key', []]]);
    let scoreEntryStudentsByClassSubject = new Map([['key', []]]);
    let bulkEntryExistingScoresByStudent = new Map([['old-student', {}]]);
    let bulkEntryScoreContextKey = 'old-context';
    let bulkScoreDraftSaveTimer = 303;
    let teacherSelectedExamId = 'old-exam';
    let teacherSelectedClassName = '國一班';
    let adminHighestPreviewExamId = 'old-exam';
    let adminHighestPreviewClassName = '國一班';
    let adminHighestPreviewSubject = '數學';
    let adminDataLoadMetrics = { totalMs: 1 };
    let activeTab = 'overview';
    const ADMIN_TAB_STATE_CACHE = new Map();
    let attendanceSelectedDate = '2026-11-27';
    let attendanceSelectedSession = {};
    let attendanceLoadedStudents = [{}];
    let attendanceSavedSessionId = 'old-session';
    let attendanceCalendarMonth = '2026-11';
    let attendanceCalendarMarkedDates = new Set(['2026-11-27']);
    let attendanceWeeklyOverviewStart = '2026-11-23';
    let attendanceWeeklyOverviewEnd = '2026-11-29';
    let attendanceWeeklyOverviewClass = '國一班';

    function rebuildExamIndexes() {
      examsByIdCache = new Map(examsCache.map(item => [String(item.id), item]));
      examsByDateDescCache = examsCache.slice();
    }
    function rebuildAdminEntityIndexes() {
      studentsByIdCache = new Map();
      activeStudentsCache = [];
      explicitlyActiveStudentsCache = [];
      activeStudentsByClassCache = new Map();
      parentProfilesByIdCache = new Map();
    }
    function rebuildScoresByIdCache() {
      scoresByIdCache = new Map();
      scoresByStudentExamSubjectScopeCache = new Map();
    }
    function invalidateAdminHighestPreviewCache() {
      adminHighestPreviewCache.clear();
    }
    function rebuildGuardianBindingIndexes() {
      guardiansWithBindingsCache = new Set();
      guardianStudentBindingKeysCache = new Set();
    }
    function rebuildActiveSubjectsByStudentCache() {
      activeSubjectsByStudentCache = new Map();
    }
  `;
  vm.runInNewContext(
    declarations +
    [
      extractFunction(stateSource, 'resetSharedAppStateAfterLogout'),
      extractFunction(parentSource, 'resetParentSessionStateAfterLogout'),
      extractFunction(teacherDashboardSource, 'resetTeacherDashboardStateAfterLogout'),
      extractFunction(attendanceSource, 'resetAttendanceStateAfterLogout'),
      extractFunction(bulkSource, 'resetBulkScoreEntrySessionStateAfterLogout'),
      extractFunction(overviewSource, 'clearOverviewSearchDebounce'),
      extractFunction(overviewSource, 'scheduleOverviewSearch'),
      extractFunction(overviewSource, 'stopOverviewAutoRefresh'),
      extractFunction(overviewSource, 'resetOverviewSessionStateAfterLogout'),
      extractFunction(adminDashboardSource, 'resetAdminDashboardStateAfterLogout')
    ].join('\n') +
    authSource.slice(start, end) +
    `
      resetSessionStateAfterLogout();
      globalThis.snapshot = {
        appSessionGeneration, dashboardRenderRequestId, parentDashboardRequestId, parentDashboardStudentCache: window.parentDashboardStudentCache,
        teacherDashboardRequestId, attendanceLoadRequestId, attendanceCalendarRequestId,
        attendanceWeeklyOverviewRequestId, overviewAutoRefreshTimer, parentExamReleaseRefreshTimer,
        overviewAutoRefreshBusy, overviewAutoRefreshGeneration, overviewSearchTimer, overviewSearchGeneration, currentUser, pendingLoginEventUserId, currentProfile, profileRolesCache, teacherRoleIdsCache,
        studentsCache, examsCache, examsByIdCache, examsByDateDescCache, profilesCache,
        studentsByIdCache, activeStudentsCache, explicitlyActiveStudentsCache,
        activeStudentsByClassCache, parentProfilesByIdCache, scoresCache, scoresByIdCache,
        scoresByStudentExamSubjectScopeCache, adminHighestPreviewCache, missingExclusionsCache,
        guardianLinksCache, guardiansWithBindingsCache, guardianStudentBindingKeysCache,
        studentSubjectsCache, activeSubjectsByStudentCache, teacherProfilesCache,
        teacherProfilesByIdCache, teacherAssignmentsCache, teacherStudentsCache, teacherExamsCache,
        teacherExamsByIdCache, teacherExamOptionsCache, teacherScoresCache, teacherStudentSubjectsCache,
        teacherPermittedSubjectsByClass, teacherStudentsByClassSubject, teacherScoresByStudentExamSubject,
        scoreEntryStudentsByClassSubject, bulkEntryExistingScoresByStudent, bulkEntryScoreContextKey, bulkScoreDraftSaveTimer,
        teacherSelectedExamId, teacherSelectedClassName,
        adminHighestPreviewExamId, adminHighestPreviewClassName, adminHighestPreviewSubject,
        adminDataLoadMetrics, activeTab, attendanceSelectedDate, attendanceSelectedSession,
        attendanceLoadedStudents, attendanceSavedSessionId, attendanceCalendarMonth,
        attendanceCalendarMarkedDates, attendanceWeeklyOverviewStart, attendanceWeeklyOverviewEnd, attendanceWeeklyOverviewClass
      };
    `,
    sandbox
  );
  return sandbox;
}

test('logout clears role caches, stops timers and invalidates pending requests', () => {
  const sandbox = loadLogoutReset();
  const state = sandbox.snapshot;

  assert.equal(state.appSessionGeneration, 8);
  assert.equal(state.dashboardRenderRequestId, 2);
  assert.equal(state.parentDashboardRequestId, 3);
  assert.equal(state.teacherDashboardRequestId, 4);
  assert.equal(state.attendanceLoadRequestId, 5);
  assert.equal(state.attendanceCalendarRequestId, 6);
  assert.equal(state.attendanceWeeklyOverviewRequestId, 7);

  assert.deepEqual(sandbox.clearedIntervals, [101]);
  assert.deepEqual(sandbox.clearedTimeouts.slice(0, 2), [202, 303]);
  assert.ok(sandbox.clearedTimeouts.includes(404), 'logout must clear the pending overview search timer');
  assert.equal(state.overviewAutoRefreshTimer, null);
  assert.equal(state.parentExamReleaseRefreshTimer, null);
  assert.equal(state.overviewAutoRefreshBusy, false);
  assert.equal(state.overviewAutoRefreshGeneration, 1);
  assert.equal(state.overviewSearchTimer, null);
  assert.equal(state.overviewSearchGeneration, 1);

  assert.equal(state.currentUser, null);
  assert.equal(state.parentDashboardStudentCache, null, 'logout must clear the parent dashboard student cache');
  assert.equal(state.pendingLoginEventUserId, '');
  assert.equal(state.currentProfile, null);
  assert.equal(state.profileRolesCache.length, 0);
  assert.equal(state.teacherRoleIdsCache.size, 0);
  assert.equal(state.studentsCache.length, 0);
  assert.equal(state.examsCache.length, 0);
  assert.equal(state.profilesCache.length, 0);
  assert.equal(state.scoresCache.length, 0);
  assert.equal(state.missingExclusionsCache.length, 0);
  assert.equal(state.guardianLinksCache.length, 0);
  assert.equal(state.studentSubjectsCache.length, 0);
  assert.equal(state.teacherProfilesCache.length, 0);
  assert.equal(state.teacherAssignmentsCache.length, 0);
  assert.equal(state.teacherStudentsCache.length, 0);
  assert.equal(state.teacherExamsCache.length, 0);
  assert.equal(state.teacherScoresCache.length, 0);
  assert.equal(state.teacherStudentSubjectsCache.length, 0);
  assert.equal(state.scoreEntryStudentsByClassSubject.size, 0);
  assert.equal(state.bulkEntryExistingScoresByStudent.size, 0);
  assert.equal(state.bulkEntryScoreContextKey, '');
  assert.equal(state.bulkScoreDraftSaveTimer, null);
  assert.equal(state.teacherSelectedExamId, '');
  assert.equal(state.teacherSelectedClassName, '');
  assert.equal(state.adminDataLoadMetrics, null);
  assert.equal(state.activeTab, 'overview');
  assert.equal(state.attendanceSelectedDate, '');
  assert.equal(state.attendanceSelectedSession, null);
  assert.equal(state.attendanceLoadedStudents.length, 0);
  assert.equal(state.attendanceSavedSessionId, '');
  assert.equal(state.attendanceCalendarMonth, '');
  assert.equal(state.attendanceCalendarMarkedDates.size, 0);
  assert.equal(state.attendanceWeeklyOverviewStart, '');
  assert.equal(state.attendanceWeeklyOverviewEnd, '');
  assert.equal(state.attendanceWeeklyOverviewClass, '');
});

test('overview search debounce invalidates queued callbacks and clears its timer', () => {
  const callbacks = new Map();
  const cleared = [];
  let nextTimerId = 1;
  let filterCalls = 0;
  const sandbox = {
    overviewSearchTimer: null,
    overviewSearchGeneration: 0,
    setTimeout(callback, delay) {
      assert.equal(delay, 180);
      const id = nextTimerId++;
      callbacks.set(id, callback);
      return id;
    },
    clearTimeout(id) { cleared.push(id); }
  };
  vm.runInNewContext([
    extractFunction(overviewSource, 'clearOverviewSearchDebounce'),
    extractFunction(overviewSource, 'scheduleOverviewSearch')
  ].join('\n') + `
    scheduleOverviewSearch(() => { globalThis.filterCalls++; });
    globalThis.firstTimerId = overviewSearchTimer;
    clearOverviewSearchDebounce();
    globalThis.afterClearTimer = overviewSearchTimer;
    scheduleOverviewSearch(() => { globalThis.filterCalls++; });
    globalThis.secondTimerId = overviewSearchTimer;
  `, Object.assign(sandbox, {filterCalls:0}));
  callbacks.get(sandbox.firstTimerId)();
  assert.equal(sandbox.filterCalls, 0, 'a queued stale callback must not filter a rebuilt view');
  callbacks.get(sandbox.secondTimerId)();
  assert.equal(sandbox.filterCalls, 1, 'the latest debounce callback must run once');
  assert.equal(sandbox.overviewSearchTimer, null);
  assert.deepEqual(cleared, [1]);
});

test('rendering a new overview invalidates the previous search debounce', () => {
  assert.match(overviewSource, /function renderOverview\([^)]*\) \{\s*\/\/[^\n]*\n  clearOverviewSearchDebounce\(\);/);
  assert.match(overviewSource, /function stopOverviewAutoRefresh\(\) \{[\s\S]*?clearOverviewSearchDebounce\(\);/);
  assert.match(overviewSource, /function resetOverviewSessionStateAfterLogout\(\) \{[\s\S]*?stopOverviewAutoRefresh\(\);/);
});

test('overview timer lifecycle is owned by the overview module', () => {
  assert.match(overviewSource, /function startOverviewAutoRefresh\(\)/);
  assert.match(overviewSource, /function stopOverviewAutoRefresh\(\)/);
  assert.match(overviewSource, /function resetOverviewSessionStateAfterLogout\(\)[\s\S]*?stopOverviewAutoRefresh\(\)/);
  assert.match(adminDashboardSource, /if \(renderedTab !== "overview"\) stopOverviewAutoRefresh\(\)/);
  assert.doesNotMatch(adminDashboardSource, /overviewAutoRefreshTimer|overviewAutoRefreshBusy/);
  assert.doesNotMatch(appSource, /overviewAutoRefreshTimer|overviewAutoRefreshBusy/);
});

test('admin and overview requests discard results started under an earlier session', () => {
  assert.match(appSource, /let appSessionGeneration = 0;/);
  assert.match(stateSource, /appSessionGeneration\+\+/);
  assert.match(authSource, /resetSharedAppStateAfterLogout\(\)/);
  assert.match(authSource, /resetParentSessionStateAfterLogout\(\)/);
  assert.match(authSource, /resetTeacherDashboardStateAfterLogout\(\)/);
  assert.match(authSource, /resetAttendanceStateAfterLogout\(\)/);
  assert.match(authSource, /resetBulkScoreEntrySessionStateAfterLogout\(\)/);
  assert.match(authSource, /resetAdminDashboardStateAfterLogout\(\)/);
  assert.match(authSource, /const sessionGeneration = appSessionGeneration;[\s\S]*?profileUserId = currentUser && currentUser\.id/);
  assert.match(authSource, /String\(currentUser\.id\) !== String\(profileUserId\)/);
  assert.match(adminDataSource, /const sessionGeneration = appSessionGeneration;/);
  assert.match(adminDataSource, /if \(sessionGeneration !== appSessionGeneration\) return;/);
  assert.match(overviewSource, /const sessionGeneration = appSessionGeneration;/);
  assert.match(overviewSource, /if \(sessionGeneration !== appSessionGeneration\) return false;/);
});

test('both manual logout and auth sign-out events use the shared cache reset', () => {
  assert.match(authSource, /async function handleLogout\(\)[\s\S]*?resetSessionStateAfterLogout\(\);/);
  assert.match(authSource, /if \(event === "SIGNED_OUT"\) \{\s*resetSessionStateAfterLogout\(\);/);
});

test('session guard accepts only the same active user and generation', () => {
  const start = appSource.indexOf('function isCurrentAppSession(');
  const end = appSource.indexOf('\n}', start);
  assert.ok(start >= 0 && end > start, 'current-session guard helper must exist');
  const helperSource = appSource.slice(start, end + 2);
  const sandbox = {
    appSessionGeneration: 12,
    currentUser: { id: 'user-a' }
  };
  vm.runInNewContext(helperSource + `
    globalThis.checks = {
      current: isCurrentAppSession(12, 'user-a'),
      staleGeneration: isCurrentAppSession(11, 'user-a'),
      switchedUser: isCurrentAppSession(12, 'user-b')
    };
    currentUser = null;
    globalThis.checks.signedOut = isCurrentAppSession(12, 'user-a');
  `, sandbox);
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.checks)),
    { current: true, staleGeneration: false, switchedUser: false, signedOut: false }
  );
});
