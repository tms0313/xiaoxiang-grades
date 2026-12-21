const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const scheduleStart = source.indexOf('const ATTENDANCE_WEEKLY_SCHEDULE = [');
const helperStart = source.indexOf('function getAttendanceScheduledSessions(', scheduleStart);
const helperEnd = source.indexOf('\n}', helperStart) + 2;

assert.ok(scheduleStart >= 0, 'weekly attendance schedule must exist');
assert.ok(helperStart > scheduleStart, 'schedule filtering helper must exist');
assert.ok(helperEnd > helperStart, 'schedule filtering helper must be complete');

const sandbox = {};
vm.runInNewContext(
  source.slice(scheduleStart, helperEnd) +
    '\nglobalThis.schedule = ATTENDANCE_WEEKLY_SCHEDULE;' +
    '\nglobalThis.getSessions = getAttendanceScheduledSessions;',
  sandbox
);

test('Thursday Chinese sessions keep paused classes disabled and restore grade three at 17:30', () => {
  const thursdayChinese = Array.from(sandbox.schedule).filter(item =>
    item.day === 4 && item.subject === '國文'
  );

  assert.equal(thursdayChinese.length, 3);
  assert.deepEqual(
    thursdayChinese.map(item => [item.className, item.time, item.enabled !== false]),
    [
      ['國二班', '17:30', false],
      ['國一班', '19:00', false],
      ['國三班', '17:30', true]
    ]
  );
});

test('only the restored grade-three Thursday Chinese session appears in daily attendance choices', () => {
  const thursdaySessions = Array.from(sandbox.getSessions(4));
  assert.deepEqual(
    thursdaySessions.map(item => [item.className, item.subject, item.time]),
    [['國三班', '國文', '17:30']]
  );
});

test('other weekday attendance sessions remain available and sorted by time', () => {
  const mondaySessions = Array.from(sandbox.getSessions(1));
  assert.deepEqual(
    mondaySessions.map(item => [item.className, item.subject, item.time]),
    [
      ['國二班', '英文', '18:00'],
      ['國二班', '數學', '19:00'],
      ['國一班', '數學', '19:00']
    ]
  );
  assert.equal(Array.from(sandbox.getSessions(6)).length, 4);
});


test('grade-two Monday and Wednesday math sessions use the requested rosters', () => {
  const monday = Array.from(sandbox.getSessions(1)).find(item =>
    item.className === '國二班' && item.subject === '數學'
  );
  const wednesday = Array.from(sandbox.getSessions(3)).find(item =>
    item.className === '國二班' && item.subject === '數學'
  );

  assert.equal(monday.time, '19:00');
  assert.deepEqual(Array.from(monday.includeStudentNames), ['楊子逸']);
  assert.equal(wednesday.time, '19:00');
  assert.deepEqual(Array.from(wednesday.includeStudentNames), ['楊子逸', '王婷瑜', '陳楀橖']);
});

test('grade-two Friday math excludes the three students assigned to Monday and Wednesday', () => {
  const friday = Array.from(sandbox.getSessions(5)).find(item =>
    item.className === '國二班' && item.subject === '數學'
  );

  assert.deepEqual(Array.from(friday.excludeStudentNames), ['楊子逸', '王婷瑜', '陳楀橖']);
});

test('weekday roster overrides do not change global subject enrollment', () => {
  const filterStart = source.indexOf('function filterAttendanceStudentsForSession(');
  const filterEnd = source.indexOf('\n}', filterStart) + 2;
  assert.ok(filterStart >= 0 && filterEnd > filterStart);
  const context = {};
  vm.runInNewContext(source.slice(filterStart, filterEnd) +
    '\nglobalThis.filterRoster = filterAttendanceStudentsForSession;', context);
  const students = [
    { id: 'yang', full_name: '楊子逸' },
    { id: 'wang', full_name: '王婷瑜' },
    { id: 'chen', full_name: '陳楀橖' },
    { id: 'other', full_name: '其他學生' }
  ];
  const enrolled = new Set(['yang', 'wang', 'chen', 'other']);

  assert.deepEqual(
    Array.from(context.filterRoster(students, enrolled, { includeStudentNames: ['楊子逸'] }))
      .map(student => student.full_name),
    ['楊子逸']
  );
  assert.deepEqual(
    Array.from(context.filterRoster(students, enrolled, { excludeStudentNames: ['楊子逸', '王婷瑜', '陳楀橖'] }))
      .map(student => student.full_name),
    ['其他學生']
  );
  assert.equal(enrolled.size, 4, 'global math enrollments remain unchanged');
});

test('2026/12/21–12/27 one-off attendance changes move only the requested three sessions', () => {
  const monday = Array.from(sandbox.getSessions(1, '2026-12-21'));
  assert.deepEqual(
    monday.map(item => [item.className, item.subject, item.time]),
    [
      ['國二班', '數學', '17:00'],
      ['國二班', '數學', '19:00'],
      ['國一班', '數學', '19:00']
    ]
  );

  const movedMath = monday.find(item => item.className === '國二班' && item.subject === '數學' && item.time === '17:00');
  assert.deepEqual(Array.from(movedMath.excludeStudentNames), ['楊子逸', '王婷瑜', '陳楀橖']);

  const filterStart = source.indexOf('function filterAttendanceStudentsForSession(');
  const filterEnd = source.indexOf('\\n}', filterStart) + 2;
  const filterContext = {};
  vm.runInNewContext(source.slice(filterStart, filterEnd) +
    '\\nglobalThis.filterRoster = filterAttendanceStudentsForSession;', filterContext);
  const roster = [
    { id: 'yang', full_name: '楊子逸' },
    { id: 'wang', full_name: '王婷瑜' },
    { id: 'chen', full_name: '陳楀橖' },
    { id: 'other', full_name: '其他學生' }
  ];
  assert.deepEqual(
    Array.from(filterContext.filterRoster(roster, new Set(roster.map(student => student.id)), movedMath))
      .map(student => student.full_name),
    ['其他學生']
  );

  const wednesday = Array.from(sandbox.getSessions(3, '2026-12-23'));
  assert.deepEqual(
    wednesday.filter(item => item.className === '國三班').map(item => [item.subject, item.time]),
    [['英文', '19:00']]
  );

  const friday = Array.from(sandbox.getSessions(5, '2026-12-25'));
  assert.deepEqual(
    friday.map(item => [item.className, item.subject, item.time]),
    [
      ['國二班', '英文', '13:00']
    ]
  );

  // 下一週恢復原本固定課表。
  assert.ok(Array.from(sandbox.getSessions(1, '2026-12-28')).some(item =>
    item.className === '國二班' && item.subject === '英文' && item.time === '18:00'
  ));
  assert.ok(Array.from(sandbox.getSessions(5, '2027-01-01')).some(item =>
    item.className === '國二班' && item.subject === '數學' && item.time === '17:00'
  ));
  assert.ok(Array.from(sandbox.getSessions(5, '2027-01-01')).some(item =>
    item.className === '國三班' && item.subject === '英文' && item.time === '19:00'
  ));
});
