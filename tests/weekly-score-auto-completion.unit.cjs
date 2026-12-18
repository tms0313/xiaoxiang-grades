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
  const fn = extractFunction('reconcileWeeklyScoreEntryStatus');
  const result = await vm.runInNewContext('(' + fn.replace(/^async function [^(]+/, 'async function') + ')', context)(entry, {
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
  assert.equal(updatedStatus, 'in_progress');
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
