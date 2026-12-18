const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const start = source.indexOf('function filterAttendanceStudentsForSession(');
const end = source.indexOf('let attendanceSelectedDate', start);
assert.ok(start >= 0 && end > start, 'attendance roster helpers must exist');

test('attendance roster prefetch reuses pending class and subject results and preserves session-specific filters', async () => {
  const calls = [];
  let resolveStudents;
  let resolveEnrollments;
  const studentsPromise = new Promise(resolve => { resolveStudents = resolve; });
  const enrollmentsPromise = new Promise(resolve => { resolveEnrollments = resolve; });
  const sandbox = {
    attendanceRosterCache: new Map(),
    db: {
      from(table) {
        calls.push(table);
        const query = {
          select() { return query; },
          eq() { return query; },
          in() { return query; },
          order() { return table === 'students' ? studentsPromise : enrollmentsPromise; }
        };
        return query;
      }
    }
  };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.getRoster = getAttendanceRosterForSession;', sandbox);
  const session = { className: '國二班', subject: '數學', includeStudentNames: ['甲生'] };
  const first = sandbox.getRoster(session);
  const second = sandbox.getRoster(session);
  assert.equal(first, second);
  assert.deepEqual(calls, ['students']);

  resolveStudents({ data: [
    { id: '1', student_code: 'G001', full_name: '甲生' },
    { id: '2', student_code: 'G002', full_name: '乙生' }
  ], error: null });
  await Promise.resolve();
  assert.deepEqual(calls, ['students', 'student_subjects']);
  resolveEnrollments({ data: [{ student_id: '1' }, { student_id: '2' }], error: null });
  const result = await first;
  assert.equal(result.error, null);
  assert.deepEqual(JSON.parse(JSON.stringify(result.data)), [
    { id: '1', student_code: 'G001', full_name: '甲生' }
  ]);
  assert.equal(await sandbox.getRoster(session), first);
  assert.deepEqual(calls, ['students', 'student_subjects']);
});

test('failed roster reads are not retained in cache', async () => {
  let attempts = 0;
  const sandbox = {
    attendanceRosterCache: new Map(),
    db: {
      from() {
        const query = { select() { return query; }, eq() { return query; }, order() {
          attempts++;
          return Promise.resolve({ data: null, error: { message: 'temporary error' } });
        } };
        return query;
      }
    }
  };
  vm.runInNewContext(source.slice(start, end) + '\nglobalThis.getRoster = getAttendanceRosterForSession;', sandbox);
  const session = { className: '國一班', subject: '英文' };
  const result = await sandbox.getRoster(session);
  assert.equal(result.error.message, 'temporary error');
  await Promise.resolve();
  await sandbox.getRoster(session);
  assert.equal(attempts, 2);
});
