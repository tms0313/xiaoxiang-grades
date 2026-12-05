const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app-monthly-attendance-review.js'), 'utf8');

test('monthly attendance review tab synchronizes active state across admin navigation buttons', () => {
  const branch = source.match(/if \(activeTab === "monthlyAttendanceReviews"\) \{([\s\S]*?)renderMonthlyAttendanceReviewRecords\(\);/);
  assert.ok(branch, 'monthly attendance review render branch must exist');
  assert.match(branch[1], /querySelectorAll\("\.tab-btn"\)/);
  assert.match(branch[1], /classList\.toggle\("active", button\.dataset\.tab === activeTab\)/);
});
