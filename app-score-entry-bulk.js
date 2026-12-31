// ==================================================
// 小象成績管理系統｜週成績批次登錄模組
// 負責批次名冊、草稿、既有成績查詢與修改、批次儲存及其事件。
// 對外僅提供 initializeWeeklyScoreEntryPanels() 與 resetBulkScoreEntrySessionStateAfterLogout()。
// 依賴 app.js 的共用資料快取、app-utils.js 工具，以及 app-score-entry.js 建立的頁面 DOM 契約。
// ==================================================

const BULK_SCORE_DRAFT_KEY = "xiaoxiang_bulk_score_entry_draft_v1";

let scoreEntryStudentsByClassSubject = new Map();
let bulkEntryExistingScoresByStudent = new Map();
let bulkEntryScoreContextKey = "";

// 排序比較器於模組載入時建立，避免每次名冊排序都重複建立語系比較器。
const weeklyScoreEntryCodeCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base"
});
const weeklyScoreEntryNameCollator = new Intl.Collator("zh-Hant");

function rebuildScoreEntryStudentsByClassSubject() {
  scoreEntryStudentsByClassSubject = new Map();
  const activeSubjectStudentIds = new Set();
  studentSubjectsCache.forEach(function (item) {
    if (item.is_active === true) {
      activeSubjectStudentIds.add(JSON.stringify([String(item.student_id), item.subject]));
    }
  });
  studentsCache.forEach(function (student) {
    if (student.is_active === false) return;
    SUBJECTS.forEach(function (subject) {
      if (!activeSubjectStudentIds.has(JSON.stringify([String(student.id), subject]))) return;
      const key = JSON.stringify([student.class_name, subject]);
      if (!scoreEntryStudentsByClassSubject.has(key)) scoreEntryStudentsByClassSubject.set(key, []);
      scoreEntryStudentsByClassSubject.get(key).push(student);
    });
  });
}

// 新增範圍只影響補登名單；變更考試、班級或科目才需要重繪既有成績。
function getWeeklyScoreEntryRefreshTargets(controlId) {
  if (controlId === "scoreScope") return ["bulk"];
  if (["scoreExam", "scoreClass", "scoreSubject"].includes(controlId)) return ["existing", "bulk"];
  return [];
}

// 對外初始化入口：批次模組自行管理篩選、既有成績及批次名冊的事件與渲染。

let weeklyScoreEntryStatusRequestId = 0;
let weeklyScoreEntryScopesRequestId = 0;
let weeklyScoreScopeEditOriginal = "";

function getActiveWeeklyScoreScope() {
  const savedSelect = $("savedWeeklyScoreScope");
  const savedScope = savedSelect ? String(savedSelect.value || "").trim() : "";
  return savedScope || ($("scoreScope") ? String($("scoreScope").value || "").trim() : "");
}

function getWeeklyScoreEntryCondition() {
  return {
    exam_id: $("scoreExam") ? $("scoreExam").value : "",
    class_name: $("scoreClass") ? $("scoreClass").value : "",
    subject: $("scoreSubject") ? $("scoreSubject").value : "",
    scope: getActiveWeeklyScoreScope()
  };
}

// 共用每週成績完成判斷，確保自動同步與手動完成使用相同規則。
function getWeeklyScoreEntryCompletionState(students, scores, condition) {
  const byStudent = new Map((scores || []).map(item => [String(item.student_id), item]));
  const grade3 = isGrade3Class(condition.class_name);
  const grade3Math = isGrade3Math(condition.class_name, condition.subject);
  const missing = (students || []).filter(student => {
    const item = byStudent.get(String(student.id));
    if (!item) return true;
    if (item.grade_level === "請假") return false;
    if (grade3Math) return item.score == null;
    if (grade3) return item.correct_count == null;
    return item.score == null;
  });
  return { byStudent, missing };
}

async function reconcileWeeklyScoreEntryStatus(entry, condition, sessionUserId) {
  const sessionGeneration = appSessionGeneration;
  if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;
  if (!entry || !entry.id) return entry;
  const students = getSortedWeeklyScoreEntryStudents(
    scoreEntryStudentsByClassSubject.get(JSON.stringify([condition.class_name, condition.subject])) || []
  );
  if (!students.length) return entry;

  const scoreResult = await db.from("scores")
    .select("student_id,score,correct_count,grade_level")
    .eq("exam_id", condition.exam_id)
    .eq("subject", condition.subject)
    .eq("scope", condition.scope);
  if (scoreResult.error) throw scoreResult.error;
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;

  const completionState = getWeeklyScoreEntryCompletionState(students, scoreResult.data, condition);
  const missing = completionState.missing;
  const hasAnyScores = students.some(student => completionState.byStudent.has(String(student.id)));
  const nextStatus = !hasAnyScores ? "draft" : missing.length === 0 ? "completed" : "in_progress";
  if (entry.status === nextStatus) return entry;
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;

  const update = await db.from("weekly_score_entries").update({
    status: nextStatus,
    updated_by: sessionUserId,
    updated_at: new Date().toISOString()
  }).eq("id", entry.id).select("id,status").single();
  if (update.error) throw update.error;
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return entry;
  return update.data;
}

function getWeeklyScoreEntryStatusLabel(status) {
  return status === "completed" ? "已完成" :
    status === "in_progress" ? "登錄中" :
    status === "draft" ? "已預先登錄考試範圍／待輸入成績" : "尚未預先登錄";
}

async function loadWeeklyScoreEntryScopes() {
  const select = $("savedWeeklyScoreScope");
  if (!select) return;
  const condition = getWeeklyScoreEntryCondition();
  const requestId = ++weeklyScoreEntryScopesRequestId;
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  if (!condition.exam_id || !condition.class_name || !condition.subject) {
    select.innerHTML = "<option value=''>請先選擇考試週期、班級及科目</option>";
    select.disabled = true;
    return;
  }
  select.innerHTML = "<option value=''>正在載入已儲存範圍…</option>";
  select.disabled = true;
  try {
    const result = await db.from("weekly_score_entries")
      .select("scope")
      .eq("exam_id", condition.exam_id)
      .eq("class_name", condition.class_name)
      .eq("subject", condition.subject)
      .order("scope", { ascending: true });
    if (requestId !== weeklyScoreEntryScopesRequestId || !select.isConnected) return;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (result.error) throw result.error;
    const scopes = Array.from(new Set((result.data || [])
      .map(item => String(item.scope || "").trim())
      .filter(Boolean)));
    select.innerHTML = "<option value=''>" +
      (scopes.length ? "選擇已儲存的考試範圍（" + scopes.length + "）" : "此組合尚無已儲存的考試範圍") +
      "</option>" + scopes.map(scope =>
        "<option value='" + escapeHtml(scope) + "'>" + escapeHtml(scope) + "</option>"
      ).join("");
    select.disabled = scopes.length === 0;
    const editButton = $("editWeeklyScoreScopeButton");
    const deleteButton = $("deleteWeeklyScoreScopeButton");
    if (editButton) editButton.disabled = !select.value;
    if (deleteButton) deleteButton.disabled = !select.value;
  } catch (error) {
    if (requestId !== weeklyScoreEntryScopesRequestId || !select.isConnected ||
        !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    select.innerHTML = "<option value=''>已儲存範圍讀取失敗</option>";
    select.disabled = true;
    const message = $("bulkScoreEntryMessage");
    if (message) {
      message.textContent = "已儲存考試範圍讀取失敗：" + error.message;
      message.className = "system-message error";
      message.style.display = "block";
    }
  }
}

async function loadWeeklyScoreEntryStatus() {
  const condition = getWeeklyScoreEntryCondition();
  const target = $("weeklyScoreEntryStatus");
  if (!target) return;
  // 每次呼叫都先遞增請求序號；條件變空時也必須使前一個範圍的請求失效。
  const requestId = ++weeklyScoreEntryStatusRequestId;
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  if (!condition.exam_id || !condition.class_name || !condition.subject || !condition.scope) {
    target.dataset.entryId = "";
    target.dataset.entryStatus = "";
    target.textContent = "請先選擇考試週期、班級、科目及考試範圍。";
    return;
  }
  try {
    const result = await db.from("weekly_score_entries")
      .select("id,status")
      .match(condition)
      .maybeSingle();
    if (requestId !== weeklyScoreEntryStatusRequestId || !target.isConnected ||
        !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (result.error) throw result.error;
    let entry = result.data;
    if (entry) {
      entry = await reconcileWeeklyScoreEntryStatus(entry, condition, sessionUserId);
      if (requestId !== weeklyScoreEntryStatusRequestId || !target.isConnected ||
          !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    }
    target.dataset.entryId = entry ? entry.id : "";
    target.dataset.entryStatus = entry ? entry.status : "";
    target.textContent = getWeeklyScoreEntryStatusLabel(entry && entry.status);
  } catch (error) {
    if (requestId !== weeklyScoreEntryStatusRequestId || !target.isConnected ||
        !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    target.dataset.entryId = "";
    target.dataset.entryStatus = "";
    target.textContent = "登錄狀態讀取失敗：" + error.message;
  }
}


async function setWeeklyScoreEntryStatus(status) {
  const condition = getWeeklyScoreEntryCondition();
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId || !condition.exam_id || !condition.class_name || !condition.subject || !condition.scope) return;
  const existing = await db.from("weekly_score_entries").select("id")
    .match(condition).maybeSingle();
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  if (existing.error) throw existing.error;
  const payload = {
    ...condition, status, updated_by: sessionUserId, updated_at: new Date().toISOString()
  };
  const result = existing.data
    ? await db.from("weekly_score_entries").update(payload).eq("id", existing.data.id).select("id,status").single()
    : await db.from("weekly_score_entries").insert({
        ...payload, created_by: sessionUserId
      }).select("id,status").single();
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  if (result.error) throw result.error;
  const reconciled = await reconcileWeeklyScoreEntryStatus(result.data, condition, sessionUserId);
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  const target = $("weeklyScoreEntryStatus");
  if (target && isCurrentAppSession(sessionGeneration, sessionUserId)) {
    target.dataset.entryId = reconciled.id;
    target.dataset.entryStatus = reconciled.status;
    target.textContent = getWeeklyScoreEntryStatusLabel(reconciled.status);
  }
  return reconciled;
}

function setWeeklyScoreScopeEditMode(enabled) {
  const select = $("savedWeeklyScoreScope");
  const input = $("scoreScope");
  const editButton = $("editWeeklyScoreScopeButton");
  const deleteButton = $("deleteWeeklyScoreScopeButton");
  const saveButton = $("saveWeeklyScoreScopeEditButton");
  const cancelButton = $("cancelWeeklyScoreScopeEditButton");
  const presetButton = $("saveWeeklyScoreEntryButton");
  if (select) select.disabled = enabled || select.options.length <= 1;
  if (input) input.placeholder = enabled ? "請修正考試範圍" : "例如：第 1～2 課、XX(補考)";
  if (editButton) editButton.hidden = enabled;
  if (deleteButton) deleteButton.hidden = enabled;
  if (saveButton) saveButton.hidden = !enabled;
  if (cancelButton) cancelButton.hidden = !enabled;
  if (presetButton) presetButton.disabled = enabled;
}

function beginWeeklyScoreScopeEdit() {
  const select = $("savedWeeklyScoreScope");
  const input = $("scoreScope");
  if (!select || !select.value || !input) return;
  weeklyScoreScopeEditOriginal = select.value;
  select.value = "";
  input.value = weeklyScoreScopeEditOriginal;
  setWeeklyScoreScopeEditMode(true);
  input.focus();
  input.select();
}

function cancelWeeklyScoreScopeEdit() {
  const select = $("savedWeeklyScoreScope");
  const input = $("scoreScope");
  const original = weeklyScoreScopeEditOriginal;
  weeklyScoreScopeEditOriginal = "";
  if (input) input.value = "";
  setWeeklyScoreScopeEditMode(false);
  if (select && original) {
    select.value = original;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

async function saveWeeklyScoreScopeEdit() {
  const button = $("saveWeeklyScoreScopeEditButton");
  const message = $("bulkScoreEntryMessage");
  const nextScope = $("scoreScope") ? $("scoreScope").value.trim() : "";
  const condition = getWeeklyScoreEntryCondition();
  if (!weeklyScoreScopeEditOriginal || !condition.exam_id || !condition.class_name ||
      !condition.subject || !nextScope) {
    message.textContent = "請輸入正確的考試範圍。";
    message.className = "system-message error";
    message.style.display = "block";
    return;
  }
  if (nextScope === weeklyScoreScopeEditOriginal) {
    cancelWeeklyScoreScopeEdit();
    return;
  }
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  const restoreButtonState = beginButtonLoadingState(button, "儲存中…", "儲存修改");
  try {
    const result = await db.rpc("rename_weekly_score_entry_scope", {
      p_exam_id: condition.exam_id,
      p_class_name: condition.class_name,
      p_subject: condition.subject,
      p_old_scope: weeklyScoreScopeEditOriginal,
      p_new_scope: nextScope
    });
    if (result.error) throw result.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const classStudentIds = new Set(
      studentsCache.filter(student => student.class_name === condition.class_name)
        .map(student => String(student.id))
    );
    scoresCache.forEach(function (score) {
      if (String(score.exam_id) === String(condition.exam_id) &&
          score.subject === condition.subject &&
          String(score.scope || "").trim() === weeklyScoreScopeEditOriginal &&
          classStudentIds.has(String(score.student_id))) {
        score.scope = nextScope;
      }
    });
    rebuildScoresByIdCache();
    weeklyScoreScopeEditOriginal = "";
    $("scoreScope").value = "";
    setWeeklyScoreScopeEditMode(false);
    await loadWeeklyScoreEntryScopes();
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const select = $("savedWeeklyScoreScope");
    if (select) {
      select.value = nextScope;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    renderExistingWeeklyScores();
    renderBulkScoreEntryRows();
    message.textContent = "考試範圍已修改；原有成績已同步更新。";
    message.className = "system-message success";
    message.style.display = "block";
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    message.textContent = "修改考試範圍失敗：" + error.message;
    message.className = "system-message error";
    message.style.display = "block";
  } finally {
    restoreButtonState();
  }
}

async function deleteWeeklyScoreScope() {
  const select = $("savedWeeklyScoreScope");
  const message = $("bulkScoreEntryMessage");
  const scope = select ? select.value : "";
  const condition = getWeeklyScoreEntryCondition();
  if (!scope || !condition.exam_id || !condition.class_name || !condition.subject) return;
  if (!confirm("確定移除考試範圍「" + scope + "」？\\n\\n只有尚未登錄任何學生成績的範圍可以移除；既有成績不會被刪除。")) return;
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  const button = $("deleteWeeklyScoreScopeButton");
  const restoreButtonState = beginButtonLoadingState(button, button ? button.textContent : "", "移除考試範圍");
  try {
    const result = await db.rpc("delete_weekly_score_entry_scope", {
      p_exam_id: condition.exam_id,
      p_class_name: condition.class_name,
      p_subject: condition.subject,
      p_scope: scope
    });
    if (result.error) throw result.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    select.value = "";
    await loadWeeklyScoreEntryScopes();
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    $("scoreScope").value = "";
    await loadWeeklyScoreEntryStatus();
    renderBulkScoreEntryRows();
    message.textContent = "錯誤的預先儲存範圍已移除；沒有刪除任何學生成績。";
    message.className = "system-message success";
    message.style.display = "block";
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    message.textContent = "無法移除考試範圍：" + error.message;
    message.className = "system-message error";
    message.style.display = "block";
  } finally {
    restoreButtonState();
  }
}

async function saveWeeklyScoreEntryScope() {
  const button = $("saveWeeklyScoreEntryButton");
  const message = $("bulkScoreEntryMessage");
  if (!button || button.disabled) return;
  const condition = getWeeklyScoreEntryCondition();
  if (!condition.exam_id || !condition.class_name || !condition.subject || !condition.scope) {
    message.textContent = "請先完整選擇考試週期、班級、科目並填寫考試範圍。";
    message.className = "system-message error"; message.style.display = "block"; return;
  }
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  const restoreButtonState = beginButtonLoadingState(button, "儲存中…", "預先儲存考試範圍");
  try {
    const existing = await db.from("weekly_score_entries").select("status")
      .match(condition).maybeSingle();
    if (existing.error) throw existing.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const result = await db.from("weekly_score_entries").upsert({
      ...condition,
      status: existing.data ? existing.data.status : "draft",
      created_by: sessionUserId,
      updated_by: sessionUserId,
      updated_at: new Date().toISOString()
    }, { onConflict: "exam_id,class_name,subject,scope" })
      .select("id,status").single();
    if (result.error) throw result.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    await loadWeeklyScoreEntryScopes();
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const savedScopeSelect = $("savedWeeklyScoreScope");
    if (savedScopeSelect) savedScopeSelect.value = condition.scope;
    const target = $("weeklyScoreEntryStatus");
    if (target) {
      target.dataset.entryId = result.data.id;
      target.dataset.entryStatus = result.data.status;
      target.textContent = getWeeklyScoreEntryStatusLabel(result.data.status);
    }
    message.textContent = "考試範圍已預先儲存；目前尚未建立任何學生分數。";
    message.className = "system-message success"; message.style.display = "block";
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    message.textContent = "預先儲存考試範圍失敗：" + error.message;
    message.className = "system-message error"; message.style.display = "block";
  } finally {
    if (isCurrentAppSession(sessionGeneration, sessionUserId)) restoreButtonState();
  }
}

function clearCompletedWeeklyScoreEntryDraft(condition) {
  // 完成後只移除本次考試／班級／科目／範圍的本機草稿，不影響其他範圍。
  if (bulkScoreDraftSaveTimer) {
    clearTimeout(bulkScoreDraftSaveTimer);
    bulkScoreDraftSaveTimer = null;
  }
  try {
    const raw = localStorage.getItem(BULK_SCORE_DRAFT_KEY);
    if (!raw) return;
    const draft = JSON.parse(raw);
    const saved = draft && draft.condition;
    const matches = saved &&
      String(saved.examId || "") === String(condition.exam_id || "") &&
      String(saved.className || "") === String(condition.class_name || "") &&
      String(saved.subject || "") === String(condition.subject || "") &&
      String(saved.scope || "") === String(condition.scope || "");
    if (matches) localStorage.removeItem(BULK_SCORE_DRAFT_KEY);
  } catch (error) {}
}

function resetWeeklyScoreEntryScopeInputsAfterCompletion(condition) {
  clearCompletedWeeklyScoreEntryDraft(condition);
  const savedScopeSelect = $("savedWeeklyScoreScope");
  if (savedScopeSelect) savedScopeSelect.value = "";
  const newScopeInput = $("scoreScope");
  if (newScopeInput) newScopeInput.value = "";

  // 清空目前範圍後重繪批次區，已儲存的範圍選項仍保留在下拉選單中。
  bulkEntryRenderedCondition = getBulkScoreCondition();
  renderBulkScoreEntryRows();
  const target = $("weeklyScoreEntryStatus");
  if (target && target.dataset.entryStatus === "completed") {
    target.textContent = "已完成（可選擇下一個考試範圍）";
  }
}

async function completeWeeklyScoreEntry() {
  const button = $("completeWeeklyScoreEntryButton");
  const message = $("bulkScoreEntryMessage");
  if (!button || button.disabled) return;
  const condition = getWeeklyScoreEntryCondition();
  if (!condition.exam_id || !condition.class_name || !condition.subject || !condition.scope) {
    message.textContent = "請先選擇考試週期、班級、科目及考試範圍。";
    message.className = "system-message error"; message.style.display = "block"; return;
  }
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  const restoreButtonState = beginButtonLoadingState(button, "確認中…", "完成登錄");
  try {
    const entryResult = await db.from("weekly_score_entries").select("id,status")
      .match(condition).maybeSingle();
    if (entryResult.error) throw entryResult.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (!entryResult.data) throw new Error("請先按「預先儲存考試範圍」。");
    const students = getSortedWeeklyScoreEntryStudents(
      scoreEntryStudentsByClassSubject.get(JSON.stringify([condition.class_name, condition.subject])) || []
    );
    if (!students.length) throw new Error("此班沒有設定修讀該科目的在學學生。");
    const scoreResult = await db.from("scores")
      .select("student_id,score,correct_count,grade_level")
      .eq("exam_id", condition.exam_id)
      .eq("subject", condition.subject)
      .eq("scope", condition.scope);
    if (scoreResult.error) throw scoreResult.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const completionState = getWeeklyScoreEntryCompletionState(students, scoreResult.data, condition);
    const missing = completionState.missing;
    if (missing.length) {
      const names = missing.slice(0, 8).map(student => student.full_name);
      const suffix = missing.length > names.length ? "等" + missing.length + "位" : "";
      throw new Error("尚有 " + missing.length + " 位學生未完成成績或請假登記：" + names.join("、") + suffix);
    }
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const update = await db.from("weekly_score_entries").update({
      status: "completed", updated_by: sessionUserId, updated_at: new Date().toISOString()
    }).eq("id", entryResult.data.id).select("id,status").single();
    if (update.error) throw update.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    const target = $("weeklyScoreEntryStatus");
    if (target) {
      target.dataset.entryId = update.data.id;
      target.dataset.entryStatus = update.data.status;
      target.textContent = getWeeklyScoreEntryStatusLabel(update.data.status);
    }
    resetWeeklyScoreEntryScopeInputsAfterCompletion(condition);
    message.textContent = "本班「" + condition.subject + "」考試範圍已完成登錄，已清空目前範圍；可接著選擇下一個範圍。";
    message.className = "system-message success"; message.style.display = "block";
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    message.textContent = "尚未完成登錄：" + error.message;
    message.className = "system-message error"; message.style.display = "block";
  } finally {
    if (isCurrentAppSession(sessionGeneration, sessionUserId)) restoreButtonState();
  }
}

function initializeWeeklyScoreEntryPanels() {
  rebuildScoreEntryStudentsByClassSubject();
  ["scoreExam", "scoreClass", "scoreSubject", "scoreScope"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      const targets = getWeeklyScoreEntryRefreshTargets(id);
      if (targets.includes("existing")) renderExistingWeeklyScores();
      if (targets.includes("bulk")) renderBulkScoreEntryRows();
      if (id !== "scoreScope") loadWeeklyScoreEntryScopes();
    });
  });
  $("editWeeklyScoreScopeButton").addEventListener("click", beginWeeklyScoreScopeEdit);
  $("deleteWeeklyScoreScopeButton").addEventListener("click", deleteWeeklyScoreScope);
  $("saveWeeklyScoreScopeEditButton").addEventListener("click", saveWeeklyScoreScopeEdit);
  $("cancelWeeklyScoreScopeEditButton").addEventListener("click", cancelWeeklyScoreScopeEdit);
  $("savedWeeklyScoreScope").addEventListener("change", function () {
    const editButton = $("editWeeklyScoreScopeButton");
    const deleteButton = $("deleteWeeklyScoreScopeButton");
    if (editButton) editButton.disabled = !this.value;
    if (deleteButton) deleteButton.disabled = !this.value;
    if (!this.value) return;
    // 已儲存範圍由下拉選單獨立提供；清空手動新增欄位，避免兩種來源混在一起。
    $("scoreScope").value = "";
    $("scoreScope").dispatchEvent(new Event("change", { bubbles: true }));
  });
  $("scoreScope").addEventListener("input", function () {
    // 開始輸入新範圍時，取消已儲存範圍，讓新輸入成為目前登錄範圍。
    const savedSelect = $("savedWeeklyScoreScope");
    if (this.value.trim() && savedSelect && savedSelect.value) savedSelect.value = "";
  });
  $("saveBulkScoresButton").addEventListener("click", saveBulkScores);
  $("saveWeeklyScoreEntryButton").addEventListener("click", saveWeeklyScoreEntryScope);
  $("completeWeeklyScoreEntryButton").addEventListener("click", completeWeeklyScoreEntry);
  ["scoreExam", "scoreClass", "scoreSubject", "scoreScope"].forEach(function (id) {
    $(id).addEventListener("change", loadWeeklyScoreEntryStatus);
  });
  loadWeeklyScoreEntryStatus();
  loadWeeklyScoreEntryScopes();
  $("existingWeeklyScoresContent").addEventListener("click", async function (event) {
    const button = event.target.closest("[data-save-existing-score]");
    if (button) await saveExistingWeeklyScore(button.closest("tr[data-existing-score-id]"));
  });
  $("bulkScoreEntryContent").addEventListener("keydown", function (event) {
    const field = event.target.closest("[data-bulk-score], [data-bulk-grade], [data-bulk-status]");
    if (!field || event.key !== "Enter") return;
    event.preventDefault();
    const row = field.closest("tr[data-bulk-student]");
    const rows = Array.from($("bulkScoreEntryContent").querySelectorAll("tr[data-bulk-student]"));
    const currentIndex = rows.indexOf(row);
    const nextRow = rows[currentIndex + (event.shiftKey ? -1 : 1)];
    if (!nextRow) return;
    const selector = ["[data-bulk-score]", "[data-bulk-grade]", "[data-bulk-status]"].find(item => field.matches(item));
    const nextField = selector ? nextRow.querySelector(selector) : null;
    if (nextField && !nextField.disabled) {
      nextField.focus();
      if (nextField.tagName === "INPUT") nextField.select();
    }
  });
  renderExistingWeeklyScores();
  renderBulkScoreEntryRows();
}

function getBulkScoreCondition() {
  return {
    examId: $("scoreExam") ? $("scoreExam").value : "",
    className: $("scoreClass") ? $("scoreClass").value : "",
    subject: $("scoreSubject") ? $("scoreSubject").value : "",
    scope: getActiveWeeklyScoreScope()
  };
}

function readBulkScoreDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(BULK_SCORE_DRAFT_KEY) || "null");
    const condition = getBulkScoreCondition();
    if (!draft || !draft.condition || !draft.rows) return {};
    return Object.keys(condition).every(key => String(draft.condition[key] || "") === String(condition[key] || ""))
      ? draft.rows : {};
  } catch (error) { return {}; }
}

let bulkScoreDraftSaveTimer = null;
let bulkEntryRenderedCondition = null;

function persistBulkScoreDraftSnapshot(root, condition) {
  if (!root || !condition || !condition.examId || !condition.className || !condition.subject || !condition.scope) return;
  const rows = {};
  root.querySelectorAll("tr[data-bulk-student]").forEach(function (row) {
    const input = row.querySelector("[data-bulk-score]");
    const grade = row.querySelector("[data-bulk-grade]");
    const status = row.querySelector("[data-bulk-status]");
    rows[row.dataset.bulkStudent] = {
      score: input ? input.value : "",
      grade: grade ? grade.value : "",
      status: status ? status.value : "normal"
    };
  });
  try {
    localStorage.setItem(BULK_SCORE_DRAFT_KEY, JSON.stringify({
      condition: condition, rows: rows, savedAt: new Date().toISOString()
    }));
  } catch (error) {}
}

// 篩選條件即將重繪前，先以舊畫面的條件保存尚未到期的輸入草稿。
function flushBulkScoreDraftSaveBeforeRender() {
  if (!bulkScoreDraftSaveTimer) return;
  clearTimeout(bulkScoreDraftSaveTimer);
  bulkScoreDraftSaveTimer = null;
  persistBulkScoreDraftSnapshot($("bulkScoreEntryContent"), bulkEntryRenderedCondition);
}

function saveBulkScoreDraft(immediate) {
  if (bulkScoreDraftSaveTimer) {
    clearTimeout(bulkScoreDraftSaveTimer);
    bulkScoreDraftSaveTimer = null;
  }
  const persist = function () {
    bulkScoreDraftSaveTimer = null;
    persistBulkScoreDraftSnapshot($("bulkScoreEntryContent"), bulkEntryRenderedCondition || getBulkScoreCondition());
  };
  if (immediate === true) {
    persist();
  } else {
    // 輸入時先合併短時間內的連續事件，避免每打一個字就掃描整張表並同步寫入 localStorage。
    bulkScoreDraftSaveTimer = setTimeout(persist, 250);
  }
}

function sortWeeklyScoreEntryStudents(students) {
  return (Array.isArray(students) ? students : []).slice().sort(function (a, b) {
    const codeCompare = weeklyScoreEntryCodeCollator.compare(
      String(a.student_code || ""),
      String(b.student_code || "")
    );
    return codeCompare || weeklyScoreEntryNameCollator.compare(String(a.full_name || ""), String(b.full_name || ""));
  });
}

// 同一份班級／科目名單在範圍切換與表格重繪時重複使用排序結果。
// 名單重建會產生新陣列參照，WeakMap 因此自然失效且不額外保留舊名單。
const weeklyScoreEntrySortedStudentsCache = new WeakMap();

function getSortedWeeklyScoreEntryStudents(students) {
  if (!Array.isArray(students)) return [];
  if (weeklyScoreEntrySortedStudentsCache.has(students)) {
    return weeklyScoreEntrySortedStudentsCache.get(students);
  }
  const sorted = sortWeeklyScoreEntryStudents(students);
  weeklyScoreEntrySortedStudentsCache.set(students, sorted);
  return sorted;
}

function buildWeeklyScoreEntryExistingScoreIndex(students, examId, subject, scope, scoreIndex) {
  const result = new Map();
  (Array.isArray(students) ? students : []).forEach(function (student) {
    const score = scoreIndex.get(getScoreCompositeKey(student.id, examId, subject, scope));
    if (score) result.set(String(student.id), score);
  });
  return result;
}

// 下方新增／補登區只列出目前考試範圍尚未有成績的學生；
// 已有成績的學生統一在上方「既有成績查詢與修改」區處理。
function getWeeklyScoreEntryStudentsMissingScores(students, existingScoreByStudent) {
  return (Array.isArray(students) ? students : []).filter(function (student) {
    return !existingScoreByStudent.has(String(student.id));
  });
}

function renderBulkScoreEntryRows() {
  const root = $("bulkScoreEntryContent");
  if (!root) return;
  flushBulkScoreDraftSaveBeforeRender();
  bulkEntryRenderedCondition = getBulkScoreCondition();
  const examId = $("scoreExam").value;
  const className = $("scoreClass").value;
  const subject = $("scoreSubject").value;
  if (!examId || !className || !subject || !getActiveWeeklyScoreScope()) {
    bulkEntryExistingScoresByStudent = new Map();
    bulkEntryScoreContextKey = "";
    root.innerHTML = "<div class='empty'>請先選擇考試週期、班級、科目，並填寫考試範圍。</div>";
    return;
  }
  // 班級／科目學生名單已在頁面初始化時分組，切換條件不再重掃全部修課與學生資料。
  const students = getSortedWeeklyScoreEntryStudents(
    scoreEntryStudentsByClassSubject.get(JSON.stringify([className, subject])) || []
  );
  if (!students.length) {
    root.innerHTML = "<div class='empty'>此班目前沒有設定修讀「" + escapeHtml(subject) + "」的在學學生，請先至學生管理確認修課設定。</div>";
    return;
  }
  const grade3 = isGrade3Class(className);
  const grade3Math = isGrade3Math(className, subject);
  const gradeOptions = GRADE_OPTIONS.map(function (grade) {
    return "<option value='" + escapeHtml(grade) + "'>" + escapeHtml(grade) + "</option>";
  }).join("");
  const draftRows = readBulkScoreDraft();
  const scope = getActiveWeeklyScoreScope();
  // 直接使用 app.js 維護的學生／考試／科目／範圍複合索引，
  // 只查詢目前名冊中的學生，避免每次切換條件都掃描整份成績快取。
  const existingScoreByStudent = buildWeeklyScoreEntryExistingScoreIndex(
    students, examId, subject, scope, scoresByStudentExamSubjectScopeCache
  );
  // 將本次登錄條件的既有成績索引保留給單筆儲存共用，避免每按一次都掃描整份快取。
  bulkEntryExistingScoresByStudent = existingScoreByStudent;
  bulkEntryScoreContextKey = JSON.stringify([String(examId), subject, scope]);
  const studentsMissingScores = getWeeklyScoreEntryStudentsMissingScores(students, existingScoreByStudent);
  if (!studentsMissingScores.length) {
    root.innerHTML = "<div class='empty'>目前考試範圍的學生皆已有成績，請至上方「既有成績查詢與修改」區調整。</div>";
    return;
  }
  const rows = studentsMissingScores.map(function (student) {
    const existing = null;
    const draft = draftRows[String(student.id)] || {};
    const rawValue = Object.prototype.hasOwnProperty.call(draft, "score")
      ? draft.score
      : existing ? (grade3Math ? existing.score : grade3 ? existing.correct_count : existing.score) ?? "" : "";
    const gradeValue = Object.prototype.hasOwnProperty.call(draft, "grade")
      ? draft.grade : (grade3 ? existing && existing.grade_level || "" : "");
    const statusValue = Object.prototype.hasOwnProperty.call(draft, "status")
      ? draft.status : (existing && existing.grade_level === "請假" ? "請假" : "normal");
    let fields = "";
    if (grade3Math) {
      fields = "<td><input class='bulk-score-input' data-bulk-score type='number' min='0' max='100' step='0.1' placeholder='分數' value='" + escapeHtml(rawValue) + "'></td>" +
        "<td><select data-bulk-grade><option value=''>選擇等級</option>" + gradeOptions + "</select></td>";
    } else if (grade3) {
      fields = "<td><input class='bulk-score-input' data-bulk-score type='number' min='0' step='1' placeholder='答對題數' value='" + escapeHtml(rawValue) + "'></td>" +
        "<td><select data-bulk-grade><option value=''>選擇等級</option>" + gradeOptions + "</select></td>";
    } else {
      fields = "<td><input class='bulk-score-input' data-bulk-score type='number' min='0' max='100' step='0.1' placeholder='分數' value='" + escapeHtml(rawValue) + "'></td>" +
        "<td><select data-bulk-status><option value='normal'>正常</option><option value='缺考'>缺考</option><option value='請假'>請假</option></select></td>";
    }
    return "<tr data-bulk-student='" + escapeHtml(student.id) + "'>" +
      "<td>" + escapeHtml(student.student_code || "") + "</td>" +
      "<td>" + escapeHtml(student.full_name) + (existing ? " <span class='muted'>（已有成績）</span>" : "") + "</td>" +
      "<td><input class='bulk-scope-display' data-bulk-scope type='text' value='" + escapeHtml(scope) + "' readonly aria-label='考試範圍'></td>" +
      fields + "</tr>";
  }).join("");
  root.innerHTML = "<div class='muted admin-feature-note' style='margin-bottom:10px'>尚有 " + studentsMissingScores.length + " 位學生未有成績；只會儲存有填寫資料的學生。</div>" +
    "<div class='table-wrap'><table class='bulk-score-entry-table weekly-score-layout-table'><thead><tr><th>編號</th><th>學生</th><th>考試範圍</th>" +
    (grade3Math ? "<th>數學分數</th><th>模擬考等級</th>" : grade3 ? "<th>答對題數</th><th>模擬考等級</th>" : "<th>成績</th><th>出席狀態</th>") +
    "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  const scoreEntryTable = root.querySelector(".bulk-score-entry-table");
  if (scoreEntryTable) {
    // 直接在表格元素鎖定尺寸，避免全站 table-wrap 的 100% 寬度規則把欄距再次撐開。
    scoreEntryTable.style.setProperty("width", "700px");
    scoreEntryTable.style.setProperty("min-width", "700px");
    scoreEntryTable.style.setProperty("max-width", "none");
    scoreEntryTable.style.setProperty("table-layout", "fixed");
    const columnWidths = [120, 140, 160, 140, 140];
    scoreEntryTable.querySelectorAll("thead th, tbody td").forEach(function (cell) {
      const index = cell.cellIndex;
      if (columnWidths[index]) cell.style.setProperty("width", columnWidths[index] + "px");
    });
  }
  // 等級與出席狀態在同一次 DOM 遍歷中初始化，避免重複查詢相同表格。
  root.querySelectorAll("[data-bulk-score]").forEach(function (input) {
    updateScoreInputWarning(input, !grade3 || grade3Math);
  });
  root.querySelectorAll("[data-bulk-grade], [data-bulk-status]").forEach(function (control) {
    const row = control.closest("tr");
    const studentKey = String(row.dataset.bulkStudent);
    const draft = draftRows[studentKey] || {};
    const existing = existingScoreByStudent.get(studentKey);
    if (control.matches("[data-bulk-grade]")) {
      control.value = Object.prototype.hasOwnProperty.call(draft, "grade")
        ? draft.grade
        : existing && existing.grade_level || "";
      updateBulkAttendanceSelectStyle(control);
      const input = row.querySelector("[data-bulk-score]");
      const grade3Leave = grade3 && control.value === "請假";
      if (input) {
        input.disabled = grade3Leave;
        if (control.value === "缺考") input.value = "0";
        else if (grade3Leave) input.value = "";
        input.classList.toggle("grade-absent", control.value === "缺考");
        updateScoreInputWarning(input, !grade3 || grade3Math);
      }
      return;
    }
    control.value = draft.status ||
      (existing && (existing.grade_level === "請假" || existing.grade_level === "缺考") ? existing.grade_level : "normal");
    updateBulkAttendanceSelectStyle(control);
    const input = row.querySelector("[data-bulk-score]");
    if (input) {
      input.disabled = control.value === "請假";
      if (control.value === "缺考") input.value = "0";
      else if (input.disabled) input.value = "";
      input.classList.toggle("grade-absent", control.value === "缺考");
      updateScoreInputWarning(input, !grade3 || grade3Math);
    }
  });
  root.oninput = function (event) {
    if (event.target.matches("[data-bulk-score]")) {
      updateScoreInputWarning(event.target, !grade3 || grade3Math);
    }
    saveBulkScoreDraft();
  };
  root.onchange = function (event) {
    if (event.target.matches("[data-bulk-status]")) {
      updateBulkAttendanceSelectStyle(event.target);
      const input = event.target.closest("tr").querySelector("[data-bulk-score]");
      input.disabled = event.target.value === "請假";
      if (event.target.value === "缺考") input.value = "0";
      else if (input.disabled) input.value = "";
      input.classList.toggle("grade-absent", event.target.value === "缺考");
      updateScoreInputWarning(input, !grade3 || grade3Math);
    }
    if (event.target.matches("[data-bulk-grade]")) {
      updateBulkAttendanceSelectStyle(event.target);
      const input = event.target.closest("tr").querySelector("[data-bulk-score]");
      if (input) input.classList.toggle("grade-absent", event.target.value === "缺考");
    }
    if (event.target.matches("[data-bulk-grade]") && grade3) {
      const input = event.target.closest("tr").querySelector("[data-bulk-score]");
      const absentOrLeave = event.target.value === "請假";
      if (input) {
        input.disabled = absentOrLeave;
        if (event.target.value === "缺考") input.value = "0";
        else if (absentOrLeave) input.value = "";
        input.classList.toggle("grade-absent", event.target.value === "缺考");
        updateScoreInputWarning(input, !grade3 || grade3Math);
      }
    }
    saveBulkScoreDraft(true);
  };
  root.onfocusout = function () { saveBulkScoreDraft(true); };
  saveBulkScoreDraft(true);
}


function updateBulkAttendanceSelectStyle(select) {
  if (!select || !select.matches("[data-bulk-status], [data-bulk-grade]")) return;
  select.classList.toggle("grade-select-absent", select.value === "缺考");
  select.classList.toggle("grade-select-leave", select.value === "請假");
}

function updateExistingScoreSelectStyle(select) {
  if (!select || !select.matches("[data-existing-grade], [data-existing-status]")) return;
  const absentOrLeave = select.value === "缺考" || select.value === "請假";
  select.classList.toggle("grade-select-absent", absentOrLeave);
}

function renderExistingWeeklyScores() {
  const root = $("existingWeeklyScoresContent");
  if (!root) return;
  const examId = $("scoreExam").value;
  const className = $("scoreClass").value;
  const subject = $("scoreSubject").value;
  if (!examId || !className || !subject) {
    root.innerHTML = "<div class='empty'>請先選擇考試週期、班級及科目。</div>";
    return;
  }
  const rows = scoresCache.filter(function (score) {
    const student = studentsByIdCache.get(String(score.student_id));
    return String(score.exam_id) === String(examId) && student &&
      student.class_name === className && score.subject === subject;
  }).sort(function (a, b) {
    const sa = studentsByIdCache.get(String(a.student_id));
    const sb = studentsByIdCache.get(String(b.student_id));
    return String(sa && sa.student_code || "").localeCompare(String(sb && sb.student_code || ""), "zh-Hant", {numeric:true}) ||
      String(a.scope || "").localeCompare(String(b.scope || ""), "zh-Hant", {numeric:true});
  });
  if (!rows.length) {
    root.innerHTML = "<div class='empty'>此考試週期目前沒有該班、該科目的既有成績。</div>";
    return;
  }
  const gradeOptions = GRADE_OPTIONS.map(g => "<option value='" + escapeHtml(g) + "'>" + escapeHtml(g) + "</option>").join("");
  root.innerHTML = "<p class='muted admin-feature-note'>共 " + rows.length + " 筆既有成績，依考試範圍分別列出。</p>" +
    "<div class='table-wrap'><table class='existing-weekly-scores-table weekly-score-layout-table'><thead><tr><th>編號</th><th>學生</th><th>考試範圍</th>" +
    (isGrade3Class(className) ? "<th>成績／答對題數</th><th>模擬考等級</th>" : "<th>成績</th><th>出席狀態</th>") + "<th>操作</th></tr></thead><tbody>" +
    rows.map(function (item) {
      const student = studentsByIdCache.get(String(item.student_id));
      const grade3 = isGrade3Class(className);
      const grade3Math = isGrade3Math(className, subject);
      const absent = item.grade_level === "請假";
      const value = grade3Math ? item.score : grade3 ? item.correct_count : item.score;
      const status = grade3
        ? "<select data-existing-grade>" + gradeOptions + "</select>"
        : "<select data-existing-status><option value='normal'>正常</option><option value='缺考'>缺考</option><option value='請假'>請假</option></select>";
      return "<tr data-existing-score-id='" + escapeHtml(item.id) + "'><td>" + escapeHtml(student.student_code || "") + "</td><td>" + escapeHtml(student.full_name) +
        "</td><td>" + escapeHtml(item.scope || "（未填寫）") + "</td><td><input data-existing-value type='number' min='0' " +
        (grade3 && !grade3Math ? "step='1'" : "max='100' step='0.1'") + " value='" +
        (value == null ? "" : escapeHtml(value)) + "' " + (absent ? "disabled" : "") + "></td><td>" +
        status + "</td><td><button class='btn btn-small' type='button' data-save-existing-score>儲存修改</button></td></tr>";
    }).join("") + "</tbody></table></div>";
  const existingTable = root.querySelector(".existing-weekly-scores-table");
  if (existingTable) {
    const grade3 = isGrade3Class(className);
    const tableWidth = grade3 ? "1040px" : "900px";
    existingTable.style.setProperty("width", tableWidth);
    existingTable.style.setProperty("min-width", tableWidth);
    existingTable.style.setProperty("max-width", "none");
    existingTable.style.setProperty("table-layout", "fixed");
    const columnWidths = grade3 ? [120, 140, 160, 140, 140, 140, 200] : [120, 140, 160, 140, 140, 200];
    existingTable.querySelectorAll("thead th, tbody td").forEach(function (cell) {
      const width = columnWidths[cell.cellIndex];
      if (width) cell.style.setProperty("width", width + "px");
    });
  }
  root.querySelectorAll("[data-existing-grade]").forEach(function (select) {
    const item = scoresByIdCache.get(String(select.closest("tr").dataset.existingScoreId));
    select.value = item && item.grade_level || "";
    updateExistingScoreSelectStyle(select);
    const initialInput = select.closest("tr").querySelector("[data-existing-value]");
    if (initialInput) {
      if (select.value === "缺考") initialInput.value = "0";
      initialInput.classList.toggle("grade-absent", select.value === "缺考");
    }
    select.addEventListener("change", function () {
      updateExistingScoreSelectStyle(select);
      const input = select.closest("tr").querySelector("[data-existing-value]");
      input.disabled = this.value === "請假";
      if (this.value === "缺考") input.value = "0";
      else if (input.disabled) input.value = "";
      input.classList.toggle("grade-absent", this.value === "缺考");
      updateScoreInputWarning(input, !grade3 || grade3Math);
    });
  });
  root.querySelectorAll("[data-existing-status]").forEach(function (select) {
    const item = scoresByIdCache.get(String(select.closest("tr").dataset.existingScoreId));
    select.value = item && (item.grade_level === "請假" || item.grade_level === "缺考") ? item.grade_level : "normal";
    updateExistingScoreSelectStyle(select);
    const initialInput = select.closest("tr").querySelector("[data-existing-value]");
    if (select.value === "缺考" && initialInput) initialInput.value = "0";
    if (initialInput) initialInput.classList.toggle("grade-absent", select.value === "缺考");
    select.addEventListener("change", function () {
      updateExistingScoreSelectStyle(select);
      const input = select.closest("tr").querySelector("[data-existing-value]");
      input.disabled = this.value === "請假";
      if (this.value === "缺考") input.value = "0";
      else if (input.disabled) input.value = "";
      input.classList.toggle("grade-absent", this.value === "缺考");
      updateScoreInputWarning(input, !isGrade3Class(className) || isGrade3Math(className, subject));
    });
  });
  // 既有成績修改欄位也要在載入及每次輸入時即時套用未達 60 分警示。
  root.querySelectorAll("[data-existing-value]").forEach(function (input) {
    const warningEnabled = !isGrade3Class(className) || isGrade3Math(className, subject);
    updateScoreInputWarning(input, warningEnabled);
    input.addEventListener("input", function () {
      updateScoreInputWarning(input, warningEnabled);
    });
  });
}

async function saveExistingWeeklyScore(row) {
  const button = row && row.querySelector("[data-save-existing-score]");
  if (!button || button.disabled) return;
  const id = String(row.dataset.existingScoreId);
  const item = scoresByIdCache.get(id);
  const student = item && studentsByIdCache.get(String(item.student_id));
  if (!item || !student) return;
  const className = $("scoreClass").value;
  const subject = $("scoreSubject").value;
  const grade3 = isGrade3Class(className);
  const grade3Math = isGrade3Math(className, subject);
  const input = row.querySelector("[data-existing-value]");
  const gradeSelect = row.querySelector("[data-existing-grade]");
  const statusSelect = row.querySelector("[data-existing-status]");
  const grade = gradeSelect ? gradeSelect.value : "";
  const status = statusSelect ? statusSelect.value : "normal";
  const raw = input ? input.value.trim() : "";
  let score = null, correctCount = null, gradeLevel = null;
  if (grade3) {
    if (!GRADE_OPTIONS.includes(grade)) {
      showMessage(student.full_name + "：請選擇模擬考等級。", "error", true); return;
    }
    gradeLevel = grade;
    if (grade === "缺考") {
      if (grade3Math) score = 0; else correctCount = 0;
    } else if (grade !== "請假") {
      const value = Number(raw);
      if (!raw || !Number.isFinite(value) || value < 0 || (grade3Math ? value > 100 : !Number.isInteger(value))) {
        showMessage(student.full_name + "：成績格式錯誤。", "error", true); return;
      }
      if (grade3Math) score = value; else correctCount = value;
    }
  } else if (status === "請假") {
    gradeLevel = "請假";
  } else if (status === "缺考") {
    gradeLevel = "缺考";
    score = 0;
  } else {
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0 || value > 100) {
      showMessage(student.full_name + "：請輸入 0～100 分。", "error", true); return;
    }
    score = value;
  }
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  button.disabled = true;
  button.textContent = "儲存中…";
  try {
    // 寫入前推進版本，避免儲存期間啟動的舊查詢在稍後覆蓋本次修改。
    markScoresCacheChanged();
    const result = await db.from("scores").update({
      score: score, correct_count: correctCount, grade_level: gradeLevel
    }).eq("id", id).select("id, student_id, exam_id, subject, scope, score, correct_count, grade_level").single();
    if (result.error) throw result.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    // DB 已確認更新後再次推進版本，涵蓋寫入期間啟動的查詢。
    markScoresCacheChanged();
    Object.assign(item, result.data);
    rebuildScoresByIdCache();
    updateScoreCompositeIndex(item);
    invalidateAdminHighestPreviewCache();
    renderExistingWeeklyScores();
    await loadWeeklyScoreEntryStatus();
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    showMessage(student.full_name + "（" + item.scope + "）成績已更新。", "success", true);
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    showMessage(student.full_name + " 成績修改失敗：" + error.message, "error", true);
    button.disabled = false;
    button.textContent = "儲存修改";
  }
}

async function refreshScoreCacheForScope(examId, subject, scope) {
  const sessionGeneration = appSessionGeneration;
  const scoreCacheRevisionAtStart = scoresCacheRevision;
  const sessionUserId = currentUser && currentUser.id;
  const result = await db
    .from("scores")
    .select("id, student_id, exam_id, subject, scope, score, correct_count, grade_level")
    .eq("exam_id", examId)
    .eq("subject", subject)
    .eq("scope", scope);

  if (result.error) {
    throw new Error("成績已儲存，但同步本機成績快取失敗：" + result.error.message);
  }
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return [];
  if (!isScoreCacheRevisionCurrent(scoreCacheRevisionAtStart)) {
    bulkEntryExistingScoresByStudent = new Map();
    bulkEntryScoreContextKey = "__stale__";
    throw new Error("成績同步期間快取已有其他更新，為避免覆蓋較新的資料，已略過這次同步；請重新整理後確認。");
  }

  const refreshedRows = result.data || [];
  const normalizedExamId = String(examId);
  const normalizedScope = String(scope || "").trim();
  let retainedCount = 0;
  for (let index = 0; index < scoresCache.length; index += 1) {
    const item = scoresCache[index];
    const isRefreshedScope =
      String(item.exam_id) === normalizedExamId &&
      item.subject === subject &&
      String(item.scope || "").trim() === normalizedScope;
    if (!isRefreshedScope) {
      scoresCache[retainedCount] = item;
      retainedCount += 1;
    }
  }
  scoresCache.length = retainedCount;
  refreshedRows.forEach(function (item) {
    scoresCache.push(item);
  });
  // 同步目前成績登錄條件索引，避免刷新快取後仍指向舊物件。
  bulkEntryExistingScoresByStudent = new Map(
    refreshedRows.map(item => [String(item.student_id), item])
  );
  bulkEntryScoreContextKey = JSON.stringify([
    normalizedExamId,
    subject,
    normalizedScope
  ]);
  rebuildScoresByIdCache();
  invalidateAdminHighestPreviewCache();

  return refreshedRows;
}

async function saveBulkScores() {
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  const button = $("saveBulkScoresButton");
  const message = $("bulkScoreEntryMessage");
  if (button.disabled) return;
  const examId = $("scoreExam").value;
  const className = $("scoreClass").value;
  const subject = $("scoreSubject").value;
  const scope = getActiveWeeklyScoreScope();
  if (!examId || !className || !subject || !scope) {
    message.textContent = "請先完整選擇考試週期、班級、科目及考試範圍。";
    message.className = "system-message error";
    message.style.display = "block";
    return;
  }
  const grade3 = isGrade3Class(className);
  const grade3Math = isGrade3Math(className, subject);
  const rows = Array.from($("bulkScoreEntryContent").querySelectorAll("tr[data-bulk-student]"));
  const entries = [];
  const errors = [];
  rows.forEach(function (row) {
    const studentId = row.dataset.bulkStudent;
    const input = row.querySelector("[data-bulk-score]");
    const gradeSelect = row.querySelector("[data-bulk-grade]");
    const statusSelect = row.querySelector("[data-bulk-status]");
    const raw = input ? input.value.trim() : "";
    const grade = gradeSelect ? gradeSelect.value : "";
    const status = statusSelect ? statusSelect.value : "normal";
    if (!raw && !grade && status !== "請假" && status !== "缺考") return;
    if (grade3Math || grade3) {
      if (!grade || !GRADE_OPTIONS.includes(grade)) {
        errors.push(row.children[1].textContent.trim() + "：請選擇等級");
        return;
      }
      if (grade !== "缺考" && grade !== "請假") {
        const value = Number(raw);
        if (!raw || !Number.isFinite(value) || value < 0 || (grade3Math ? value > 100 : !Number.isInteger(value))) {
          errors.push(row.children[1].textContent.trim() + "：分數或答對題數格式錯誤");
          return;
        }
      }
    } else if (status !== "請假" && status !== "缺考") {
      const value = Number(raw);
      if (!raw || !Number.isFinite(value) || value < 0 || value > 100) {
        errors.push(row.children[1].textContent.trim() + "：請輸入 0～100 分");
        return;
      }
    }
    const gradeLevel = grade3 ? grade : status === "請假" || status === "缺考" ? status : null;
    const score = grade3Math
      ? (grade === "缺考" ? 0 : grade === "請假" ? null : Number(raw))
      : grade3 ? null : status === "缺考" ? 0 : status === "請假" ? null : Number(raw);
    const correctCount = grade3 && !grade3Math
      ? (grade === "缺考" ? 0 : grade === "請假" ? null : Number(raw)) : null;
    entries.push({ studentId, payload: {
      student_id: studentId, exam_id: examId, subject: subject, scope: scope,
      score: score, correct_count: correctCount, grade_level: gradeLevel
    }});
  });
  if (errors.length) {
    message.textContent = "以下資料尚未完成，請修正後再儲存：\n" + errors.join("；");
    message.className = "system-message error";
    message.style.display = "block";
    return;
  }
  if (!entries.length) {
    message.textContent = "目前沒有填寫任何成績，尚未儲存。";
    message.className = "system-message";
    message.style.display = "block";
    return;
  }
  // 優先重用表格渲染時建立的相同條件索引；只有條件不符時才重新掃描成績快取。
  const currentScoreContextKey = JSON.stringify([String(examId), subject, scope]);
  // 上次若遇到網路中斷且快取同步失敗，重試前先向資料庫重新確認，
  // 避免已成功寫入的資料因本機索引過舊而被誤判為新資料。
  if (bulkEntryScoreContextKey === "__stale__") {
    try {
      await refreshScoreCacheForScope(examId, subject, scope);
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    } catch (refreshError) {
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
      message.textContent = "目前無法確認資料庫最新成績，為避免重複寫入，請確認網路後重新整理管理頁再試。";
      message.className = "system-message error";
      message.style.display = "block";
      return;
    }
  }
  let existingScoreByStudent = bulkEntryScoreContextKey === currentScoreContextKey
    ? bulkEntryExistingScoresByStudent
    : null;
  if (!existingScoreByStudent) {
    existingScoreByStudent = new Map();
    scoresCache.forEach(function (score) {
      if (
        String(score.exam_id) !== String(examId) ||
        score.subject !== subject ||
        String(score.scope || "").trim() !== scope
      ) return;
      const key = String(score.student_id);
      if (!existingScoreByStudent.has(key)) existingScoreByStudent.set(key, score);
    });
    bulkEntryExistingScoresByStudent = existingScoreByStudent;
    bulkEntryScoreContextKey = currentScoreContextKey;
  }
  const studentById = studentsByIdCache;
  const duplicates = entries.filter(entry =>
    existingScoreByStudent.has(String(entry.studentId))
  );
  if (duplicates.length && !confirm("本次有 " + duplicates.length + " 位學生已有相同考試、科目及範圍的成績。確認後會逐筆覆蓋原成績；其他新資料則新增。是否繼續？")) return;
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;

  const restoreButtonState = beginButtonLoadingState(button, "儲存中……", "儲存已填寫的成績");
  const contextControls = ["scoreExam", "scoreClass", "scoreSubject", "scoreScope"]
    .map(id => $(id)).filter(Boolean);
  contextControls.forEach(control => { control.disabled = true; });
  message.textContent = "正在儲存 " + entries.length + " 筆成績……";
  message.className = "system-message";
  message.style.display = "block";
  let saved = 0;
  const failures = [];
  try {
    // 每批最多同時送出 8 筆，降低逐筆等待時間，也避免一次大量請求造成負載尖峰。
    const batchSize = 8;
    for (let start = 0; start < entries.length; start += batchSize) {
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
      const batch = entries.slice(start, start + batchSize);
      // 寫入開始前先讓既有查詢失效；成功回應後會再推進一次，涵蓋寫入期間啟動的查詢。
      markScoresCacheChanged();
      const results = await Promise.all(batch.map(async function (entry) {
        try {
          const duplicate = existingScoreByStudent.get(String(entry.studentId));
          const result = duplicate
            ? await db.from("scores").update(entry.payload).eq("id", duplicate.id)
            : await db.from("scores").insert(entry.payload);
          return { entry: entry, error: result.error || null };
        } catch (error) {
          // 單筆請求若因網路問題直接 reject，也要保留同批其他學生的處理結果。
          return { entry: entry, error: error };
        }
      }));
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;

      let batchSaved = 0;
      results.forEach(function (item) {
        if (item.error) {
          const student = studentById.get(String(item.entry.studentId));
          failures.push((student ? student.full_name : item.entry.studentId) + "：" + item.error.message);
        } else {
          saved += 1;
          batchSaved += 1;
        }
      });
      // DB 已確認寫入後立即推進 revision，讓先前啟動的管理資料查詢失效。
      if (batchSaved) markScoresCacheChanged();

      message.textContent = "已處理 " + Math.min(start + batch.length, entries.length) +
        " / " + entries.length + " 筆成績……";
    }

    let cacheWarning = "";
    let scoreCacheRefreshSucceeded = false;
    // 即使所有請求都回報失敗，也可能是資料庫已寫入但回應在網路途中遺失。
    // 因此只要送出過寫入，就必須重新讀取該範圍，確認遠端最終狀態後才能允許重試。
    if (entries.length) {
      try {
        await refreshScoreCacheForScope(examId, subject, scope);
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
        scoreCacheRefreshSucceeded = true;
      } catch (refreshError) {
        if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
        console.warn(refreshError);
        // 無法確認遠端最終狀態時，鎖定成績索引；下次儲存必須先重新向資料庫讀取。
        bulkEntryScoreContextKey = "__stale__";
        cacheWarning = "；提醒：部分成績可能已寫入，但最新資料確認失敗。請確認網路後重新整理管理頁，再檢查未完成項目";
      }
    }
    if (saved) {
      try { await setWeeklyScoreEntryStatus("in_progress"); }
      catch (statusError) { cacheWarning += "；成績已儲存，但登錄狀態更新失敗：" + statusError.message; }
      // 狀態更新也可能跨越登出／切換帳號；舊 Session 不得再操作新頁面的 DOM。
      if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    }
    message.textContent = "完成 " + saved + " 筆" + (failures.length ? "；失敗 " + failures.length + " 筆：" + failures.join("；") : "；全部成功。") +
      (failures.length ? " 失敗項目可修正後重新儲存。" : "") + cacheWarning;
    message.className = failures.length ? "system-message error" : "system-message success";
    // 只有遠端快取確認成功後才重繪；可涵蓋「寫入成功但回應遺失」的情況。
    if (scoreCacheRefreshSucceeded) {
      renderExistingWeeklyScores();
      renderBulkScoreEntryRows();
    }
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    message.textContent = "批次儲存中斷：已完成 " + saved + " 筆；" + error.message;
    message.className = "system-message error";
  } finally {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    contextControls.forEach(control => { control.disabled = false; });
    restoreButtonState();
  }
}

function resetBulkScoreEntrySessionStateAfterLogout() {
  if (bulkScoreDraftSaveTimer) {
    clearTimeout(bulkScoreDraftSaveTimer);
    bulkScoreDraftSaveTimer = null;
  }
  scoreEntryStudentsByClassSubject = new Map();
  bulkEntryExistingScoresByStudent = new Map();
  bulkEntryScoreContextKey = "";
  bulkEntryRenderedCondition = null;
}
