const { test, expect } = require('@playwright/test');
const { logoutAuditSession } = require('./helpers/audit-session-cleanup.cjs');

const ROLES = [
  ...(process.env.FONT_AUDIT_PARENT_TEST_EMAIL && process.env.FONT_AUDIT_PARENT_TEST_PASSWORD ? [{ role: 'parent', email: process.env.FONT_AUDIT_PARENT_TEST_EMAIL, password: process.env.FONT_AUDIT_PARENT_TEST_PASSWORD, render: 'renderParentDashboard' }] : []),
  { role: 'teacher', email: process.env.FONT_AUDIT_TEACHER_EMAIL, password: process.env.FONT_AUDIT_TEACHER_PASSWORD, render: 'renderTeacherDashboard' }
];

function attachRestRecorder(page) {
  const records = [];
  const byRequest = new Map();
  const pending = new Set();
  const responseParses = new Set();
  let lastActivityAt = Date.now();
  page.on('request', request => {
    lastActivityAt = Date.now();
    const url = new URL(request.url());
    if (!url.pathname.includes('/rest/v1/')) return;
    const record = { path: url.pathname, method: request.method(), query: Object.fromEntries(url.searchParams.entries()), postData: request.postData(), responseBody: null, startedAt: Date.now(), durationMs: null, status: null, error: null };
    records.push(record);
    byRequest.set(request, record);
    pending.add(request);
  });
  page.on('response', response => {
    lastActivityAt = Date.now();
    const record = byRequest.get(response.request());
    if (record) {
      record.status = response.status();
      const parse = response.json().then(body => { record.responseBody = body; }).catch(() => {});
      responseParses.add(parse);
      parse.finally(() => {
        responseParses.delete(parse);
        lastActivityAt = Date.now();
      });
    }
  });
  page.on('requestfinished', request => {
    lastActivityAt = Date.now();
    const record = byRequest.get(request);
    if (record) record.durationMs = Date.now() - record.startedAt;
    pending.delete(request);
  });
  page.on('requestfailed', request => {
    lastActivityAt = Date.now();
    const record = byRequest.get(request);
    if (record) {
      record.durationMs = Date.now() - record.startedAt;
      record.error = request.failure()?.errorText || 'request failed';
    }
    pending.delete(request);
  });
  return {
    mark: () => records.length,
    snapshot: start => records.slice(start).map(({ path, method, query, postData, responseBody, durationMs, status, error }) => ({ path, method, query, postData, responseBody, durationMs, status, error })),
    waitForIdle: async (timeoutMs = 15000, quietMs = 300) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const hasPendingWork = pending.size || responseParses.size;
        if (!hasPendingWork && Date.now() - lastActivityAt >= quietMs) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return pending.size + responseParses.size;
    }
  };
}

function parseInFilter(value, label) {
  expect(typeof value === 'string' && value.startsWith('in.(') && value.endsWith(')'), label + ' must use a PostgREST in-filter').toBeTruthy();
  return value.slice(4, -1).split(',').filter(Boolean).sort();
}

test('teacher and parent dashboard REST request baselines', async ({ browser }) => {
  test.setTimeout(180000);
  const missing = ROLES.filter(item => !item.email || !item.password).map(item => item.role);
  expect(missing, 'Configured role performance audit credentials must be complete').toEqual([]);
  expect(ROLES.some(item => item.role === 'teacher'), 'Teacher performance audit must remain enabled').toBeTruthy();
  if (!ROLES.some(item => item.role === 'parent')) {
    console.log('PARENT DASHBOARD PERFORMANCE AUDIT SKIPPED: isolated FONT_AUDIT_PARENT_TEST credentials are not configured.');
  }

  const results = [];
  for (const item of ROLES) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const recorder = attachRestRecorder(page);
    try {
      await page.goto('/?automation-audit=1');
      await expect(page.locator('#loginForm')).toBeVisible();
      await page.locator('#email').fill(item.email);
      await page.locator('#password').fill(item.password);
      const initialStart = recorder.mark();
      const initialStartedAt = Date.now();
      await page.getByRole('button', { name: '登入系統' }).click();
      await expect(page.locator('#loginForm')).toBeHidden({ timeout: 30000 });
      await expect(page.locator('body')).toHaveClass(new RegExp(item.role === 'parent' ? 'parent-page' : 'teacher-page'), { timeout: 30000 });
      await expect(page.locator('#appRoot .topbar, #appRoot .dashboard').first()).toBeVisible({ timeout: 30000 });
      const initialPending = await recorder.waitForIdle();
      const initial = {
        pendingRequestsAtCapture: initialPending,
        elapsedMs: Date.now() - initialStartedAt,
        requests: recorder.snapshot(initialStart)
      };

      const repeatStart = recorder.mark();
      const repeatStartedAt = Date.now();
      await page.evaluate(async renderName => {
        if (typeof window[renderName] !== 'function') throw new Error('Dashboard render function unavailable: ' + renderName);
        await window[renderName]();
      }, item.render);
      const repeatPending = await recorder.waitForIdle();
      const repeat = {
        pendingRequestsAtCapture: repeatPending,
        elapsedMs: Date.now() - repeatStartedAt,
        requests: recorder.snapshot(repeatStart)
      };

      results.push({ role: item.role, initial, repeatRender: repeat });
    } finally {
      try {
        await logoutAuditSession(page);
      } finally {
        await context.close();
      }
    }
  }

  const report = { auditedAt: new Date().toISOString(), viewport: { width: 1440, height: 1000 }, results };
  console.log('TEACHER AND PARENT DASHBOARD PERFORMANCE', JSON.stringify(report, null, 2));
  expect(results).toHaveLength(ROLES.length);
  for (const result of results) {
    expect(result.initial.elapsedMs, result.role + ' initial dashboard load should settle within 30 seconds').toBeLessThan(30000);
    expect(result.initial.pendingRequestsAtCapture, result.role + ' initial requests should settle before capture').toBe(0);
    expect(result.initial.requests.every(request => request.status >= 200 && request.status < 300 && !request.error),
      result.role + ' initial dashboard REST requests should succeed').toBeTruthy();
    expect(result.repeatRender.elapsedMs, result.role + ' repeated render should settle within 30 seconds').toBeLessThan(30000);
    expect(result.repeatRender.pendingRequestsAtCapture, result.role + ' repeated render requests should settle before capture').toBe(0);
    expect(result.repeatRender.requests.every(request => request.status >= 200 && request.status < 300 && !request.error),
      result.role + ' repeated dashboard REST requests should succeed').toBeTruthy();
    if (result.role === 'parent') {
      for (const [phase, sample] of [['initial', result.initial], ['repeat', result.repeatRender]]) {
        const bindingQueries = sample.requests.filter(request => request.path.endsWith('/guardian_students'));
        expect(bindingQueries.length,
          'parent ' + phase + ' render should query guardian bindings only once').toBe(1);
        expect(Array.isArray(bindingQueries[0].responseBody),
          'parent ' + phase + ' guardian binding response should be captured').toBeTruthy();
        const hasBoundStudents = bindingQueries[0].responseBody.length > 0;
        const rosterQueryCount = sample.requests.filter(request => request.path.endsWith('/students')).length;
        expect(rosterQueryCount,
          hasBoundStudents
            ? 'parent ' + phase + ' render should query the bound student roster only once'
            : 'parent ' + phase + ' render should skip the student roster query when no students are bound')
          .toBe(hasBoundStudents ? 1 : 0);
      }
    } else {
      for (const [phase, sample] of [['initial', result.initial], ['repeat', result.repeatRender]]) {
        const requests = sample.requests;
        expect(requests.filter(request => request.path.endsWith('/teacher_assignments')).length,
          'teacher ' + phase + ' render must refresh the assignment scope').toBe(1);
        const assignmentRequest = requests.find(request => request.path.endsWith('/teacher_assignments'));
        expect(Array.isArray(assignmentRequest.responseBody), 'teacher assignment response must be captured for exact scope comparison').toBeTruthy();
        const assignedClasses = [...new Set(assignmentRequest.responseBody.map(item => item.class_name).filter(Boolean))].sort();
        const assignedSubjects = [...new Set(assignmentRequest.responseBody.map(item => item.subject).filter(Boolean))].sort();
        const studentQueries = requests.filter(request => request.path.endsWith('/students'));
        const subjectQueries = requests.filter(request => request.path.endsWith('/student_subjects'));
        const scoreQueries = requests.filter(request => request.path.endsWith('/scores'));
        const termQueries = requests.filter(request => request.path.endsWith('/rpc/get_teacher_term_exam_scores'));

        if (assignedClasses.length === 0 || assignedSubjects.length === 0) {
          expect(assignedClasses.length === 0 && assignedSubjects.length === 0,
            'teacher assignments must provide both class and subject scope, or neither').toBeTruthy();
          expect(studentQueries.length, 'teacher without assignments must not query student rosters').toBe(0);
          expect(subjectQueries.length, 'teacher without assignments must not query course rosters').toBe(0);
          expect(scoreQueries.length, 'teacher without assignments must not query weekly scores').toBe(0);
          expect(termQueries.length, 'teacher without assignments must not query term scores').toBe(0);
          continue;
        }

        expect(studentQueries.length).toBeGreaterThan(0);
        const queriedClasses = [...new Set(studentQueries.flatMap(request =>
          parseInFilter(request.query.class_name, 'teacher student roster class filter')
        ))].sort();
        expect(queriedClasses, 'teacher student roster must exactly match assigned classes').toEqual(assignedClasses);
        const rosterStudentIds = new Set(studentQueries.flatMap(request =>
          Array.isArray(request.responseBody) ? request.responseBody.map(student => String(student.id)) : []
        ));
        expect(rosterStudentIds.size, 'teacher student roster response must contain scoped students').toBeGreaterThan(0);

        expect(subjectQueries.length).toBe(1);
        const queriedSubjects = parseInFilter(subjectQueries[0].query.subject, 'teacher course roster subject filter');
        expect(queriedSubjects, 'teacher course roster must exactly match assigned subjects').toEqual(assignedSubjects);

        expect(scoreQueries.length).toBeGreaterThan(0);
        for (const request of scoreQueries) {
          const scoreSubject = String(request.query.subject || '').startsWith('eq.')
            ? String(request.query.subject).slice(3)
            : request.query.subject;
          expect(assignedSubjects).toContain(scoreSubject,
            'teacher weekly score subject must be one of the assigned subjects');
          const scoreStudentIds = parseInFilter(request.query.student_id, 'teacher weekly score student filter');
          expect(scoreStudentIds.every(id => rosterStudentIds.has(id)),
            'teacher weekly score student IDs must all belong to the scoped roster').toBeTruthy();
        }
        expect(termQueries.length).toBeGreaterThan(0);
        for (const request of termQueries) {
          const payload = JSON.parse(request.postData || '{}');
          expect(Array.isArray(payload.p_student_ids) && payload.p_student_ids.length > 0,
            'teacher term score RPC must receive an explicit student ID scope').toBeTruthy();
          expect(assignedSubjects).toContain(payload.p_subject,
            'teacher term score RPC subject must be one of the assigned subjects');
          expect(payload.p_student_ids.every(id => rosterStudentIds.has(String(id))),
            'teacher term score RPC student IDs must all belong to the scoped roster').toBeTruthy();
        }
      }
    }
  }
});
