const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migration = fs.readFileSync(
  path.join(__dirname, "..", "supabase/migrations/20261212004245_add_missing_foreign_key_indexes.sql"),
  "utf8"
);

test("monthly attendance review student foreign key has a dedicated index", () => {
  assert.match(
    migration,
    /CREATE INDEX IF NOT EXISTS monthly_attendance_review_records_student_id_idx\s+ON public\.monthly_attendance_review_records USING btree \(student_id\)/i
  );
});

test("weekly score entry created_by and updated_by foreign keys have dedicated indexes", () => {
  assert.match(
    migration,
    /CREATE INDEX IF NOT EXISTS weekly_score_entries_created_by_idx\s+ON public\.weekly_score_entries USING btree \(created_by\)/i
  );
  assert.match(
    migration,
    /CREATE INDEX IF NOT EXISTS weekly_score_entries_updated_by_idx\s+ON public\.weekly_score_entries USING btree \(updated_by\)/i
  );
});

test("foreign key index migration is additive and does not modify rows or policies", () => {
  assert.equal((migration.match(/CREATE INDEX IF NOT EXISTS/g) || []).length, 3);
  assert.doesNotMatch(migration, /DROP\s+(TABLE|INDEX|POLICY)|DELETE\s+FROM|UPDATE\s+public\./i);
});
