/* ==================================================
   小象文教機構｜登入 Session 活動追蹤
   每個 Supabase session 各自記錄，避免多裝置互相覆蓋。
   ================================================== */

let currentActivitySessionId = "";
let activityHeartbeatTimer = null;
let activityVisibilityListenerRegistered = false;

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
  currentActivitySessionId = getActivitySessionId(session && session.access_token);
}

async function recordCurrentSessionActivity(isActive) {
  const sessionId = currentActivitySessionId;
  const userId = currentUser && currentUser.id;
  if (!sessionId || !userId) return;
  try {
    const result = await db.from("user_activity").upsert({
      session_id: sessionId,
      user_id: userId,
      last_activity_at: new Date().toISOString(),
      is_active: isActive !== false
    }, { onConflict: "session_id" });
    if (result.error) console.warn("使用活動紀錄更新失敗", result.error);
  } catch (error) {
    console.warn("使用活動紀錄更新失敗", error);
  }
}

function startActivityTracking() {
  if (activityHeartbeatTimer !== null) clearInterval(activityHeartbeatTimer);
  if (!currentActivitySessionId || !currentUser || !currentUser.id) return;

  recordCurrentSessionActivity(true);
  activityHeartbeatTimer = setInterval(function () {
    if (document.visibilityState !== "hidden") recordCurrentSessionActivity(true);
  }, 60000);

  if (!activityVisibilityListenerRegistered) {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "hidden") recordCurrentSessionActivity(true);
    });
    activityVisibilityListenerRegistered = true;
  }
}

async function stopActivityTracking() {
  if (activityHeartbeatTimer !== null) {
    clearInterval(activityHeartbeatTimer);
    activityHeartbeatTimer = null;
  }
  await recordCurrentSessionActivity(false);
  currentActivitySessionId = "";
}
