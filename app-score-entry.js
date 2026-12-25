// ==================================================
// 8. 週成績登錄頁面組裝
// 負責考試日期管理與頁面初始化；整班批次成績區塊交由批次模組管理。
// ==================================================

function getCurrentWeekExamDates() {
  const today = new Date();
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const daysSinceMonday = (monday.getDay() + 6) % 7;
  monday.setDate(monday.getDate() - daysSinceMonday);
  const saturday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate());
  saturday.setDate(saturday.getDate() + 5);
  function toLocalDateString(date) {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }
  return { start: toLocalDateString(monday), end: toLocalDateString(saturday) };
}

let examCalendarMonth = new Date();
let examCalendarOpen = false;
let examCalendarSelectingEnd = false;

// 點擊日期日曆以外的任何位置時，關閉懸浮日曆（桌面與手機共用）。
document.addEventListener("click", function (event) {
  if (!examCalendarOpen) return;
  if (event.target.closest("#examDateCalendar, #examDateRangeDisplay, #examCalendarTrigger")) return;
  examCalendarOpen = false;
  renderExamDateCalendar();
});

function updateExamDateRangeDisplay() {
  const display = $("examDateRangeDisplay");
  if (!display) return;
  const start = $("examStart").value;
  const end = $("examEnd").value;
  display.value = start && end ? formatDateInputDisplay(start) + " ～ " + formatDateInputDisplay(end)
    : start ? formatDateInputDisplay(start) + " ～ 請選擇結束日期" : "請選擇開始日期與結束日期";
}
function renderExamDateCalendar() {
  const panel = $("examDateCalendar");
  if (!panel) return;
  const year = examCalendarMonth.getFullYear(), month = examCalendarMonth.getMonth();
  const offset = new Date(year, month, 1).getDay(), count = new Date(year, month + 1, 0).getDate();
  const start = $("examStart").value, end = $("examEnd").value, cells = [];
  for (let i = 0; i < offset; i++) cells.push("<span class='attendance-calendar-empty'></span>");
  for (let day = 1; day <= count; day++) {
    const date = year + "-" + String(month + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const selected = date === start || date === end, inRange = start && end && date > start && date < end;
    cells.push("<button type='button' class='attendance-calendar-day" + (selected ? " selected" : "") + (inRange ? " in-range" : "") + "' data-exam-calendar-date='" + date + "'>" + day + "</button>");
  }
  panel.innerHTML = "<div class='attendance-calendar-heading'><button type='button' data-exam-calendar-nav='-1' aria-label='上個月'>‹</button><strong>" +
    year + " 年 " + (month + 1) + " 月</strong><button type='button' data-exam-calendar-nav='1' aria-label='下個月'>›</button></div>" +
    "<div class='attendance-calendar-weekdays'><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>" +
    "<div class='attendance-calendar-days'>" + cells.join("") + "</div><p class='exam-calendar-hint admin-feature-note'>" +
    (examCalendarSelectingEnd ? "請選擇結束日期" : "請選擇開始日期") + "</p>";
  panel.hidden = !examCalendarOpen;
}
function openExamDateCalendar() {
  if (!$("examDateCalendar")) return;
  examCalendarOpen = true;
  const parts = ($("examStart").value || getCurrentWeekExamDates().start).split("-").map(Number);
  examCalendarMonth = new Date(parts[0], parts[1] - 1, 1);
  examCalendarSelectingEnd = Boolean($("examStart").value && !$("examEnd").value);
  renderExamDateCalendar();
}
function setDefaultExamDates() {
  const dates = getCurrentWeekExamDates();
  if ($("examStart")) $("examStart").value = dates.start;
  if ($("examEnd")) $("examEnd").value = dates.end;
  updateExamDateRangeDisplay();
  examCalendarOpen = false;
  renderExamDateCalendar();
}

const EXAM_DATE_CALENDAR_BOUND_CONTAINERS = new WeakSet();

function handleExamDateCalendarClick(event) {
  const trigger = event.target.closest("#examDateRangeDisplay, #examCalendarTrigger");
  if (trigger) {
    event.preventDefault();
    event.stopPropagation();
    openExamDateCalendar();
    return;
  }
  const calendar = event.target.closest("#examDateCalendar");
  if (!calendar) return;
  // 日期日曆內的點擊不可冒泡到 document outside-click handler；
  // 選完開始日期後會重新 render，原按鈕脫離 DOM，否則會被誤判為點擊日曆外。
  event.stopPropagation();
  const nav = event.target.closest("[data-exam-calendar-nav]");
  const day = event.target.closest("[data-exam-calendar-date]");
  if (nav) {
    event.preventDefault();
    examCalendarMonth.setMonth(examCalendarMonth.getMonth() + Number(nav.dataset.examCalendarNav));
    renderExamDateCalendar();
    return;
  }
  if (!day) return;
  event.preventDefault();
  const selectedDate = day.dataset.examCalendarDate;
  if (!examCalendarSelectingEnd) {
    $("examStart").value = selectedDate;
    $("examEnd").value = "";
    examCalendarSelectingEnd = true;
    const parts = selectedDate.split("-").map(Number);
    examCalendarMonth = new Date(parts[0], parts[1] - 1, 1);
  } else if (selectedDate < $("examStart").value) {
    $("examStart").value = selectedDate;
    $("examEnd").value = "";
  } else {
    $("examEnd").value = selectedDate;
    examCalendarSelectingEnd = false;
    examCalendarOpen = false;
  }
  updateExamDateRangeDisplay();
  renderExamDateCalendar();
}

function bindExamDateCalendarEvents(content) {
  if (EXAM_DATE_CALENDAR_BOUND_CONTAINERS.has(content)) return;
  content.addEventListener("click", handleExamDateCalendarClick);
  EXAM_DATE_CALENDAR_BOUND_CONTAINERS.add(content);
}

function getScoreEntryInitialExamId(exams) {
  if (!Array.isArray(exams) || !exams.length) return "";
  return String(exams[0].id);
}

function renderScoreEntry() {
  const content = $("adminContent");
  // 同一頁面的考試選項與考試列表共用排序結果，避免重複排序。
  const sortedExams = examsByDateDescCache;
  const examOptions = sortedExams.map(function (exam) {
    return "<option value='" + escapeHtml(exam.id) + "'>" + escapeHtml(formatWeeklyExamDateRange(exam)) + "</option>";
  }).join("");
  const examRows = sortedExams.map(function (exam) {
    return "<tr><td>" + escapeHtml(formatDate(exam.start_date)) + "</td><td>" + escapeHtml(formatDate(exam.end_date)) +
      "</td><td class='action-cell'><div class='action-buttons'><button class='btn btn-small' data-edit-exam='" + escapeHtml(exam.id) +
      "'>修改</button><button class='btn btn-danger btn-small' data-delete-exam='" + escapeHtml(exam.id) + "'>刪除</button></div></td></tr>";
  }).join("");
  content.innerHTML =
    "<h2 class='section-title'>週成績登錄</h2>" +
    "<div class='panel'><h3 id='examFormTitle'>新增考試</h3><form id='examForm'><input type='hidden' id='examEditId'>" +
    "<div id='examFormRow'>" +
    "<div class='field exam-date-range-field'><label for='examDateRangeDisplay'>考試日期區間</label><div class='exam-date-range-control'>" +
    "<input id='examDateRangeDisplay' type='text' readonly aria-label='選擇考試開始與結束日期' placeholder='請選擇日期區間'>" +
    "<button type='button' class='exam-calendar-trigger' id='examCalendarTrigger' aria-label='開啟日期日曆'>▦</button>" +
    "<div id='examDateCalendar' class='attendance-calendar exam-date-calendar' hidden></div></div>" +
    "<input id='examStart' type='hidden'><input id='examEnd' type='hidden'></div>" +
    "<button class='btn btn-success' type='submit'>儲存考試</button>" +
    "<button class='btn btn-secondary' type='button' id='examCancel'>清除</button>" +
    "</div></form></div>" +
    "<div class='table-wrap'><table class='exam-management-table'><thead><tr><th>開始日期</th><th>結束日期</th><th>操作</th></tr></thead><tbody>" +
    (examRows || "<tr><td colspan='3' class='empty'>尚無考試資料</td></tr>") + "</tbody></table></div>" +
    "<div class='panel'><h3>成績登錄</h3><div class='form-grid'>" +
    "<div class='field'><label>考試週期</label><select id='scoreExam' required><option value=''>請選擇考試週期</option>" + examOptions + "</select></div>" +
    "<div class='field'><label>班級篩選</label><select id='scoreClass'><option value=''>請選擇班級</option><option value='國一班'>國一班</option><option value='國二班'>國二班</option><option value='國三班'>國三班</option></select></div>" +
    "<div class='field'><label>科目</label><select id='scoreSubject' required><option value=''>請選擇科目</option>" +
    SUBJECTS.map(subject => "<option value='" + escapeHtml(subject) + "'>" + escapeHtml(subject) + "</option>").join("") + "</select></div>" +
    "<div class='field'><label for='savedWeeklyScoreScope'>已儲存的考試範圍</label><select id='savedWeeklyScoreScope' disabled><option value=''>請先選擇考試週期、班級及科目</option></select><div class='toolbar'><button class='btn btn-secondary btn-small' type='button' id='editWeeklyScoreScopeButton' disabled>修改範圍</button><button class='btn btn-danger btn-small' type='button' id='deleteWeeklyScoreScopeButton' disabled>移除範圍</button><button class='btn btn-success btn-small' type='button' id='saveWeeklyScoreScopeEditButton' hidden>儲存修改</button><button class='btn btn-secondary btn-small' type='button' id='cancelWeeklyScoreScopeEditButton' hidden>取消</button></div></div>" +
    "<div class='field'><label for='scoreScope'>新增成績的考試範圍</label><input id='scoreScope' placeholder='例如：第 1～2 課、XX(補考)'></div></div>" +
    "<p class='muted admin-feature-note'>選擇考試週期、班級及科目後，會列出該組合已預先儲存的考試範圍；可直接選取，也可以自行輸入新範圍。</p>" +
    "<h4>既有成績查詢與修改</h4><div id='existingWeeklyScoresContent'><div class='empty'>請先選擇考試週期、班級及科目。</div></div>" +"<h4>新增／補登成績</h4><div id='bulkScoreEntryContent'><div class='empty'>請選擇考試週期、班級、科目並填寫考試範圍。</div></div>" +
    "<div class='toolbar'><button class='btn btn-secondary' type='button' id='saveWeeklyScoreEntryButton'>預先儲存考試範圍</button>" +
    "<button class='btn btn-success' type='button' id='saveBulkScoresButton'>儲存已填寫的成績</button>" +
    "<button class='btn btn-primary' type='button' id='completeWeeklyScoreEntryButton'>完成登錄</button></div>" +
    "<p id='weeklyScoreEntryStatus' class='muted admin-feature-note' role='status'>請先選擇考試週期、班級、科目及考試範圍。</p>" +
    "<div id='bulkScoreEntryMessage' class='system-message' role='status'></div></div>";
  setDefaultExamDates();
  initializeWeeklyScoreEntryPanels();
  // 首次進入成績登錄時，預設選取日期最新的考試週期。
  // 切換管理頁籤後，restoreAdminTabState 仍會還原使用者先前的選取值。
  const initialExamId = getScoreEntryInitialExamId(sortedExams);
  if (initialExamId && $("scoreExam")) {
    $("scoreExam").value = initialExamId;
    $("scoreExam").dispatchEvent(new Event("change", { bubbles: true }));
  }
  $("examForm").addEventListener("submit", saveExam);
  $("examCancel").addEventListener("click", clearExamForm);
  // 同一個管理頁容器只綁定一次，避免每次重新進入頁面都累積事件監聽器。
  bindExamDateCalendarEvents(content);
  content.onclick = async function (event) {
    const editButton = event.target.closest("[data-edit-exam]");
    const deleteButton = event.target.closest("[data-delete-exam]");
    if (editButton) editExam(editButton.dataset.editExam);
    if (deleteButton) await deleteExam(deleteButton.dataset.deleteExam);
  };
}
