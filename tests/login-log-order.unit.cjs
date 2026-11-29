const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-admin-audit.js'), 'utf8');

test('login log recent-200 query has deterministic tie-break ordering', () => {
  const start = source.indexOf('db.from("login_events")');
  const end = source.indexOf('.limit(200)', start);
  assert.ok(start >= 0 && end > start, 'recent login log query must exist');
  const query = source.slice(start, end + '.limit(200)'.length);
  assert.match(query, /\.select\("id, user_id, created_at"\)/);
  assert.match(query, /\.order\("created_at", \{ ascending: false \}\)/);
  assert.match(query, /\.order\("id", \{ ascending: false \}\)/);
  assert.match(query, /\.limit\(200\)/);
});
