const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'attendance.js'), 'utf8');

test('extra tutoring selector is placed below the daily scheduled courses', () => {
  const daily = source.indexOf("<h3>當日課程</h3>");
  const extra = source.indexOf("<h3>到班加強</h3>");
  const content = source.indexOf("id='attendanceSessionContent'");
  assert.ok(daily >= 0 && extra > daily && content > extra);
});

test('extra tutoring requires class, student and subject before loading a single-student session', () => {
  assert.match(source, /attendanceExtraClass/);
  assert.match(source, /attendanceExtraStudent/);
  assert.match(source, /attendanceExtraSubject/);
  assert.match(source, /if \(!className \|\| !student \|\| !subject\)/);
  assert.match(source, /customStudentId: String\(student\.id\)/);
  assert.match(source, /if \(selectedSession\.customStudentId\) query = query\.eq\("id", selectedSession\.customStudentId\)/);
});

test('extra tutoring bypasses regular subject enrollment filtering and keeps its own session label', () => {
  assert.match(source, /classStudents\.length && !selectedSession\.customStudentId/);
  assert.match(source, /selectedSession\.customStudentId\s*\?\s*classStudents/);
  assert.match(source, /time: "到班加強"/);
  assert.match(source, /dbTime: "23:59"/);
  assert.match(source, /start_time: selectedSession\.dbTime \|\| selectedSession\.time/);
  assert.match(source, /"儲存加強紀錄"/);
});

test('selected attendance course heading has no extra default top margin', () => {
  assert.match(source, /\.attendance-session-content-panel>h3\{margin-top:0\}/);
});
