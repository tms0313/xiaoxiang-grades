const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const parentSource = fs.readFileSync(
  path.join(__dirname, "..", "supabase/functions/admin-create-parent-account/index.ts"),
  "utf8"
);
const authSource = fs.readFileSync(
  path.join(__dirname, "..", "app-auth.js"),
  "utf8"
);
const managementSource = fs.readFileSync(
  path.join(__dirname, "..", "supabase/functions/admin-manage-teacher-account/index.ts"),
  "utf8"
);

test("new parent accounts use the fixed initial password and set the trusted first-login flag", () => {
  assert.match(parentSource, /const initialPassword = "123456";/);
  assert.match(parentSource, /must_change_password:\s*true/);
  assert.doesNotMatch(parentSource, /makeTemporaryPassword/);
});

test("the first-login form sends the newly chosen password for server verification", () => {
  assert.match(authSource, /action:\s*"complete_password_change",\s*password:\s*password/);
  assert.match(authSource, /isParent \? "目前使用的是初始密碼 123456。"/);
});

test("completion rejects the unchanged parent initial password", () => {
  assert.match(managementSource, /callerProfile\.role === "parent" && password === "123456"/);
});

test("completion requires the trusted first-login flag and verifies the current Auth password", () => {
  assert.match(managementSource, /must_change_password !== true/);
  assert.match(managementSource, /passwordVerifier\.auth\.signInWithPassword/);
  assert.match(managementSource, /must_change_password: false/);
  assert.ok(
    managementSource.indexOf("passwordVerifier.auth.signInWithPassword") <
    managementSource.indexOf("must_change_password: false"),
    "password proof must succeed before clearing the first-login flag"
  );
});
