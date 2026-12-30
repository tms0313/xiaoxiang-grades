const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const start = source.indexOf('function filterAttendanceStudentsForSession(');
const end = source.indexOf('let attendanceSelectedDate', start);
assert.ok(start >= 0 && end > start, 'attendance roster helpers must exist');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function createQuery(resultPromise) {
  const query = {
    select() { return query; },
    eq() { return query; },
    in() { return query; },
    order() { return query; },
    then(resolve, reject) { return resultPromise.then(resolve, reject); }
  };
  return query;
}

test('attendance roster prefetch shares raw class/subject data while applying each session filter independently', async () => {
  const calls = [];
  const students = deferred();
  const enrollments = deferred();
  const sandbox = {
    attendanceRosterCache: new Map(),
    db: {
      from(table) {
        calls.push(table);
        return createQuery(table === 'students' ? students.promise : enrollments.promise);
      }
    }
  };
  vm.runInNewContext(source.slice(start, end) +
    '\nglobalThis.getRoster = getAttendanceRosterForSession; globalThis.getCacheSize = () => attendanceRosterCache.size;', sandbox);

  const included = { className: '國二班', subject: '數學', includeStudentNames: ['甲生'] };
  const excluded = { className: '國二班', subject: '數學', excludeStudentNames: ['甲生'] };
  const first = sandbox.getRoster(included);
  const second = sandbox.getRoster(excluded);
  assert.deepEqual(calls, ['students']);

  students.resolve({ data: [
    { id: '1', student_code: 'G001', full_name: '甲生' },
    { id: '2', student_code: 'G002', full_name: '乙生' }
  ], error: null });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['students', 'student_subjects']);
  enrollments.resolve({ data: [{ student_id: '1' }, { student_id: '2' }], error: null });

  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.equal(firstResult.error, null);
  assert.equal(secondResult.error, null);
  assert.deepEqual(JSON.parse(JSON.stringify(firstResult.data.map(item => item.full_name))), ['甲生']);
  assert.deepEqual(JSON.parse(JSON.stringify(secondResult.data.map(item => item.full_name))), ['乙生']);
  assert.equal(sandbox.getCacheSize(), 1);
  assert.deepEqual(calls, ['students', 'student_subjects']);
});

test('failed roster reads are removed from cache so the next request retries', async () => {
  let attempts = 0;
  const sandbox = {
    attendanceRosterCache: new Map(),
    db: {
      from() {
        attempts++;
        return createQuery(Promise.resolve({
          data: null,
          error: attempts === 1 ? { message: 'temporary error' } : null
        }));
      }
    }
  };
  vm.runInNewContext(source.slice(start, end) +
    '\nglobalThis.getRoster = getAttendanceRosterForSession;', sandbox);
  const session = { className: '國一班', subject: '英文' };
  const failed = await sandbox.getRoster(session);
  assert.equal(failed.error.message, 'temporary error');
  await Promise.resolve();
  const retried = await sandbox.getRoster(session);
  assert.equal(retried.error, null);
  assert.equal(attempts, 2);
});
