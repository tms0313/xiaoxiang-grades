const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-score-entry-bulk.js'), 'utf8');

function extractFunction(name) {
  const start = source.indexOf('async function ' + name + '(');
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

async function runReconcile({ students, scores, initialStatus = 'in_progress', className = '國二班', subject = '自然' }) {
  let updatedStatus = null;
  const entry = { id: 'entry-1', status: initialStatus };
  const context = {
    appSessionGeneration: 1,
    isCurrentAppSession: (generation, userId) => generation === 1 && userId === 'user-1',
    scoreEntryStudentsByClassSubject: new Map([[JSON.stringify([className, subject]), students]]),
    getSortedWeeklyScoreEntryStudents: rows => rows,
    isGrade3Class: name => name === '國三班',
    isGrade3Math: (name, sub) => name === '國三班' && sub === '數學',
    db: {
      from(table) {
        if (table === 'weekly_score_entries') {
          return {
            update(payload) {
              updatedStatus = payload.status;
              return {
                eq() {
                  return {
                    select() {
                      return {
                        single: async () => ({ data: { id: 'entry-1', status: payload.status }, error: null })
                      };
                    }
                  };
                }
              };
            }
          };
        }
        assert.equal(table, 'scores');
        return {
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      eq: async () => ({ data: scores, error: null })
                    };
                  }
                };
              }
            };
          },
        };
      }
    }
  };
  const helperStart = source.indexOf('function getWeeklyScoreEntryCompletionState(');
  const helperEnd = source.indexOf('\n}', helperStart) + 2;
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'completion helper must exist');
  const helper = source.slice(helperStart, helperEnd);
  const fn = extractFunction('reconcileWeeklyScoreEntryStatus');
  const result = await vm.runInNewContext(helper + '\n(' + fn.replace(/^async function [^(]+/, 'async function') + ')', context)(entry, {
    exam_id: 'exam-1', class_name: className, subject, scope: '範圍一'
  }, 'user-1');
  return { result, updatedStatus };
}

test('all active subject students with scores automatically become completed', async () => {
  const { result, updatedStatus } = await runReconcile({
    students: [{ id: 's1' }, { id: 's2' }],
    scores: [{ student_id: 's1', score: 80 }, { student_id: 's2', score: 90 }]
  });
  assert.equal(updatedStatus, 'completed');
  assert.equal(result.status, 'completed');
});

test('partial scores remain in progress', async () => {
  const { result, updatedStatus } = await runReconcile({
    students: [{ id: 's1' }, { id: 's2' }],
    scores: [{ student_id: 's1', score: 80 }]
  });
  assert.equal(updatedStatus, null);
  assert.equal(result.status, 'in_progress');
});

test('no student scores return the entry to draft', async () => {
  const { result, updatedStatus } = await runReconcile({
    students: [{ id: 's1' }, { id: 's2' }],
    scores: [],
    initialStatus: 'completed'
  });
  assert.equal(updatedStatus, 'draft');
  assert.equal(result.status, 'draft');
});

test('leave records count as completed student records', async () => {
  const { result, updatedStatus } = await runReconcile({
    students: [{ id: 's1' }, { id: 's2' }],
    scores: [{ student_id: 's1', score: 80 }, { student_id: 's2', score: null, grade_level: '請假' }]
  });
  assert.equal(updatedStatus, 'completed');
  assert.equal(result.status, 'completed');
});

test('an empty subject roster does not change the stored status', async () => {
  const { result, updatedStatus } = await runReconcile({
    students: [],
    scores: [],
    initialStatus: 'in_progress'
  });
  assert.equal(updatedStatus, null);
  assert.equal(result.status, 'in_progress');
});

test('grade-three math requires a numeric score while leave is complete', async () => {
  const { updatedStatus } = await runReconcile({
    students: [{ id: 's1' }, { id: 's2' }],
    scores: [
      { student_id: 's1', score: 88, grade_level: 'A' },
      { student_id: 's2', score: null, grade_level: '請假' }
    ],
    className: '國三班',
    subject: '數學'
  });
  assert.equal(updatedStatus, 'completed');
});

test('grade-three non-math requires correct_count while score alone is insufficient', async () => {
  const { updatedStatus } = await runReconcile({
    students: [{ id: 's1' }, { id: 's2' }],
    scores: [
      { student_id: 's1', score: 90, correct_count: 20 },
      { student_id: 's2', score: 85, correct_count: null }
    ],
    className: '國三班',
    subject: '英文'
  });
  assert.equal(updatedStatus, null);
});
