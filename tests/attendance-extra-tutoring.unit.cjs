const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');

test('extra tutoring attendance feature and its custom single-student flow are removed', () => {
  assert.doesNotMatch(source, /到班加強|attendanceExtra|customStudentId|attendance-extra|加強紀錄/);
  assert.match(source, /attendanceLoadedStudents = filterAttendanceStudentsForSession\(\s*classStudents, enrolledStudentIds, selectedSession\s*\)/);
  assert.match(source, /儲存全班紀錄/);
});
