const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const migration = fs.readFileSync(
  path.join(__dirname, "..", "supabase", "migrations", "20261216113602_fix_boolean_refresh_token_session_validation.sql"),
  "utf8"
);
const checkedMigration = fs.readFileSync(
  path.join(__dirname, "..", "supabase", "migrations", "20261217090000_add_checked_session_activity_rpc.sql"),
  "utf8"
);
const accessMigration = fs.readFileSync(
  path.join(__dirname, "..", "supabase", "migrations", "20261216064500_lock_session_activity_writes.sql"),
  "utf8"
);

test("activity RPC locks the matching auth session before writing", () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /from auth\.sessions s[\s\S]*?s\.id = v_session_id[\s\S]*?s\.user_id = v_user_id[\s\S]*?for update/i);
  assert.match(migration, /if not found then\s+return;\s+end if;/i);
});

test("activity RPC refuses sessions without an unrevoked refresh token", () => {
  assert.match(migration, /from auth\.refresh_tokens rt[\s\S]*?rt\.session_id = v_session_id[\s\S]*?COALESCE\(rt\.revoked, false\) = false[\s\S]*?for share/i);
});

test("activity timestamps cannot move backwards and revoked sessions cannot be reactivated", () => {
  assert.match(migration, /greatest\(public\.user_activity\.last_activity_at, excluded\.last_activity_at\)/i);
  assert.match(migration, /is_active = excluded\.is_active/i);
  assert.match(accessMigration, /alter function public\.record_session_activity\(boolean, timestamptz\) owner to postgres/i);
  assert.match(accessMigration, /grant execute on function public\.record_session_activity\(boolean, timestamptz\) to authenticated/i);
  assert.match(accessMigration, /revoke all on function public\.record_session_activity\(boolean, timestamptz\) from anon/i);
});

test("checked activity RPC returns true only after a successful upsert", () => {
  assert.match(checkedMigration, /record_session_activity_checked/i);
  assert.match(checkedMigration, /returns boolean/i);
  assert.ok(checkedMigration.includes("IF NOT FOUND THEN\\n    RETURN false;\\n  END IF;"));
  assert.match(checkedMigration, /get diagnostics v_rows = row_count/i);
  assert.match(checkedMigration, /return v_rows = 1/i);
  assert.ok(checkedMigration.toLowerCase().includes("revoke all on function public.record_session_activity_checked"));
  assert.ok(checkedMigration.toLowerCase().includes("grant execute on function public.record_session_activity_checked(boolean, timestamptz) to authenticated"));
});
