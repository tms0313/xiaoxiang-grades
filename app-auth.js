/* ==================================================
   小象文教機構｜登入與帳號驗證流程
   依賴 app.js 提供的 Supabase client、全域狀態及共用函式。
   由 index.html 在 app.js 前載入；保留既有全域函式名稱。
   包含登入、首次登入密碼設定及系統初始化流程。
   ================================================== */

// 自動化字體稽核使用專用 URL 標記，仍正常驗證帳號與角色，但不污染正式登入紀錄。
function isAutomatedAuditSession() {
  const params = new URLSearchParams(window.location.search);
  return params.get("automation-audit") === "1" ||
    params.get("automation-admin-tab-performance") === "1" ||
    params.get("automation-visual-audit") === "1";
}

// 只在使用者明確輸入帳密並成功驗證後記錄登入；重新載入既有 Session 不算新登入。
let pendingLoginEventUserId = "";

function loginPage() {
  document.body.classList.remove("parent-page", "teacher-page");
  appRoot.classList.remove("standard-font-screen");
  appRoot.innerHTML =
    "<div class='login-wrap'>" +
      "<div class='login-card'>" +
        "<h1>小象文教機構</h1>" +
        " <p>成績查詢系統</p>" +
        "<div id='systemMessage' class='system-message'></div>" +
        "<form id='loginForm'>" +
          "<div class='field'><label for='email'>登入帳號</label>" +
            "<input id='email' type='text' placeholder='請輸入電子郵件' autocomplete='username' required>" +
          "</div>" +
          "<div class='field'><label for='password'>登入密碼</label>" +
            "<input id='password' type='password' placeholder='請輸入密碼' autocomplete='current-password' required>" +
          "</div>" +
          "<button class='btn' type='submit' id='loginButton'>登入系統</button>" +
        "</form>" +
        "<div class='forgot-password'>" +
          "<strong>忘記密碼了嗎？</strong><br>" +
          "請聯繫管理員索取臨時密碼。<br>" +
          "<span class='login-password-reminder'>登入後，請記得修改密碼。</span>" +
        "</div>" +
      "</div>" +
    "</div>" +
    "<div class='footer'>© 小象文教機構</div>";

  $("loginForm").addEventListener("submit", handleLogin);
}

// ==================================================
// 4. 登入、登出
// ==================================================

async function handleLogin(event) {
  event.preventDefault();

  const loginAccount = $("email").value.trim();
  const password = $("password").value;
  const button = $("loginButton");

  button.disabled = true;
  button.textContent = "登入中……";

  try {
    let loginCredentials;

    if (loginAccount.includes("@")) {
      // 原有 Email 帳號維持不變
      loginCredentials = {
        email: loginAccount.toLowerCase(),
        password
      };
    } else {
      // 將家長輸入的手機號碼轉成固定的內部登入 Email
      loginCredentials = {
        email: phoneLoginEmail(loginAccount),
        password
      };
    }

    const result = await db.auth.signInWithPassword(loginCredentials);
    if (result.error) throw result.error;

    currentUser = result.data.user;
    setActivitySession(result.data.session, true);
    pendingLoginEventUserId = !isAutomatedAuditSession() && currentUser && currentUser.id
      ? String(currentUser.id)
      : "";
    await loadCurrentProfile();

  } catch (error) {
    pendingLoginEventUserId = "";
    showMessage("登入失敗：" + error.message, "error");
    button.disabled = false;
    button.textContent = "登入系統";
  }
}

function resetSessionStateAfterLogout() {
  // 登出事件只負責協調各模組；模組內部狀態由各模組自行重設。
  pendingLoginEventUserId = "";
  resetSharedAppStateAfterLogout();
  resetParentSessionStateAfterLogout();
  resetTeacherDashboardStateAfterLogout();
  resetAttendanceStateAfterLogout();
  resetBulkScoreEntrySessionStateAfterLogout();
  resetOverviewSessionStateAfterLogout();
  resetAdminDashboardStateAfterLogout();
}

async function handleLogout(options) {
  await markActivitySessionInactive();
  try {
    const signOutOptions = { scope: options && options.scope ? options.scope : "local" };
    const result = await db.auth.signOut(signOutOptions);
    if (result && result.error) throw result.error;
  } catch (error) {
    console.error("登出錯誤", error);
    if (!(options && options.preserveActivityOnFailure)) {
      // 一般手動登出失敗時保留原 Session；逾時登出則絕不重設活動時間。
      registerUserActivity();
      lastActivityWriteAt = Date.now();
      recordCurrentSessionActivity(true);
      idleLogoutTriggered = false;
      showMessage("登出失敗：" + (error && error.message ? error.message : String(error)) + "，請確認網路連線後再試一次。", "error");
    }
    return false;
  }

  await stopActivityTracking(true);
  resetSessionStateAfterLogout();
  loginPage();
  return true;
}

async function signOutAfterProfileAccessFailure(message) {
  try {
    const result = await db.auth.signOut({ scope: "local" });
    if (result && result.error) throw result.error;
  } catch (error) {
    // 無法確認登出時，不切換成已登出畫面，避免 Session 與畫面狀態不一致。
    showMessage("安全登出失敗：" + (error && error.message ? error.message : String(error)) + "，請確認網路連線後重新整理。", "error");
    return false;
  }

  loginPage();
  showMessage(message, "error");
  return true;
}

async function loadCurrentProfile() {
  const sessionGeneration = appSessionGeneration;
  const profileUserId = currentUser && currentUser.id;
  if (!currentUser) {
    loginPage();
    return;
  }

  let result;
  try {
    result = await db
      .from("profiles")
      .select("role")
      .eq("id", profileUserId)
      .maybeSingle();
  } catch (error) {
    // 網路中斷或查詢 Promise rejected 時，顯示可理解的錯誤，不留下未處理例外。
    if (
      sessionGeneration !== appSessionGeneration ||
      !currentUser ||
      String(currentUser.id) !== String(profileUserId)
    ) return;
    if (pendingLoginEventUserId === String(profileUserId)) pendingLoginEventUserId = "";
    showMessage("讀取使用者資料失敗：" + (error && error.message ? error.message : String(error)), "error");
    return;
  }

  // 若查詢期間已登出或換帳號，不採用舊使用者的 profile 結果。
  if (
    sessionGeneration !== appSessionGeneration ||
    !currentUser ||
    String(currentUser.id) !== String(profileUserId)
  ) return;

  if (result.error) {
    if (pendingLoginEventUserId === String(profileUserId)) pendingLoginEventUserId = "";
    showMessage("讀取使用者資料失敗：" + result.error.message, "error");
    return;
  }

  if (!result.data) {
    if (pendingLoginEventUserId === String(profileUserId)) pendingLoginEventUserId = "";
    await signOutAfterProfileAccessFailure("找不到使用者資料，請聯絡管理員。");
    return;
  }

  currentProfile = result.data;


  if (["teacher", "parent"].includes(currentProfile.role) && currentUser.app_metadata && currentUser.app_metadata.must_change_password === true) {
    const trackingReady = await startActivityTracking();
    if (
      sessionGeneration !== appSessionGeneration ||
      !currentUser ||
      String(currentUser.id) !== String(profileUserId)
    ) return;
    if (!trackingReady) {
      // 缺少可信的本機登入時間時，startActivityTracking 已自行執行逾時登出／重試流程。
      if (!currentUser || idleLogoutPending) return;
      await signOutAfterProfileAccessFailure("無法確認登入活動紀錄，為保障帳號安全，系統已停止進入。請確認網路後重新登入。");
      return;
    }
    renderFirstLoginPasswordChange();
    return;
  }

  if (!["admin", "parent", "teacher"].includes(currentProfile.role)) {
    if (pendingLoginEventUserId === String(profileUserId)) pendingLoginEventUserId = "";
    await signOutAfterProfileAccessFailure("此帳號沒有系統使用權限。");
    return;
  }

  // 進入任何角色的受保護頁面前，先確認資料庫已建立此 Session 的活動紀錄。
  const trackingReady = await startActivityTracking();
    if (
      sessionGeneration !== appSessionGeneration ||
      !currentUser ||
      String(currentUser.id) !== String(profileUserId)
    ) return;
  if (!trackingReady) {
    if (pendingLoginEventUserId === String(profileUserId)) pendingLoginEventUserId = "";
    // 缺少可信的本機登入時間時，保留逾時登出模組的鎖頁與重試機制。
    if (!currentUser || idleLogoutPending) return;
    await signOutAfterProfileAccessFailure("無法確認登入活動紀錄，為保障帳號安全，系統已停止進入。請確認網路後重新登入。");
    return;
  }

  // 只有本次明確帳密登入的使用者會新增事件；既有 Session 初始化與 Ctrl+F5 不寫入。
  if (pendingLoginEventUserId === String(profileUserId)) {
    pendingLoginEventUserId = "";
    await recordSuccessfulLogin(profileUserId);
    if (
      sessionGeneration !== appSessionGeneration ||
      !currentUser ||
      String(currentUser.id) !== String(profileUserId)
    ) return;
  }
  await renderDashboard();
}

async function recordSuccessfulLogin(userId) {
  if (!userId) return;
  try {
    const result = await db.from("login_events").insert({ user_id: userId });
    if (result.error) {
      console.warn("登入紀錄寫入失敗", result.error);
    }
  } catch (error) {
    console.warn("登入紀錄寫入失敗", error);
  }
}

// ==================================================
// 首次登入與密碼設定
// ==================================================

function renderFirstLoginPasswordChange() {
  const isParent = currentProfile && currentProfile.role === "parent";
  const sectionTitle = isParent ? "家長查詢專區" : "教師專區 僅供查詢";
  const accessDescription = isParent ? "進入家長成績與出缺席查詢前，請先完成密碼設定。" : "完成修改前，無法進入教師成績查詢。";
  appRoot.innerHTML =
    "<div class='topbar'><div><h1>小象文教機構｜" + sectionTitle + "</h1><small>首次登入安全設定</small></div>" +
      "<button class='tab-btn logout-action' id='teacherFirstLoginLogout'>登出</button></div>" +
    "<main class='dashboard' style='max-width:560px'>" +
      "<div class='panel'>" +
        "<h2>首次登入請更改密碼</h2>" +
        "<p class='muted admin-feature-note'>" + (isParent ? "目前使用的是初始密碼 123456。" : "目前使用的是系統產生的一次性臨時密碼。") + "為保障帳號安全，請先設定至少 8 個字元的新密碼；" + accessDescription + "</p>" +
        "<form id='teacherFirstLoginPasswordForm'>" +
          "<div class='field'><label for='teacherFirstNewPassword'>新密碼（至少 8 個字元）</label><input id='teacherFirstNewPassword' type='password' autocomplete='new-password' minlength='8' required></div>" +
          "<div class='field'><label for='teacherFirstConfirmPassword'>再次輸入新密碼</label><input id='teacherFirstConfirmPassword' type='password' autocomplete='new-password' minlength='8' required></div>" +
          "<button class='btn btn-success' id='teacherFirstPasswordSubmit' type='submit'>確認修改密碼</button>" +
        "</form>" +
      "</div>" +
    "</main><div class='footer'>© 小象文教機構</div>";

  bindAccountActionButtons(appRoot, { logoutSelector: "#teacherFirstLoginLogout" });
  $("teacherFirstLoginPasswordForm").addEventListener("submit", saveTeacherFirstLoginPassword);
}

async function saveTeacherFirstLoginPassword(event) {
  event.preventDefault();
  const password = $("teacherFirstNewPassword").value;
  const confirmation = $("teacherFirstConfirmPassword").value;
  const button = $("teacherFirstPasswordSubmit");

  if (password.length < 8) {
    alert("新密碼至少需要 8 個字元。");
    return;
  }
  if (password !== confirmation) {
    alert("兩次輸入的密碼不一致，請重新輸入。");
    return;
  }

  button.disabled = true;
  button.textContent = "儲存中……";
  try {
    const update = await db.auth.updateUser({ password: password });
    if (update.error) throw update.error;

    const completed = await db.functions.invoke("admin-manage-teacher-account", {
      body: { action: "complete_password_change", password: password }
    });
    if (completed.error) {
      throw new Error(completed.data && completed.data.error ? completed.data.error : completed.error.message);
    }
    if (!completed.data || !completed.data.success) {
      throw new Error(completed.data && completed.data.error ? completed.data.error : "無法完成首次登入安全設定。");
    }

    const refreshed = await db.auth.getUser();
    if (refreshed.error) throw refreshed.error;
    currentUser = refreshed.data.user;
    await loadCurrentProfile();
  } catch (error) {
    alert("修改密碼失敗：" + error.message + "。請確認密碼符合 Supabase 專案的密碼規則。");
    button.disabled = false;
    button.textContent = "確認修改密碼";
  }
}




async function changeOwnPassword() {
  const newPassword = prompt(
    "請輸入新的登入密碼（至少 8 個字元）："
  );

  if (newPassword === null) return;

  if (newPassword.length < 8) {
    showMessage("新密碼至少需要 8 個字元。", "error");
    return;
  }

  const confirmPassword = prompt(
    "請再次輸入新的登入密碼："
  );

  if (confirmPassword === null) return;

  if (newPassword !== confirmPassword) {
    showMessage("兩次輸入的密碼不一致，請重新操作。", "error");
    return;
  }

  try {
    const result = await db.auth.updateUser({
      password: newPassword
    });

    if (result.error) throw result.error;

    showMessage("登入密碼已成功修改。", "success");

  } catch (error) {
    showMessage("修改密碼失敗：" + error.message, "error");
  }
}

// ==================================================
// 系統啟動與登入狀態監聽
// ==================================================

async function initializeApp() {
  loginPage();

  // 先啟動登出監聽，再讀取既有 Session，避免初始化載入期間漏接 SIGNED_OUT。
  db.auth.onAuthStateChange(function (event, session) {
    if (event === "SIGNED_OUT") {
      stopActivityTracking(true);
      resetSessionStateAfterLogout();
      if ($("appRoot")) loginPage();
    }
  });

  try {
    const result = await db.auth.getSession();

    if (result.error) throw result.error;

    const session = result.data.session;

    if (session && session.user) {
      currentUser = session.user;
      setActivitySession(session);
      await loadCurrentProfile();
    }

  } catch (error) {
    console.error("系統初始化失敗：", error);
    showMessage("系統初始化失敗：" + error.message, "error");
  }
}


// 管理者、教師與家長頁共用帳號操作事件綁定；頁面只提供各自的容器與選擇器。
function bindAccountActionButtons(root, selectors) {
  const container = root || document;
  const options = selectors || {};

  if (options.passwordSelector) {
    container.querySelectorAll(options.passwordSelector).forEach(function (button) {
      button.addEventListener("click", changeOwnPassword);
    });
  }

  if (options.logoutSelector) {
    container.querySelectorAll(options.logoutSelector).forEach(function (button) {
      button.addEventListener("click", handleLogout);
    });
  }
}
