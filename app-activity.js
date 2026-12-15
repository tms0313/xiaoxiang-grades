/* ==================================================
   小象文教機構｜登入 Session 活動追蹤與固定期限登出
   每個 Supabase session 獨立計時，到期不因操作而延長。
   ================================================== */

let currentActivitySessionId = "";
let activityCheckTimer = null;
let activityListenersRegistered = false;
let lastUserActivityAt = 0;
let lastActivityWriteAt = 0;
let idleLogoutTriggered = false;
let idleLogoutRetryTimer = null;
let idleLogoutPending = false;

const SESSION_START_STORAGE_PREFIX = "xiaoxiang:session-start:";
const ACTIVITY_STORAGE_PREFIX = "xiaoxiang:last-user-activity:";
const ACTIVITY_WRITE_THROTTLE_MS = 10000;
const ACTIVITY_CHECK_INTERVAL_MS = 15000;

function shouldRecordActivitySession() {
  return typeof isAutomatedAuditSession !== "function" || !isAutomatedAuditSession();
}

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

function setActivitySession(session, isFreshLogin) {
  const nextSessionId = getActivitySessionId(session && session.access_token);
  if (nextSessionId !== currentActivitySessionId) {
    currentActivitySessionId = nextSessionId;
    lastUserActivityAt = 0;
    lastActivityWriteAt = 0;
    idleLogoutTriggered = false;
    if (isFreshLogin && currentActivitySessionId) {
      const now = Date.now();
      saveStoredSessionStart(currentActivitySessionId, now);
      saveStoredActivityTime(currentActivitySessionId, now);
      lastUserActivityAt = now;
    }
  }
}

function getIdleTimeoutForCurrentRole() {
  const role = currentProfile && currentProfile.role;
  if (role === "parent") return 60 * 60 * 1000;
  if (role === "teacher") return 2 * 60 * 60 * 1000;
  return 0; // 管理員不套用閒置自動登出
}

function getSessionStartStorageKey(sessionId) {
  return SESSION_START_STORAGE_PREFIX + sessionId;
}

function readStoredSessionStart(sessionId) {
  try {
    const stored = Number(localStorage.getItem(getSessionStartStorageKey(sessionId)));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch (error) {
    return 0;
  }
}

function saveStoredSessionStart(sessionId, timestamp) {
  try {
    localStorage.setItem(getSessionStartStorageKey(sessionId), String(timestamp));
  } catch (error) {
    // 無法使用 localStorage 時，退回目前分頁的記憶體計時。
  }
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
  if (!shouldRecordActivitySession()) return;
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
  if (idleLogoutTriggered || !currentActivitySessionId || !currentUser || !currentUser.id) return;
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

  // 讀取共用 localStorage，讓同一瀏覽器的其他分頁操作也能延續閒置時間。
  const latestStoredActivityAt = readStoredActivityTime(currentActivitySessionId);
  if (latestStoredActivityAt > lastUserActivityAt) lastUserActivityAt = latestStoredActivityAt;

  if (lastUserActivityAt && Date.now() - lastUserActivityAt >= timeout) {
    idleLogoutTriggered = true;
    idleLogoutPending = true;
    const roleLabel = currentProfile.role === "parent" ? "家長" : "教師";
    alert(roleLabel + "帳號已達閒置期限，系統將撤銷本裝置登入並自動登出，請重新登入。");
    enforceIdleLogout();
  }
}

async function enforceIdleLogout() {
  if (!idleLogoutPending || idleLogoutRetryTimer !== null) return;
  const signedOut = await handleLogout({ scope: "local", preserveActivityOnFailure: true });
  if (signedOut) {
    idleLogoutPending = false;
    return;
  }

  // 登出 API 暫時失敗時鎖住頁面，不恢復活動時間，也不允許繼續使用受保護資料。
  if (typeof appRoot !== "undefined" && appRoot) {
    appRoot.innerHTML = "<section style='max-width:560px;margin:15vh auto;padding:28px;text-align:center'><h2>登入期限已到</h2><p>系統正在撤銷本裝置的登入狀態。請保持網路連線，完成後重新登入。</p><p>目前已暫停系統操作。</p></section>";
  }
  idleLogoutRetryTimer = setTimeout(function () {
    idleLogoutRetryTimer = null;
    enforceIdleLogout();
  }, 10000);
}

function startActivityTracking() {
  if (activityCheckTimer !== null) {
    clearInterval(activityCheckTimer);
    activityCheckTimer = null;
  }
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return;

  const now = Date.now();
  const sessionStartedAt = readStoredSessionStart(currentActivitySessionId);
  if (!sessionStartedAt) {
    // 還原舊 Session 若沒有可信的本機登入時間，不可把現在當成新登入時間。
    idleLogoutTriggered = true;
    idleLogoutPending = true;
    enforceIdleLogout();
    return;
  }
  const storedActivityAt = readStoredActivityTime(currentActivitySessionId);
  lastUserActivityAt = storedActivityAt || sessionStartedAt;
  if (!storedActivityAt) saveStoredActivityTime(currentActivitySessionId, lastUserActivityAt);
  lastActivityWriteAt = 0;
  idleLogoutTriggered = false;
  checkIdleTimeout();
  if (idleLogoutTriggered) return;
  // 還原 Session 不會重設固定登入期限，也不會偽裝成新的使用者操作。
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
  if (!shouldRecordActivitySession()) return;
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
  if (idleLogoutRetryTimer !== null) {
    clearTimeout(idleLogoutRetryTimer);
    idleLogoutRetryTimer = null;
  }
  idleLogoutPending = false;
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
