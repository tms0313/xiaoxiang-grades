const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-students.js'), 'utf8');
const start = source.indexOf('const STUDENT_CODE_COLLATOR =');
const end = source.indexOf('\nfunction renderStudents()', start);
assert.ok(start >= 0 && end > start, 'student management sorting helpers must exist');

let collatorCreations = 0;
const NativeCollator = Intl.Collator;
const sandbox = {
  Intl: {
    Collator: function (...args) {
      collatorCreations++;
      return new NativeCollator(...args);
    }
  },
  studentsCache: []
};
vm.runInNewContext(
  source.slice(start, end) +
    '\nglobalThis.getSortedStudentManagementStudents = getSortedStudentManagementStudents;',
  sandbox
);

test('creates the code and Chinese-name collators once when the module loads', () => {
  assert.equal(collatorCreations, 2);
});

test('reuses the Chinese-name collator for equal student codes', () => {
  sandbox.studentsCache = [
    { student_code: 'G1', full_name: '陳小明' },
    { student_code: 'G1', full_name: '王小華' },
    { student_code: 'G1', full_name: '林小美' }
  ];
  const sorted = sandbox.getSortedStudentManagementStudents();
  assert.deepEqual(
    Array.from(sorted, student => student.full_name),
    ['林小美', '王小華', '陳小明']
  );
  assert.equal(collatorCreations, 2, 'sorting must not create additional collators');
});

test('preserves natural student-code ordering and sorted-result caching', () => {
  sandbox.studentsCache = [
    { student_code: 'G10', full_name: '十號' },
    { student_code: 'G2', full_name: '二號' },
    { student_code: 'G1', full_name: '一號' }
  ];
  const first = sandbox.getSortedStudentManagementStudents();
  const second = sandbox.getSortedStudentManagementStudents();
  assert.deepEqual(Array.from(first, student => student.student_code), ['G1', 'G2', 'G10']);
  assert.strictEqual(second, first);
  assert.equal(collatorCreations, 2);
});
