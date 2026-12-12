// ==================================================
// 13. 登入紀錄
// ==================================================

// 登入紀錄與帳號資料跨頁籤共用；強制刷新及清除紀錄時失效。
let loginLogsDataCache = null;
let loginProfilesDataCache = new Map();
const studentReviewDataCache = new Map();

// 出缺席資料異動後，管理員週考檢閱頁必須重新讀取課堂與出缺席狀態。
function invalidateStudentReviewDataCache() {
  studentReviewDataCache.clear();
}

// 管理員初始載入已取得完整 profiles 清單；登入紀錄直接重用精簡欄位快取，避免再發一筆 REST 請求。
function primeLoginProfilesDataCache(profiles) {
  const rows = Array.isArray(profiles) ? profiles : [];
  loginProfilesDataCache = new Map(rows
    .filter(profile => profile && profile.id != null)
    .map(profile => [String(profile.id), {
      id: profile.id,
      role: profile.role,
      email: profile.email || ""
    }]));
}

async function renderLoginLogs(forceReload) {
  const content = $("adminContent");

  content.innerHTML =
    "<h2 class='section-title'>登入紀錄</h2>" +
    "<div class='empty'>正在讀取登入紀錄……</div>";

  try {
    // 先取得最近 200 筆登入紀錄，再只查這批紀錄涉及的帳號，避免傳輸整張 profiles。
    let logs = loginLogsDataCache;
    if (forceReload || !Array.isArray(logs)) {
      const logsResult = await db.from("login_events")
        .select("id, user_id, created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(200);
      if (logsResult.error) throw logsResult.error;
      logs = logsResult.data || [];
      loginLogsDataCache = logs;
    }
    const loggedUserIds = Array.from(new Set(
      logs.map(log => String(log.user_id)).filter(Boolean)
    ));
    const missingProfileIds = forceReload
      ? loggedUserIds
      : loggedUserIds.filter(id => !loginProfilesDataCache.has(id));
    if (missingProfileIds.length) {
      const profilesResult = await db.from("profiles")
        .select("id, role, email")
        .in("id", missingProfileIds);
      if (profilesResult.error) throw profilesResult.error;
      (profilesResult.data || []).forEach(profile => {
        loginProfilesDataCache.set(String(profile.id), profile);
      });
    }
    const activityResult = await db.from("user_activity")
      .select("user_id, last_activity_at, is_active")
      .order("last_activity_at", { ascending: false })
      .limit(500);
    if (activityResult.error) throw activityResult.error;
    const latestActivityByUser = new Map();
    (activityResult.data || []).forEach(activity => {
      const userId = String(activity.user_id);
      if (!latestActivityByUser.has(userId)) latestActivityByUser.set(userId, activity);
    });
    const profilesById = new Map(loggedUserIds
      .filter(id => loginProfilesDataCache.has(id))
      .map(id => [id, loginProfilesDataCache.get(id)]));
    const studentsById = studentsByIdCache;
    const studentNamesByGuardian = new Map();

    // 每位家長的綁定學生姓名只整理一次，避免每筆登入紀錄重複 map／Set。
    guardianLinksCache.forEach(link => {
      const guardianId = String(link.guardian_id);
      const student = studentsById.get(String(link.student_id));
      if (!student) return;
      if (!studentNamesByGuardian.has(guardianId)) studentNamesByGuardian.set(guardianId, new Set());
      studentNamesByGuardian.get(guardianId).add(student.full_name);
    });
    const linkedStudentNamesByGuardian = new Map();
    studentNamesByGuardian.forEach((names, guardianId) => {
      linkedStudentNamesByGuardian.set(guardianId, Array.from(names).join("、"));
    });

    // 日期格式器與教師名稱索引在整次渲染共用，避免每筆登入紀錄重複建立。
    const logDateKeyFormatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit"
    });
    const logDateDisplayFormatter = new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei", year: "numeric", month: "numeric", day: "numeric"
    });
    const logTimeDisplayFormatter = new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
    });
    const teacherNamesByEmail = {
      "black951165@gmail.com": "王炫老師",
      "tingning1995120@gmail.com": "溫老師",
      "nice0220@hotmail.com": "林一老師"
    };

    const rows = logs.map(function (log) {
      const profile = profilesById.get(String(log.user_id));

      let loginIdentity = "未知帳號";
      let loginRoleLabel = "未知";
      let loginRoleBadgeClass = "login-role-unknown";

      if (profile && profile.role === "admin") {
        loginRoleLabel = "管理員";
        loginRoleBadgeClass = "login-role-admin";
        loginIdentity = "";
      } else if (profile && profile.role === "teacher") {
        loginRoleLabel = "老師";
        loginRoleBadgeClass = "login-role-teacher";
        const teacherEmail = String(profile.email || "").trim().toLowerCase();
        loginIdentity = teacherNamesByEmail[teacherEmail] || profile.email || "教師帳號";
      } else {
        if (profile && profile.role === "parent") {
          loginRoleLabel = "家長";
          loginRoleBadgeClass = "login-role-parent";
        }
        loginIdentity = linkedStudentNamesByGuardian.get(String(log.user_id)) || "尚未綁定學生";
      }

      const activity = latestActivityByUser.get(String(log.user_id));
      const activityDate = activity && activity.last_activity_at ? new Date(activity.last_activity_at) : null;
      const activityTime = activityDate
        ? logDateDisplayFormatter.format(activityDate) + "　　" + logTimeDisplayFormatter.format(activityDate)
        : "尚無活動資料";
      const activityFresh = activityDate && (Date.now() - activityDate.getTime()) <= 5 * 60 * 1000;
      const activityStatus = activity && activity.is_active && activityFresh ? "近期活動中" : "已離線／逾時";
      const logDate = log.created_at ? new Date(log.created_at) : null;
      const dateKey = logDate ? logDateKeyFormatter.format(logDate) : "";
      const displayTime = logDate
        ? logDateDisplayFormatter.format(logDate) + "　　" + logTimeDisplayFormatter.format(logDate)
        : "—";
      const searchText = [
        loginRoleLabel, loginIdentity, profile && profile.email, log.user_id
      ].filter(Boolean).join(" ").toLocaleLowerCase();

      return "<tr data-log-search='" + escapeHtml(searchText) + "' data-log-date='" + escapeHtml(dateKey) + "'><td><span class=\"login-role-badge " + loginRoleBadgeClass + "\">" + escapeHtml(loginRoleLabel) + "</span>" +
        (loginIdentity ? " " + escapeHtml(loginIdentity) : "") + "</td><td>" +
        escapeHtml(displayTime) + "</td><td>" +
        escapeHtml(activityTime) + "</td><td>" + escapeHtml(activityStatus) + "</td></tr>";
    }).join("");

    content.innerHTML =
      "<h2 class='section-title'>登入紀錄</h2>" +
      "<div class='toolbar' style='display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap'>" +
        "<p class='muted' style='margin:0'>最近 200 筆登入紀錄（包含管理員、家長及教師）。</p>" +
        "<div style='display:flex;gap:8px;flex-wrap:wrap'>" +
          "<button class='btn btn-secondary btn-small' type='button' id='refreshLoginLogsButton'>重新整理</button>" +
          "<button class='btn btn-danger btn-small' type='button' id='clearLoginLogsButton'>清除全部登入紀錄</button>" +
        "</div>" +
      "</div>" +
      "<div class='login-log-legend'>" +
        "<span class='login-log-legend-item'><i class='login-log-legend-swatch login-log-legend-admin'></i>管理員</span>" +
        "<span class='login-log-legend-item'><i class='login-log-legend-swatch login-log-legend-parent'></i>家長</span>" +
        "<span class='login-log-legend-item'><i class='login-log-legend-swatch login-log-legend-teacher'></i>老師</span>" +
      "</div>" +
      "<div class='toolbar' style='display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0'>" +
        "<input id='loginLogKeyword' type='search' class='form-control' placeholder='搜尋家長／教師' style='flex:1;min-width:160px' autocomplete='off'>" +
        "<span id='loginLogResultCount' class='muted' style='white-space:nowrap'></span>" +
      "</div>" +
      "<div class='table-wrap'><table class='login-log-table'><thead><tr><th>登入身分</th><th>登入時間</th><th>最近活動</th><th>Session 狀態</th></tr></thead>" +
      "<tbody id='loginLogRows'>" + (rows || "<tr><td colspan='2' class='empty'>目前沒有登入紀錄</td></tr>") +
      "</tbody></table></div>";

    const clearButton = $("clearLoginLogsButton");
    if (clearButton) clearButton.addEventListener("click", clearAllLoginLogs);
    const refreshButton = $("refreshLoginLogsButton");
    if (refreshButton) refreshButton.addEventListener("click", () => renderLoginLogs(true));

    const keywordInput = $("loginLogKeyword");
    const resultCount = $("loginLogResultCount");
    const logRows = Array.from(content.querySelectorAll("#loginLogRows tr[data-log-search]"));
    const applyLogFilters = function () {
      const keyword = String(keywordInput && keywordInput.value || "").trim().toLocaleLowerCase();
      let visibleCount = 0;
      logRows.forEach(row => {
        const matchesKeyword = !keyword || String(row.dataset.logSearch || "").includes(keyword);
        row.hidden = !matchesKeyword;
        if (matchesKeyword) visibleCount += 1;
      });
      if (resultCount) resultCount.textContent = "符合 " + visibleCount + "／" + logs.length + " 筆";
    };
    if (keywordInput) keywordInput.addEventListener("input", applyLogFilters);
    applyLogFilters();
  } catch (error) {
    content.innerHTML =
      "<h2 class='section-title'>登入紀錄</h2>" +
      "<p class='system-message error'>讀取失敗：" + escapeHtml(error.message) + "</p>";
  }
}

async function clearAllLoginLogs() {
  const confirmed = confirm(
    "確定要清除全部登入紀錄嗎？\n\n將會清除管理員、家長及教師的所有登入紀錄。\n此操作無法復原，且不會影響任何學生資料或成績。"
  );
  if (!confirmed) return;

  const button = $("clearLoginLogsButton");
  if (button) {
    button.disabled = true;
    button.textContent = "清除中…";
  }

  try {
    const result = await db.from("login_events")
      .delete({ count: "exact" })
      .not("created_at", "is", null);
    if (result.error) throw result.error;

    const remaining = await db.from("login_events").select("*", { count: "exact", head: true });
    if (remaining.error) throw remaining.error;
    if ((remaining.count || 0) > 0) {
      throw new Error("仍有 " + remaining.count + " 筆登入紀錄未清除，請確認資料表是否允許管理員刪除。");
    }

    loginLogsDataCache = null;
    loginProfilesDataCache.clear();
    await renderLoginLogs(true);
    showMessage("已清除管理員、家長及教師的全部登入紀錄；學生資料與成績不受影響。", "success");
  } catch (error) {
    await renderLoginLogs();
    showMessage("清除登入紀錄失敗：" + error.message, "error");
  }
}

// ==================================================
// 13-1. 學生週考檢閱紀錄
// ==================================================

function getDefaultStudentReviewExamId(examList, referenceDate) {
  if (!Array.isArray(examList) || !examList.length) return "";

  // 以台灣本地日期計算本週星期一，再定位上一週星期一的考試週期。
  const today = referenceDate instanceof Date ? referenceDate : new Date();
  const currentWeekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const daysSinceMonday = (currentWeekStart.getDay() + 6) % 7;
  currentWeekStart.setDate(currentWeekStart.getDate() - daysSinceMonday - 7);
  const targetStartDate = [
    currentWeekStart.getFullYear(),
    String(currentWeekStart.getMonth() + 1).padStart(2, "0"),
    String(currentWeekStart.getDate()).padStart(2, "0")
  ].join("-");

  const datedExams = examList.filter(exam => exam && exam.start_date);
  const exactPreviousWeek = datedExams.find(exam => String(exam.start_date).slice(0, 10) === targetStartDate);
  if (exactPreviousWeek && exactPreviousWeek.id != null) return String(exactPreviousWeek.id);

  // 若上一週沒有完全相符的週期，退回選取該日期以前最近的一個週期，避免跳過最近一週。
  const precedingExams = datedExams
    .filter(exam => String(exam.start_date).slice(0, 10) <= targetStartDate)
    .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  const fallbackExam = precedingExams[0];
  return fallbackExam && fallbackExam.id != null ? String(fallbackExam.id) : "";
}

// 同一份在學學生名冊在考試週期／班級篩選時重複使用排序結果。
// 管理資料重建會替換 explicitlyActiveStudentsCache 陣列參照，WeakMap 可自然失效。
// 未知班級名稱僅作為既有班級排序後的次要排序；共用比較器避免每次比較重複建立語系排序器。
const STUDENT_REVIEW_CLASS_COLLATOR = new Intl.Collator("zh-Hant");
const studentReviewSortedStudentsCache = new WeakMap();

// 固定免家長檢閱名單：班級與姓名必須同時相符，避免同名學生誤套用。
const AUTO_COMPLETED_REVIEW_STUDENTS = new Set([
  "國一班|林佳璇",
  "國二班|楊子逸",
  "國二班|陳楀橖",
  "國二班|王婷瑜",
  "國二班|董志涵"
]);

function isStudentAutoReviewCompleted(student) {
  if (!student) return false;
  return AUTO_COMPLETED_REVIEW_STUDENTS.has(
    String(student.class_name || "").trim() + "|" + String(student.full_name || "").trim()
  );
}

function getStudentActiveReviewSubjects(studentId) {
  return (Array.isArray(studentSubjectsCache) ? studentSubjectsCache : [])
    .filter(item =>
      String(item.student_id) === String(studentId) &&
      item.is_active === true &&
      String(item.subject || "").trim()
    )
    .map(item => String(item.subject).trim());
}

function hasStudentWeeklyScore(studentId, examId, scores, enrolledSubjects) {
  const subjectSet = new Set(Array.isArray(enrolledSubjects) ? enrolledSubjects : []);
  if (!subjectSet.size) return false;
  return (Array.isArray(scores) ? scores : []).some(function(score) {
    if (
      String(score.student_id) !== String(studentId) ||
      String(score.exam_id) !== String(examId) ||
      !subjectSet.has(String(score.subject || "").trim())
    ) return false;

    // 只檢查學生實際選修科目的成績；0 分仍是有效成績。
    return (score.score !== null && score.score !== undefined) ||
      (score.correct_count !== null && score.correct_count !== undefined);
  });
}

function isStudentAllEnrolledSubjectsOnLeave(studentId, className, enrolledSubjects, sessions, attendanceRecords) {
  const subjects = Array.isArray(enrolledSubjects) ? enrolledSubjects : [];
  if (!subjects.length) return false;

  const studentRecordsBySession = new Map(
    (Array.isArray(attendanceRecords) ? attendanceRecords : [])
      .filter(record => String(record.student_id) === String(studentId))
      .map(record => [String(record.session_id), record])
  );

  // 只檢查學生實際選修科目的課堂；其他未修習科目完全不參與請假判斷。
  return subjects.every(subject => {
    const subjectSessions = (Array.isArray(sessions) ? sessions : []).filter(session =>
      String(session.class_name || "") === String(className || "") &&
      String(session.subject || "").trim() === subject
    );
    if (!subjectSessions.length) return false;
    return subjectSessions.every(session => {
      const record = studentRecordsBySession.get(String(session.id));
      return Boolean(record && record.attendance_status === "leave");
    });
  });
}

function getStudentReviewStatusLabel(reviewRecord, hasWeeklyScore, allEnrolledSubjectsOnLeave) {
  // 請假狀態與家長檢閱狀態分開呈現，避免請假掩蓋是否已完成檢閱。
  if (allEnrolledSubjectsOnLeave) {
    return reviewRecord ? "請假／已檢閱" : "請假／未檢閱";
  }
  return reviewRecord ? "已檢閱" : "未檢閱";
}

function getSortedStudentReviewStudents(students) {
  if (!Array.isArray(students)) return [];
  const cached = studentReviewSortedStudentsCache.get(students);
  if (cached) return cached;
  const reviewClassOrder = { "國一班": 1, "國二班": 2, "國三班": 3 };
  const sorted = students.slice().sort(function(a, b) {
    const classA = String(a.class_name || "");
    const classB = String(b.class_name || "");
    const orderA = reviewClassOrder[classA] || 99;
    const orderB = reviewClassOrder[classB] || 99;
    if (orderA !== orderB) return orderA - orderB;
    if (orderA === 99 && classA !== classB) return STUDENT_REVIEW_CLASS_COLLATOR.compare(classA, classB);
    return 0;
  });
  studentReviewSortedStudentsCache.set(students, sorted);
  return sorted;
}

function buildStudentReviewSubjectsIndex(subjectRows) {
  const subjectsByStudent = new Map();
  (Array.isArray(subjectRows) ? subjectRows : []).forEach(item => {
    if (item.is_active !== true || !String(item.subject || "").trim()) return;
    const studentId = String(item.student_id);
    if (!subjectsByStudent.has(studentId)) subjectsByStudent.set(studentId, []);
    subjectsByStudent.get(studentId).push(String(item.subject).trim());
  });
  return subjectsByStudent;
}

async function renderStudentReviewRecords(selectedExamId) {
  const content = $("adminContent");
  // 考試日期索引已於管理資料載入時排序，匯出頁直接共用，避免每次進入頁面重複複製與排序。
  const examList = examsByDateDescCache;
  const activeStudents = explicitlyActiveStudentsCache;
  const currentExamId = selectedExamId || getDefaultStudentReviewExamId(examList);

  content.innerHTML =
    "<h2 class='section-title'>學生週考檢閱紀錄</h2>" +
    "<div class='toolbar' style='align-items:flex-end'>" +
      "<div class='field' style='margin:0;min-width:220px;flex:1'>" +
        "<label for='reviewExamSelect'>考試週期</label>" +
        "<select id='reviewExamSelect' style='width:100%;padding:10px;border:1px solid #ccd4df;border-radius:8px'>" +
          examList.map(function(exam) {
            return "<option value='" + escapeHtml(exam.id) + "' " +
              (String(exam.id) === currentExamId ? "selected" : "") + ">" +
              escapeHtml(formatWeeklyExamDateRange(exam)) + "</option>";
          }).join("") +
        "</select>" +
      "</div>" +
      "<div class='field' style='margin:0;min-width:150px;flex:1'>" +
        "<label for='reviewClassSelect'>班級</label>" +
        "<select id='reviewClassSelect' style='width:100%;padding:10px;border:1px solid #ccd4df;border-radius:8px'>" +
          "<option value=''>全部班級</option>" +
          "<option value='國一班'>國一班</option>" +
          "<option value='國二班'>國二班</option>" +
          "<option value='國三班'>國三班</option>" +
        "</select>" +
      "</div>" +
      "<button class='btn btn-secondary' id='reviewRefreshButton' type='button'>重新整理</button>" +
    "</div>" +
    "<div id='reviewRecordContent' class='empty'>正在讀取檢閱紀錄……</div>";

  const examSelect = $("reviewExamSelect");
  const classSelect = $("reviewClassSelect");
  const refreshButton = $("reviewRefreshButton");
  const recordContent = $("reviewRecordContent");

  if (!examList.length) {
    recordContent.innerHTML = "目前沒有考試週期資料。";
    examSelect.disabled = true;
    classSelect.disabled = true;
    refreshButton.disabled = true;
    return;
  }

  // 修課科目在本次管理頁載入期間不變；索引只建立一次，切換考試或班級時重用。
  const subjectsByStudent = buildStudentReviewSubjectsIndex(studentSubjectsCache);
  let cachedReviewExamId = "";
  let cachedReviewMap = new Map();
  // 同一考試週期的課堂與出缺席資料只讀取一次；切換班級時完全使用記憶體篩選。
  let cachedWeeklyDataExamId = "";
  let cachedWeeklySessions = [];
  let cachedAttendanceByStudentSession = new Map();
  let latestReviewLoadRequestId = 0;

  async function loadRecords(forceReload) {
    const requestId = ++latestReviewLoadRequestId;
    const selectedExamId = examSelect.value;
    const selectedClass = classSelect.value;
    recordContent.innerHTML = "<div class='empty'>正在讀取檢閱紀錄……</div>";
    refreshButton.disabled = true;

    try {
      const storedExamCache = !forceReload ? studentReviewDataCache.get(String(selectedExamId)) : null;
      if (storedExamCache) {
        cachedReviewExamId = String(selectedExamId);
        cachedReviewMap = storedExamCache.reviewMap;
        cachedWeeklyDataExamId = String(selectedExamId);
        cachedWeeklySessions = storedExamCache.weeklySessions;
        cachedAttendanceByStudentSession = storedExamCache.attendanceByStudentSession;
      }
      const selectedExam = examList.find(exam => String(exam.id) === String(selectedExamId));
      if (!selectedExam) throw new Error("找不到所選考試週期資料。");
      const examStartDate = String(selectedExam.start_date || "").slice(0, 10);
      const examEndDate = String(selectedExam.end_date || selectedExam.start_date || "").slice(0, 10);
      if (!examStartDate || !examEndDate) throw new Error("所選考試週期缺少起訖日期。");

      // 同一週期只需兩個平行請求：檢閱紀錄，以及含出缺席明細的課堂資料。
      // attendance_records 透過外鍵巢狀讀取，避免原本先查課堂、再等待查出缺席的第三趟網路往返。
      const reviewPromise = forceReload || cachedReviewExamId !== selectedExamId
        ? db.from("score_review_records")
            .select("student_id, reviewed_at")
            .eq("exam_id", selectedExamId)
        : Promise.resolve(null);
      const weeklyDataPromise = forceReload || cachedWeeklyDataExamId !== selectedExamId
        ? db.from("attendance_sessions")
            .select("id, session_date, class_name, subject, attendance_records(student_id, attendance_status)")
            .gte("session_date", examStartDate)
            .lte("session_date", examEndDate)
        : Promise.resolve(null);
      const [reviewResult, weeklyDataResult] = await Promise.all([reviewPromise, weeklyDataPromise]);
      if (reviewResult && reviewResult.error) throw reviewResult.error;
      if (weeklyDataResult && weeklyDataResult.error) throw weeklyDataResult.error;
      if (requestId !== latestReviewLoadRequestId) return;
      if (reviewResult) {
        cachedReviewMap = new Map(
          (reviewResult.data || []).map(record => [String(record.student_id), record])
        );
        cachedReviewExamId = selectedExamId;
      }
      if (weeklyDataResult) {
        cachedWeeklySessions = (weeklyDataResult.data || []).map(session => ({
          id: session.id,
          session_date: session.session_date,
          class_name: session.class_name,
          subject: session.subject
        }));
        cachedAttendanceByStudentSession = new Map();
        (weeklyDataResult.data || []).forEach(session => {
          (session.attendance_records || []).forEach(record => {
            cachedAttendanceByStudentSession.set(
              String(record.student_id) + "\\u0000" + String(session.id),
              record.attendance_status
            );
          });
        });
        cachedWeeklyDataExamId = selectedExamId;
      }
      if (cachedReviewExamId === selectedExamId && cachedWeeklyDataExamId === selectedExamId) {
        studentReviewDataCache.set(String(selectedExamId), {
          reviewMap: cachedReviewMap,
          weeklySessions: cachedWeeklySessions,
          attendanceByStudentSession: cachedAttendanceByStudentSession
        });
      }
      const reviewMap = cachedReviewMap;
      const weeklySessions = cachedWeeklySessions;

      // 班級篩選完全在前端執行，不再因切換班級重新向資料庫查詢。
      const sessionsByClassSubject = new Map();
      weeklySessions.forEach(session => {
        const key = String(session.class_name || "") + "\\u0000" + String(session.subject || "").trim();
        if (!sessionsByClassSubject.has(key)) sessionsByClassSubject.set(key, []);
        sessionsByClassSubject.get(key).push(String(session.id));
      });
      const attendanceByStudentSession = cachedAttendanceByStudentSession;
      let visibleCount = 0;
      let eligibleCount = 0;
      let reviewedCount = 0;
      let leaveCount = 0;
      const rowHtml = [];
      const sortedReviewStudents = getSortedStudentReviewStudents(activeStudents);

      sortedReviewStudents.forEach(function(student) {
        if (selectedClass && student.class_name !== selectedClass) return;

        const studentId = String(student.id);
        const enrolledSubjects = subjectsByStudent.get(studentId) || [];
        // 只依學生目前啟用的選修科目判斷；未修習的科目不列入檢閱或請假狀態。
        if (!enrolledSubjects.length) return;
        const allEnrolledSubjectsOnLeave = enrolledSubjects.every(subject => {
          const sessionIdsForSubject = sessionsByClassSubject.get(
            String(student.class_name || "") + "\\u0000" + subject
          ) || [];
          return sessionIdsForSubject.length > 0 && sessionIdsForSubject.every(sessionId =>
            attendanceByStudentSession.get(studentId + "\\u0000" + sessionId) === "leave"
          );
        });
        const storedRecord = reviewMap.get(String(student.id));
        const autoCompleted = isStudentAutoReviewCompleted(student);
        const record = storedRecord || (autoCompleted ? { reviewed_at: null } : null);
        const reviewStatusLabel = getStudentReviewStatusLabel(record, false, allEnrolledSubjectsOnLeave);
        visibleCount++;
        if (record) reviewedCount++;
        if (allEnrolledSubjectsOnLeave) leaveCount++;
        eligibleCount++;

        const statusStyles = {
          "已檢閱": "background:#e3f5e9;color:#20683d",
          "未檢閱": "background:#fde8e8;color:#a32626",
          "請假／未檢閱": "background:#f0edf8;color:#66518c",
          "請假／已檢閱": "background:#e3f5e9;color:#20683d"
        };
        const status = "<span class='review-status-badge' style='display:inline-flex;align-items:center;justify-content:center;min-height:30px;padding:0 7px;border-radius:6px;" +
          (statusStyles[reviewStatusLabel] || "background:#eef1f5;color:#526174") +
          ";font-size:18px;line-height:30px;font-weight:800;white-space:nowrap'>" +
          escapeHtml(reviewStatusLabel) + "</span>";
        const reviewedAt = autoCompleted && !storedRecord
          ? "系統自動完成"
          : record && record.reviewed_at
          ? new Date(record.reviewed_at).toLocaleString("zh-TW", {
              timeZone: "Asia/Taipei",
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false
            })
          : "—";

        rowHtml.push("<tr>" +
          "<td>" + escapeHtml(student.class_name || "—") + "</td>" +
          "<td>" + escapeHtml(student.student_code || "—") + "</td>" +
          "<td>" + escapeHtml(student.full_name || "—") + "</td>" +
          "<td>" + status + "</td>" +
          "<td>" + escapeHtml(reviewedAt) + "</td>" +
        "</tr>");
      });

      const pendingCount = eligibleCount - reviewedCount;
      const completionRate = eligibleCount
        ? Math.round(reviewedCount / eligibleCount * 100)
        : 0;
      const rows = rowHtml.join("");

      if (requestId !== latestReviewLoadRequestId) return;
      recordContent.innerHTML =
        "<div class='grid' style='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:8px 0 18px'>" +
          "<div class='panel' style='margin:0;padding:7px 10px;text-align:center'><div class='muted' style='line-height:1.2;font-weight:600'>已檢閱</div><div style='font-size: 20px;line-height:1.2;font-weight:900;color:#27845b'>" + reviewedCount + "</div></div>" +
          "<div class='panel' style='margin:0;padding:7px 10px;text-align:center'><div class='muted' style='line-height:1.2;font-weight:600'>未檢閱</div><div style='font-size: 20px;line-height:1.2;font-weight:900;color:#bd4242'>" + pendingCount + "</div></div>" +
          "<div class='panel' style='margin:0;padding:7px 10px;text-align:center'><div class='muted' style='line-height:1.2;font-weight:600'>完成率</div><div style='font-size: 20px;line-height:1.2;font-weight:900;color:#315d86'>" + completionRate + "%</div></div>" +
        "</div>" +
        "<p class='muted'>本班在學學生共 " + visibleCount + " 人，其中整週請假 " + leaveCount + " 人；所有在學學生均須由家長查詢後按下檢閱按鈕，才列入已檢閱。沒有考試或沒有成績的學生亦同。</p>" +
        "<div class='table-wrap'><table class='student-record-table review-record-table' style='min-width:620px'><thead><tr>" +
          "<th>班級</th><th>學生編號</th><th>學生姓名</th><th>檢閱狀態</th><th>檢閱時間</th>" +
        "</tr></thead><tbody>" +
          (rows || "<tr><td colspan='5' class='empty'>目前沒有在學學生資料。</td></tr>") +
        "</tbody></table></div>";
    } catch (error) {
      if (requestId !== latestReviewLoadRequestId) return;
      recordContent.innerHTML =
        "<div class='system-message error' style='display:block'>讀取檢閱紀錄失敗：" +
        escapeHtml(error.message) + "</div>";
    } finally {
      if (requestId === latestReviewLoadRequestId) {
        refreshButton.disabled = false;
      }
    }
  }

  examSelect.addEventListener("change", function () {
    return loadRecords();
  });
  classSelect.addEventListener("change", function () {
    return loadRecords();
  });
  refreshButton.addEventListener("click", function () {
    return loadRecords(true);
  });
  await loadRecords();
}

// ==================================================
