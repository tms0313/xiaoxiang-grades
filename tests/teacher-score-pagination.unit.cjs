const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-teacher-dashboard.js'), 'utf8');

test('teacher score pagination has a unique deterministic tie-breaker', () => {
  const start = source.indexOf('teacherScoreQueries.push(function ()');
  const end = source.indexOf('\n      });', start);
  assert.ok(start >= 0 && end > start, 'teacher score query must exist');
  const query = source.slice(start, end);
  assert.match(query, /\.select\("id, student_id, exam_id, subject, scope, grade_level, score, correct_count"\)/);
  assert.match(query, /\.order\("student_id", \{ ascending: true \}\)/);
  assert.match(query, /\.order\("exam_id", \{ ascending: true \}\)/);
  assert.match(query, /\.order\("scope", \{ ascending: true \}\)/);
  assert.match(query, /\.order\("id", \{ ascending: true \}\)/);
});

test('teacher score pagination preserves subject and student batch filters', () => {
  const start = source.indexOf('teacherScoreQueries.push(function ()');
  const end = source.indexOf('\n      });', start);
  const query = source.slice(start, end);
  assert.match(query, /\.eq\("subject", assignment\.subject\)/);
  assert.match(query, /\.in\("student_id", batchIds\)/);
});
