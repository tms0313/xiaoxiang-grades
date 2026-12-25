const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');
const appStyles = fs.readFileSync(path.join(__dirname, '..', 'app-styles.css'), 'utf8');
const start = source.indexOf('function summarizeAttendanceRangeByStudent(');
const end = source.indexOf('\nfunction renderAttendanceWeeklyOverview()', start);
assert.ok(start >= 0 && end > start, 'attendance range summary helper must exist');
const sandbox = {};
vm.runInNewContext(source.slice(start, end) + '\nglobalThis.summarize = summarizeAttendanceRangeByStudent;', sandbox);

test('summarizes late minutes and unchecked check-ins for every class student', () => {
  const students = [
    { id: 's1', full_name: '甲' },
    { id: 's2', full_name: '乙' },
    { id: 's3', full_name: '丙' }
  ];
  const sessions = [
    { id: 'a', session_date: '2026-12-01', start_time: '18:00' },
    { id: 'b', session_date: '2026-12-03', start_time: '19:00' }
  ];
  const records = [
    { session_id: 'a', student_id: 's1', attendance_status: 'normal', late_minutes: 8, checkin_status: 'not_checked_in' },
    { session_id: 'b', student_id: 's1', attendance_status: 'normal', late_minutes: 5, checkin_status: 'checked_in' },
    { session_id: 'a', student_id: 's2', attendance_status: 'leave', late_minutes: 0, checkin_status: null },
    { session_id: 'b', student_id: 's2', attendance_status: 'absent', late_minutes: 0, checkin_status: null },
    { session_id: 'a', student_id: 's3', attendance_status: 'normal', late_minutes: 0, checkin_status: 'checked_in' },
    { session_id: 'missing', student_id: 's1', attendance_status: 'normal', late_minutes: 99, checkin_status: 'not_checked_in' }
  ];
  const result = sandbox.summarize(students, sessions, records);
  assert.equal(result.length, 3);
  assert.equal(result[0].lateTotal, 13);
  assert.equal(result[0].uncheckedCount, 1);
  assert.equal(result[1].lateTotal, 0);
  assert.equal(result[1].uncheckedCount, 0);
  assert.equal(result[1].leaveCount, 2);
  assert.equal(result[2].lateTotal, 0);
  assert.equal(result[2].uncheckedCount, 0);
  assert.equal(result[2].studentRecords.length, 1);
});

test('empty sessions and records still return zero-valued rows for the whole class', () => {
  const result = sandbox.summarize([{ id: 's1' }, { id: 's2' }], [], []);
  assert.equal(result.length, 2);
  for (const item of result) {
    assert.equal(item.lateTotal, 0);
    assert.equal(item.uncheckedCount, 0);
    assert.equal(item.studentRecords.length, 0);
  }
});

test('date-range summary uses paginated reads for students, sessions, and attendance records', () => {
  const overviewStart = source.indexOf('async function loadAttendanceWeeklyOverview()');
  const overviewEnd = source.indexOf('// 在原有出缺席管理頁面', overviewStart);
  const overview = source.slice(overviewStart, overviewEnd);
  assert.match(overview, /fetchAllRows\(\(\) => db\.from\("students"\)/);
  assert.match(overview, /fetchAllRows\(\(\) => db\.from\("attendance_sessions"\)/);
  assert.match(overview, /fetchAllRows\(\(\) => db\.from\("attendance_records"\)/);
});

test('attendance range filter uses the same two-click calendar range picker as weekly exam dates', () => {
  assert.match(source, /attendanceWeeklyDateRangeDisplay/);
  assert.match(source, /data-attendance-range-date/);
  assert.match(source, /請選擇開始日期/);
  assert.match(source, /請選擇結束日期/);
  assert.match(source, /attendanceWeeklyOverviewCalendarSelectingEnd/);
  assert.match(source, /attendanceWeeklyDateCalendarTrigger/);
});

test('each student row always displays aligned late, leave, and unchecked metrics including zero', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /遲到 <strong" \+ \(summary\.lateTotal > 0 \? " class='is-alert'" : ""\) \+ ">" \+ summary\.lateTotal \+ "<\/strong> 分鐘/);
  assert.match(markup, /請假 <strong" \+ \(summary\.leaveCount > 0 \? " class='is-alert'" : ""\) \+ ">" \+ summary\.leaveCount \+ "<\/strong> 次/);
  assert.match(markup, /未帶卡 <strong" \+ \(summary\.uncheckedCount > 0 \? " class='is-alert'" : ""\) \+ ">" \+ summary\.uncheckedCount \+ "<\/strong> 次/);
  assert.match(source, /attendance-weekly-student summary,\.attendance-weekly-student \.attendance-weekly-student-static-row\{display:flex;flex-direction:row;align-items:center;flex-wrap:wrap;column-gap:24px;row-gap:8px;padding:8px 10px/);
  assert.match(source, /attendance-weekly-student\{border:0;border-bottom:1px solid #e7edf3;border-radius:0;margin:0/);
  assert.match(appStyles, /全站統一字級[\s\S]*?font-size:20px;/);
  assert.doesNotMatch(source, /font-size\s*:/i);
  assert.match(source, /attendance-weekly-stat strong\{font-weight:600;color:#263445\}/);
  assert.match(source, /attendance-weekly-stat strong\.is-alert\{color:#c62828\}/);
  assert.match(source, /summary\.lateTotal > 0 \? " class='is-alert'"/);
  assert.match(source, /summary\.leaveCount > 0 \? " class='is-alert'"/);
  assert.match(source, /summary\.uncheckedCount > 0 \? " class='is-alert'"/);
});

test('student detail rows include only late, unchecked, leave, or absent records', () => {
  const helperStart = source.indexOf('function isAttendanceExceptionRecord(');
  const helperEnd = source.indexOf('\nfunction renderAttendanceWeeklyOverview()', helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, 'attendance exception predicate must exist');
  const sandbox = {};
  vm.runInNewContext(source.slice(helperStart, helperEnd) + '\nglobalThis.isException = isAttendanceExceptionRecord;', sandbox);
  const records = [
    { attendance_status: 'normal', late_minutes: 0, checkin_status: 'checked_in' },
    { attendance_status: 'normal', late_minutes: 12, checkin_status: 'checked_in' },
    { attendance_status: 'normal', late_minutes: 0, checkin_status: 'not_checked_in' },
    { attendance_status: 'leave', late_minutes: 0, checkin_status: null },
    { attendance_status: 'absent', late_minutes: 0, checkin_status: null }
  ];
  assert.deepEqual(records.map(record => sandbox.isException(record)), [false, true, true, true, true]);
});

test('student detail renderer filters normal on-time checked-in sessions', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /studentRecords\.filter\(isAttendanceExceptionRecord\)/);
  assert.match(markup, /exceptionRecords\.map\(record =>/);
  assert.match(markup, /exceptionRecords\.length/);
  assert.match(markup, /if \(!exceptionRecords\.length\)/);
  assert.match(markup, /attendance-weekly-student-static-row/);
  assert.doesNotMatch(markup, /沒有遲到、未打卡或請假紀錄/);
  assert.match(markup, /summary\.leaveCount > 0/);
});

test('attendance date calendar keeps its click inside while rerendering the first selected date', () => {
  const handlerStart = source.indexOf('function handleAttendanceOverviewCalendarClick(event)');
  const handlerEnd = source.indexOf('\nconst ATTENDANCE_OVERVIEW_CALENDAR_OUTSIDE_CLICK_BOUND', handlerStart);
  const handler = source.slice(handlerStart, handlerEnd);
  assert.match(handler, /const panel = event\.target\.closest\("#attendanceWeeklyDateCalendar"\);[\s\S]*?if \(!panel\) return;[\s\S]*?event\.stopPropagation\(\);/);
  assert.match(handler, /attendanceWeeklyOverviewCalendarSelectingEnd = true/);
  assert.match(handler, /attendanceWeeklyOverviewCalendarOpen = false/);
});

test('student summary uses more generous metric spacing and highlights only non-zero values', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /summary\.lateTotal > 0 \? " class='is-alert'"/);
  assert.match(markup, /summary\.leaveCount > 0 \? " class='is-alert'"/);
  assert.match(markup, /summary\.uncheckedCount > 0 \? " class='is-alert'"/);
  assert.match(source, /column-gap:24px;row-gap:8px;padding:8px 10px/);
  assert.match(source, /attendance-weekly-student\{border:0;border-bottom:1px solid #e7edf3;border-radius:0;margin:0/);
  assert.match(appStyles, /全站統一字級[\s\S]*?font-size:20px;/);
  assert.doesNotMatch(source, /font-size\s*:/i);
  assert.match(source, /font-weight:600;color:#263445/);
  assert.match(source, /strong\.is-alert\{color:#c62828\}/);
});

test('student exception detail table shows date, subject, attendance, late, and check-in without time', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /<th>日期<\/th><th>科目<\/th><th>出勤<\/th><th>遲到<\/th><th>打卡<\/th>/);
  assert.doesNotMatch(markup, /<th>時間<\/th>/);
  assert.match(markup, /formatDate\(record\.session\.session_date\)[\s\S]*record\.session\.subject[\s\S]*status[\s\S]*late[\s\S]*checkin/);
  assert.doesNotMatch(markup, /record\.session\.start_time/);
});

test('attendance range student list omits the overall period and class-wide totals banner', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.doesNotMatch(source, /統計期間：/);
  assert.doesNotMatch(source, /全班遲到合計/);
  assert.doesNotMatch(source, /未打卡合計/);
  assert.match(source, /host\.innerHTML =\s*\(summaries\.length \? cards/);
});

test('student exception detail labels leave records simply as 請假', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /attendance_status === "leave" \|\| record\.attendance_status === "absent" \? "請假" : "出席"/);
  assert.doesNotMatch(markup, /請假／缺席|請假\/缺席/);
});

test('attendance range filter label is 日期區間, not 考試日期區間', () => {
  const renderStart = source.indexOf('function renderAttendanceWeeklyOverview');
  const renderEnd = source.indexOf('function renderAttendanceManagement', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /<label for='attendanceWeeklyDateRangeDisplay'>日期區間<\/label>/);
  assert.doesNotMatch(markup, /考試日期區間/);
});

test('red attendance alerts use font weight 600 and only late-minute numerals are bold', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(source, /attendance-weekly-alert\{color:#c62828;font-weight:600\}/);
  assert.match(markup, /"<strong class='attendance-weekly-alert'>" \+ Number\(record\.late_minutes\) \+ "<\/strong> 分鐘"/);
  assert.doesNotMatch(markup, /Number\(record\.late_minutes\) \+ " 分鐘<\/strong>/);
});

test('students with zero exceptions render a static non-clickable row with no empty detail message', () => {
  const renderStart = source.indexOf('const cards = summaries.map');
  const renderEnd = source.indexOf('  host.innerHTML =', renderStart);
  const markup = source.slice(renderStart, renderEnd);
  assert.match(markup, /if \(!exceptionRecords\.length\)\s*\{\s*return "<div class='attendance-weekly-student"[\s\S]*?attendance-weekly-student-static-row/);
  assert.match(markup, /if \(!exceptionRecords\.length\)[\s\S]*?return "<div class='attendance-weekly-student"[\s\S]*?\}\s*return "<details class='attendance-weekly-student/);
  assert.doesNotMatch(markup, /此學生在選定日期範圍內沒有遲到、未打卡或請假紀錄/);
  assert.match(source, /attendance-weekly-student summary,\.attendance-weekly-student \.attendance-weekly-student-static-row/);
});

test('student exception detail table narrows date column and evenly spaces the other four columns', () => {
  assert.match(source, /attendance-weekly-detail-table\{width:100%;min-width:560px;table-layout:fixed;border-collapse:collapse\}/);
  assert.match(source, /<colgroup><col style='width:26%'><col style='width:18\.5%'><col style='width:18\.5%'><col style='width:18\.5%'><col style='width:18\.5%'><\/colgroup>/);
  assert.match(source, /<th>日期<\/th><th>科目<\/th><th>出勤<\/th><th>遲到<\/th><th>打卡<\/th>/);
});

test('mobile attendance detail table uses readable type and spacing', () => {
  assert.match(appStyles, /全站統一字級[\s\S]*?font-size:20px;/);
  assert.doesNotMatch(source, /font-size\s*:/i);
});
