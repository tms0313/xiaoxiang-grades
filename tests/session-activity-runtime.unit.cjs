const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "app-activity.js"), "utf8");

function createHarness(rpcResult, auditMode = false) {
  const storage = new Map();
  const listeners = [];
  const intervals = [];
  let rpcCalls = 0;
  const now = 1800000000000;
  const context = {
    console,
    Date: class extends Date { static now() { return now; } },
    atob: global.atob,
    localStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); }
    },
    document: {
      addEventListener(name) { listeners.push(name); },
      visibilityState: "visible"
    },
    db: {
      async rpc(name, args) {
        rpcCalls += 1;
        assert.equal(name, "record_session_activity_checked");
        assert.equal(args.p_is_active, true);
        return typeof rpcResult === "function" ? rpcResult() : rpcResult;
      }
    },
    setInterval(fn, ms) { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval() {},
    setTimeout() { return 1; },
    clearTimeout() {},
    alert() {},
    isAutomatedAuditSession() { return auditMode; }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  vm.runInContext(
    'currentActivitySessionId = "session-test"; currentUser = { id: "user-test" }; currentProfile = { role: "admin" };',
    context
  );
  storage.set("xiaoxiang:session-start:session-test", String(now - 1000));
  storage.set("xiaoxiang:last-user-activity:session-test", String(now - 1000));
  return {
    context,
    listeners,
    intervals,
    get rpcCalls() { return rpcCalls; }
  };
}

test("activity tracking starts only after the database confirms the write", async () => {
  const h = createHarness({ data: true, error: null });
  const ready = await vm.runInContext("startActivityTracking()", h.context);
  assert.equal(ready, true);
  assert.equal(h.rpcCalls, 1);
  assert.ok(h.listeners.includes("pointerdown"));
  assert.equal(h.intervals.length, 1);
});

test("activity tracking stays disabled when the RPC returns false", async () => {
  const h = createHarness({ data: false, error: null });
  const ready = await vm.runInContext("startActivityTracking()", h.context);
  assert.equal(ready, false);
  assert.equal(h.rpcCalls, 1);
  assert.equal(h.listeners.length, 0);
  assert.equal(h.intervals.length, 0);
});

test("activity tracking stays disabled when the RPC reports an error", async () => {
  const h = createHarness({ data: null, error: { message: "network failure" } });
  const ready = await vm.runInContext("startActivityTracking()", h.context);
  assert.equal(ready, false);
  assert.equal(h.rpcCalls, 1);
  assert.equal(h.listeners.length, 0);
  assert.equal(h.intervals.length, 0);
});

test("automated audit mode intentionally skips the production activity RPC", async () => {
  const h = createHarness({ data: false, error: null }, true);
  const ready = await vm.runInContext("startActivityTracking()", h.context);
  assert.equal(ready, true);
  assert.equal(h.rpcCalls, 0);
  assert.ok(h.listeners.includes("pointerdown"));
  assert.equal(h.intervals.length, 1);
});
