/* ==================================================
   小象文教機構｜登入 Session 活動追蹤與閒置登出
   每個 Supabase session 各自記錄，依實際使用者操作計算閒置時間。
   ================================================== */

let currentActivitySessionId = "";
let activityCheckTimer = null;
let activityListenersRegistered = false;
let lastUserActivityAt = 0;
let lastActivityWriteAt = 0;
let idleLogoutTriggered = false;

const ACTIVITY_STORAGE_PREFIX = "xiaoxiang:last-user-activity:";
const ACTIVITY_WRITE_THROTTLE_MS = 10000;
const ACTIVITY_CHECK_INTERVAL_MS = 15000;

function getActivitySessionId(accessToken) {
  if (!accessToken || typeof accessToken !== "string") return "";
  try {
    const payload = accessToken.split(".")[1];
    if (!payload) return "";
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
    const claims = JSON.parse(decoded);
    return claims && claims.session_id ? String(claims.session_id) : "";
  } catch (error) {
    console.warn("無法解析登入 Session 識別碼", error);
    return "";
  }
}

function setActivitySession(session) {
  const nextSessionId = getActivitySessionId(session && session.access_token);
  if (nextSessionId !== currentActivitySessionId) {
    currentActivitySessionId = nextSessionId;
    lastUserActivityAt = 0;
    lastActivityWriteAt = 0;
    idleLogoutTriggered = false;
  }
}

function getIdleTimeoutForCurrentRole() {
  const role = currentProfile && currentProfile.role;
  if (role === "parent") return 60 * 60 * 1000;
  if (role === "teacher") return 2 * 60 * 60 * 1000;
  return 0; // 管理員不套用閒置自動登出
}

function getActivityStorageKey(sessionId) {
  return ACTIVITY_STORAGE_PREFIX + sessionId;
}

function readStoredActivityTime(sessionId) {
  try {
    const stored = Number(localStorage.getItem(getActivityStorageKey(sessionId)));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch (error) {
    return 0;
  }
}

function saveStoredActivityTime(sessionId, timestamp) {
  try {
    localStorage.setItem(getActivityStorageKey(sessionId), String(timestamp));
  } catch (error) {
    // 儲存空間不可用時仍以目前分頁的記憶體時間計算。
  }
}

async function recordCurrentSessionActivity(isActive, activityTimestamp) {
  const sessionId = currentActivitySessionId;
  const userId = currentUser && currentUser.id;
  if (!sessionId || !userId) return;
  try {
    const result = await db.from("user_activity").upsert({
      session_id: sessionId,
      user_id: userId,
      last_activity_at: new Date(activityTimestamp || Date.now()).toISOString(),
      is_active: isActive !== false
    }, { onConflict: "session_id" });
    if (result.error) console.warn("使用活動紀錄更新失敗", result.error);
  } catch (error) {
    console.warn("使用活動紀錄更新失敗", error);
  }
}

function registerUserActivity() {
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return;
  const now = Date.now();
  lastUserActivityAt = now;
  saveStoredActivityTime(currentActivitySessionId, now);

  if (now - lastActivityWriteAt >= ACTIVITY_WRITE_THROTTLE_MS) {
    lastActivityWriteAt = now;
    recordCurrentSessionActivity(true);
  }
}

function checkIdleTimeout() {
  if (!currentActivitySessionId || !currentUser || !currentUser.id || idleLogoutTriggered) return;
  const timeout = getIdleTimeoutForCurrentRole();
  if (!timeout) return;

  const elapsed = Date.now() - lastUserActivityAt;
  if (lastUserActivityAt && elapsed >= timeout) {
    idleLogoutTriggered = true;
    const roleLabel = currentProfile.role === "parent" ? "家長" : "教師";
    alert(roleLabel + "帳號已超過閒置時間，系統將自動登出，請重新登入。");
    handleLogout({ scope: "local" });
  }
}

function startActivityTracking() {
  if (activityCheckTimer !== null) {
    clearInterval(activityCheckTimer);
    activityCheckTimer = null;
  }
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return;

  const storedActivityAt = readStoredActivityTime(currentActivitySessionId);
  lastUserActivityAt = storedActivityAt || Date.now();
  if (!storedActivityAt) saveStoredActivityTime(currentActivitySessionId, lastUserActivityAt);
  lastActivityWriteAt = 0;
  idleLogoutTriggered = false;
  checkIdleTimeout();
  if (idleLogoutTriggered) return;
  // Session 還原不是使用者操作；保留原始活動時間，避免刷新頁面延長閒置期限。
  recordCurrentSessionActivity(true, lastUserActivityAt);

  if (!activityListenersRegistered) {
    ["pointerdown", "keydown", "touchstart", "click", "scroll", "input", "change"].forEach(function (eventName) {
      document.addEventListener(eventName, registerUserActivity, { passive: true, capture: true });
    });
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "hidden") checkIdleTimeout();
    });
    activityListenersRegistered = true;
  }

  activityCheckTimer = setInterval(checkIdleTimeout, ACTIVITY_CHECK_INTERVAL_MS);
}

async function markActivitySessionInactive() {
  const sessionId = currentActivitySessionId;
  const userId = currentUser && currentUser.id;
  if (!sessionId || !userId) return;
  try {
    const result = await db.from("user_activity").upsert({
      session_id: sessionId,
      user_id: userId,
      last_activity_at: new Date().toISOString(),
      is_active: false
    }, { onConflict: "session_id" });
    if (result.error) console.warn("使用活動紀錄更新失敗", result.error);
  } catch (error) {
    console.warn("使用活動紀錄更新失敗", error);
  }
}

async function stopActivityTracking(skipDatabaseUpdate) {
  if (activityCheckTimer !== null) {
    clearInterval(activityCheckTimer);
    activityCheckTimer = null;
  }
  if (!skipDatabaseUpdate) await markActivitySessionInactive();
  currentActivitySessionId = "";
  lastUserActivityAt = 0;
  lastActivityWriteAt = 0;
  idleLogoutTriggered = false;
}
