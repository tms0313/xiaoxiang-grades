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
const SESSION_ACTIVITY_WRITE_TIMEOUT_MS = 15000;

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
  if (role === "parent") return 30 * 60 * 1000;
  if (role === "teacher") return 60 * 60 * 1000;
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
  // 自動化稽核明確排除活動紀錄，視為成功略過，不污染正式紀錄。
  if (!shouldRecordActivitySession()) return true;
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return false;
  try {
    const result = await db.rpc("record_session_activity_checked", {
      p_is_active: isActive !== false,
      p_activity_at: activityTimestamp ? new Date(activityTimestamp).toISOString() : null
    });
    if (result.error) {
      console.warn("使用活動紀錄更新失敗", result.error);
      return false;
    }
    if (result.data !== true) {
      console.warn("資料庫未確認建立本次 Session 活動紀錄");
      return false;
    }
    return true;
  } catch (error) {
    console.warn("使用活動紀錄更新失敗", error);
    return false;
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

async function startActivityTracking() {
  if (activityCheckTimer !== null) {
    clearInterval(activityCheckTimer);
    activityCheckTimer = null;
  }
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return false;

  const trackingSessionId = currentActivitySessionId;
  const trackingUserId = String(currentUser.id);
  const trackingGeneration = typeof appSessionGeneration === "number" ? appSessionGeneration : null;
  const now = Date.now();
  const sessionStartedAt = readStoredSessionStart(trackingSessionId);
  if (!sessionStartedAt) {
    // 還原舊 Session 若沒有可信的本機登入時間，不可把現在當成新登入時間。
    idleLogoutTriggered = true;
    idleLogoutPending = true;
    await enforceIdleLogout();
    return false;
  }
  const storedActivityAt = readStoredActivityTime(trackingSessionId);
  lastUserActivityAt = storedActivityAt || sessionStartedAt;
  if (!storedActivityAt) saveStoredActivityTime(trackingSessionId, lastUserActivityAt);
  lastActivityWriteAt = 0;
  idleLogoutTriggered = false;
  checkIdleTimeout();
  if (idleLogoutTriggered) return false;
  // 進入受保護頁面前，必須由資料庫確認此 Session 的活動紀錄已存在。
  // 還原 Session 使用原本保存的活動時間，不把重新整理當成新操作。
  let activityWriteTimeoutId = null;
  const activityRecorded = await Promise.race([
    recordCurrentSessionActivity(true, lastUserActivityAt),
    new Promise(function (resolve) {
      activityWriteTimeoutId = setTimeout(function () {
        resolve(false);
      }, SESSION_ACTIVITY_WRITE_TIMEOUT_MS);
    })
  ]);
  if (activityWriteTimeoutId !== null) clearTimeout(activityWriteTimeoutId);

  // RPC 等待期間可能已登出或切換帳號；舊請求不得替新 Session 啟動追蹤。
  if (
    (trackingGeneration !== null && trackingGeneration !== appSessionGeneration) ||
    !currentUser ||
    String(currentUser.id) !== trackingUserId ||
    currentActivitySessionId !== trackingSessionId
  ) return false;
  if (!activityRecorded) return false;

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
  return true;
}

async function markActivitySessionInactive() {
  if (!shouldRecordActivitySession()) return;
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return;
  try {
    const result = await db.rpc("record_session_activity", {
      p_is_active: false,
      p_activity_at: null
    });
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
