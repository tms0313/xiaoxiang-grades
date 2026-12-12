const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function read(file) {
  return fs.readFileSync(path.join(__dirname, "..", file), "utf8");
}

test("unused teacherRoleIdsCache is removed from app state and admin data loading", () => {
  for (const file of ["app.js", "app-state.js", "app-admin-data.js"]) {
    assert.doesNotMatch(read(file), /teacherRoleIdsCache/);
  }
});

test("additional parent-and-teacher role support remains intact", () => {
  const adminData = read("app-admin-data.js");
  const teacherManagement = read("app-teachers.js");

  assert.match(adminData, /profileRolesCache = results\[7\]\.data \|\| \[\]/);
  assert.match(adminData, /const additionalTeacherIds = new Set\(profileRolesCache\.map/);
  assert.match(adminData, /isAdditionalTeacherRole: true/);
  assert.match(teacherManagement, /async function removeAdditionalTeacherRole\(userId\)/);
  assert.match(teacherManagement, /profile\.isAdditionalTeacherRole/);
});

test("additional teacher-role removal validates the profile only once", () => {
  const source = read("app-teachers.js");
  const start = source.indexOf("async function removeAdditionalTeacherRole(userId)");
  const end = source.indexOf("\nasync function createTeacherAccount", start);
  assert.ok(start >= 0 && end > start);
  const section = source.slice(start, end);
  assert.match(section, /if \(!profile \|\| !profile\.isAdditionalTeacherRole\) return;/);
  assert.doesNotMatch(section, /if \(!profile\) return;/);
});
