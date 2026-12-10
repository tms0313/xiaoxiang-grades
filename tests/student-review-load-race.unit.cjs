const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'app-admin-audit.js'),
  'utf8'
);

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHarness() {
  const listeners = new Map();
  const recordContent = { innerHTML: '' };
  const refreshButton = {
    disabled: false,
    addEventListener(type, handler) {
      listeners.set('reviewRefreshButton:' + type, handler);
    }
  };
  const examSelect = {
    value: 'exam-1',
    disabled: false,
    addEventListener(type, handler) {
      listeners.set('reviewExamSelect:' + type, handler);
    }
  };
  const classSelect = {
    value: '',
    disabled: false,
    addEventListener(type, handler) {
      listeners.set('reviewClassSelect:' + type, handler);
    }
  };
  const content = { innerHTML: '' };
  const elements = {
    adminContent: content,
    reviewExamSelect: examSelect,
    reviewClassSelect: classSelect,
    reviewRefreshButton: refreshButton,
    reviewRecordContent: recordContent
  };
  const requests = new Map();

  const context = {
    examsByDateDescCache: [
      { id: 'exam-1', start_date: '2026-11-23', end_date: '2026-11-29' },
      { id: 'exam-2', start_date: '2026-11-16', end_date: '2026-11-22' }
    ],
    explicitlyActiveStudentsCache: [{
      id: 'student-1',
      student_code: 'G101',
      class_name: '國一班',
      full_name: '測試學生'
    }],
    // 新版週考檢閱狀態依學生實際選修科目判斷；測試需提供對應快取。
    studentSubjectsCache: (() => {
      const rows = [{
        student_id: 'student-1',
        subject: '國文',
        is_active: true
      }];
      let iterations = 0;
      const originalForEach = rows.forEach.bind(rows);
      rows.forEach = function (...args) {
        iterations += 1;
        return originalForEach(...args);
      };
      rows.getIterationCount = () => iterations;
      return rows;
    })(),
    scoresCache: [
      { student_id: 'student-1', exam_id: 'exam-1', subject: '國文', score: 85 },
      { student_id: 'student-1', exam_id: 'exam-2', subject: '國文', score: 90 }
    ],
    db: {
      from(table) {
        if (table === 'attendance_sessions') {
          return {
            select(columns) {
              assert.equal(columns, 'id, session_date, class_name, subject, attendance_records(student_id, attendance_status)');
              return {
                gte(column, date) {
                  assert.equal(column, 'session_date');
                  assert.ok(['2026-11-23', '2026-11-16'].includes(date));
                  return {
                    lte(endColumn, endDate) {
                      assert.equal(endColumn, 'session_date');
                      assert.equal(endDate, date === '2026-11-23' ? '2026-11-29' : '2026-11-22');
                      return Promise.resolve({ data: [], error: null });
                    }
                  };
                }
              };
            }
          };
        }

        assert.equal(table, 'score_review_records');
        return {
          select(columns) {
            assert.equal(columns, 'student_id, reviewed_at');
            return {
              eq(column, examId) {
                assert.equal(column, 'exam_id');
                const request = deferred();
                const queue = requests.get(String(examId)) || [];
                queue.push(request);
                requests.set(String(examId), queue);
                return request.promise;
              }
            };
          }
        };
      }
    },
    $(id) {
      return elements[id] || null;
    },
    escapeHtml(value) {
      return String(value ?? '');
    },
    formatDateRange(exam) {
      return exam.id;
    },
    formatWeeklyExamDateRange(exam) {
      return exam.id;
    }
  };

  vm.runInNewContext(source, context, { filename: 'app-admin-audit.js' });

  return {
    context,
    listeners,
    elements,
    requests,
    recordContent,
    refreshButton,
    examSelect,
    getSubjectIndexIterationCount() {
      return context.studentSubjectsCache.getIterationCount();
    }
  };
}

test('stale review query cannot overwrite the latest selected exam or unlock its refresh button', async () => {
  const harness = createHarness();
  const initialRender = harness.context.renderStudentReviewRecords('exam-1');
  const firstRequest = harness.requests.get('exam-1')[0];

  harness.examSelect.value = 'exam-2';
  const latestLoad = harness.listeners.get('reviewExamSelect:change')();
  const latestRequest = harness.requests.get('exam-2')[0];

  // The older request finishes first while the currently selected exam is still loading.
  firstRequest.resolve({
    data: [{ student_id: 'student-1', reviewed_at: '2026-12-01T10:00:00Z' }],
    error: null
  });
  await initialRender;

  assert.equal(harness.refreshButton.disabled, true);
  assert.match(harness.recordContent.innerHTML, /正在讀取檢閱紀錄/);
  assert.doesNotMatch(harness.recordContent.innerHTML, /已檢閱/);

  latestRequest.resolve({ data: [], error: null });
  await latestLoad;

  assert.equal(harness.getSubjectIndexIterationCount(), 1,
    'student subject index should be built once and reused when changing exam periods');
  assert.equal(harness.refreshButton.disabled, false);
  assert.match(harness.recordContent.innerHTML, /review-status-badge[^>]*>未檢閱/);
  assert.doesNotMatch(harness.recordContent.innerHTML, /review-status-badge[^>]*>已檢閱/);
});

test('a stale review query error does not replace the latest exam result', async () => {
  const harness = createHarness();
  const initialRender = harness.context.renderStudentReviewRecords('exam-1');
  const firstRequest = harness.requests.get('exam-1')[0];

  harness.examSelect.value = 'exam-2';
  const latestLoad = harness.listeners.get('reviewExamSelect:change')();
  const latestRequest = harness.requests.get('exam-2')[0];

  latestRequest.resolve({ data: [], error: null });
  await latestLoad;

  firstRequest.resolve({ data: null, error: { message: 'stale request failed' } });
  await initialRender;

  assert.match(harness.recordContent.innerHTML, /review-status-badge[^>]*>未檢閱/);
  assert.doesNotMatch(harness.recordContent.innerHTML, /stale request failed/);
  assert.equal(harness.refreshButton.disabled, false);
});
