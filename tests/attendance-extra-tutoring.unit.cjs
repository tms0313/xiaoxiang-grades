const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');

test('attendance page contains only scheduled courses and no extra tutoring controls', () => {
  assert.match(source, /<h3>當日課程<\/h3>/);
  assert.doesNotMatch(source, /到班加強|attendanceExtra|attendance-extra|customStudentId|23:59|dbTime/);
});

test('attendance records continue to load the full enrolled class for the selected subject', () => {
  assert.match(source, /\.from\("student_subjects"\)/);
  assert.match(source, /\.eq\("subject", selectedSession\.subject\)/);
  assert.match(source, /attendanceLoadedStudents = classStudents\.filter\(student => enrolledStudentIds\.has\(String\(student\.id\)\)\)/);
});

test('selected attendance course heading has no extra default top margin', () => {
  assert.match(source, /\.attendance-session-content-panel>h3\{margin-top:0\}/);
});
