const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-parent.js'), 'utf8');

test('parent latest-three exam query uses a unique deterministic tie-breaker before limit', () => {
  const queryStart = source.indexOf('db.from("exams")');
  assert.ok(queryStart >= 0, 'parent exam query must exist');
  const limitIndex = source.indexOf('.limit(3)', queryStart);
  assert.ok(limitIndex > queryStart, 'parent exam query must retain the latest-three limit');
  const query = source.slice(queryStart, limitIndex);

  const dateOrder = query.indexOf('.order("start_date", { ascending: false, nullsFirst: false })');
  const idOrder = query.indexOf('.order("id", { ascending: false })');
  assert.ok(dateOrder >= 0, 'exams must remain ordered by start date descending');
  assert.ok(idOrder > dateOrder, 'exam id descending must break ties after start date');
});
