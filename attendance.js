/* =========================================================
   小象文教機構｜出缺席管理模組
   每週固定課表、管理員整堂登錄、家長本週摘要
   ========================================================= */
"use strict";

const ATTENDANCE_WEEKLY_SCHEDULE = [
  { day: 1, time: "18:00", className: "國二班", subject: "英文" },
  // 國二數學依上課日分組：週一僅楊子逸，週三為楊子逸、王婷瑜、陳楀橖。
  { day: 1, time: "19:00", className: "國二班", subject: "數學", includeStudentNames: ["楊子逸"] },
  { day: 3, time: "19:00", className: "國二班", subject: "數學", includeStudentNames: ["楊子逸", "王婷瑜", "陳楀橖"] },
  { day: 1, time: "19:00", className: "國一班", subject: "數學" },
  { day: 2, time: "19:00", className: "國一班", subject: "英文" },
  { day: 3, time: "19:00", className: "國一班", subject: "數學" },
  // 暫停週四國文課；保留原始課表設定，日後只需將 enabled 改回 true 或移除此欄位。
  { day: 4, time: "17:30", className: "國二班", subject: "國文", enabled: false },
  { day: 4, time: "19:00", className: "國一班", subject: "國文", enabled: false },
  // 2026/12/10 起恢復國三週四國文課，固定時間調整為 17:30；歷史出席紀錄不受影響。
  { day: 4, time: "17:30", className: "國三班", subject: "國文" },
  // 週五國二數學班不包含週一／週三新增的三位學生。
  { day: 5, time: "17:00", className: "國二班", subject: "數學", excludeStudentNames: ["楊子逸", "王婷瑜", "陳楀橖"] },
  { day: 5, time: "19:00", className: "國三班", subject: "英文" },
  { day: 6, time: "09:00", className: "國一班", subject: "自然" },
  { day: 6, time: "10:00", className: "國三班", subject: "數學" },
  { day: 6, time: "10:30", className: "國二班", subject: "自然" },
  { day: 6, time: "13:30", className: "國三班", subject: "自然" }
];

// 僅顯示啟用中的課程；停用課程仍保留在固定課表中，供日後快速恢復。
function getAttendanceScheduledSessions(day, dateISO) {
  let sessions = ATTENDANCE_WEEKLY_SCHEDULE
    .filter(item => item.day === day && item.enabled !== false)
    .slice();

  // 2026/12/21–12/27 僅本週調整三堂課；不改動固定週課表及其他週次。
  if (dateISO >= "2026-12-21" && dateISO <= "2026-12-27") {
    const movedFromThisWeek = [
      { day: 1, className: "國二班", subject: "英文", time: "18:00" },
      { day: 5, className: "國二班", subject: "數學", time: "17:00" },
      { day: 5, className: "國三班", subject: "英文", time: "19:00" }
    ];
    sessions = sessions.filter(item => !movedFromThisWeek.some(original =>
      original.day === day &&
      original.className === item.className &&
      original.subject === item.subject &&
      original.time === item.time
    ));

    const movedToThisWeek = [
      { date: "2026-12-21", day: 1, time: "17:00", className: "國二班", subject: "數學", excludeStudentNames: ["楊子逸", "王婷瑜", "陳楀橖"] },
      { date: "2026-12-25", day: 5, time: "13:00", className: "國二班", subject: "英文" },
      { date: "2026-12-23", day: 3, time: "19:00", className: "國三班", subject: "英文" }
    ];
    sessions.push(...movedToThisWeek
      .filter(item => item.date === dateISO && item.day === day)
      .map(({ date, ...session }) => session));
  }

  return sessions.sort((a, b) => a.time.localeCompare(b.time));
}

function filterAttendanceStudentsForSession(students, enrolledStudentIds, session) {
  const includedNames = Array.isArray(session.includeStudentNames)
    ? new Set(session.includeStudentNames)
    : null;
  const excludedNames = new Set(session.excludeStudentNames || []);
  return (Array.isArray(students) ? students : []).filter(student =>
    enrolledStudentIds.has(String(student.id)) &&
    (!includedNames || includedNames.has(student.full_name)) &&
    !excludedNames.has(student.full_name)
  );
}

function getAttendanceRosterForSession(session) {
  const cache = attendanceRosterCache;
  const cacheKey = session.className + "|" + session.subject;
  let rosterPromise = cache.get(cacheKey);

  if (!rosterPromise) {
    rosterPromise = (async () => {
      const studentsResult = await db
        .from("students")
        .select("id,student_code,full_name,class_name")
        .eq("class_name", session.className)
        .eq("is_active", true)
        .order("student_code", { ascending: true });
      if (studentsResult.error) return { data: null, error: studentsResult.error };

      const classStudents = studentsResult.data || [];
      if (!classStudents.length) {
        return { data: { students: [], enrolledStudentIds: new Set() }, error: null };
      }

      const subjectResult = await db
        .from("student_subjects")
        .select("student_id")
        .in("student_id", classStudents.map(student => student.id))
        .eq("subject", session.subject)
        .eq("is_active", true);
      if (subjectResult.error) return { data: null, error: subjectResult.error };

      return {
        data: {
          students: classStudents,
          enrolledStudentIds: new Set(
            (subjectResult.data || []).map(item => String(item.student_id))
          )
        },
        error: null
      };
    })();

    cache.set(cacheKey, rosterPromise);
    rosterPromise.then(result => {
      if (result.error && cache.get(cacheKey) === rosterPromise) cache.delete(cacheKey);
    }).catch(() => {
      if (cache.get(cacheKey) === rosterPromise) cache.delete(cacheKey);
    });
  }

  return rosterPromise.then(result => {
    if (result.error) return result;
    return {
      data: filterAttendanceStudentsForSession(
        result.data.students,
        result.data.enrolledStudentIds,
        session
      ),
      error: null
    };
  });
}

let attendanceRosterCache = new Map();
let attendanceSelectedDate = "";
let attendanceSelectedSession = null;
let attendanceLoadedStudents = [];
let attendanceSavedSessionId = "";
let attendanceInitialDraftRows = [];
let attendanceLoadRequestId = 0;
let attendanceCalendarMonth = "";
let attendanceCalendarMarkedDates = new Set();
let attendanceCalendarRequestId = 0;

function normalizeAttendanceDraftRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map(row => ({
      student_id: String(row.student_id == null ? "" : row.student_id),
      status: String(row.status == null ? "" : row.status),
      lateRaw: String(row.lateRaw == null ? "" : row.lateRaw),
      checkin: String(row.checkin == null ? "" : row.checkin)
    }))
    .sort((a, b) => a.student_id.localeCompare(b.student_id));
}

function hasAttendanceDraftChanges(initialRows, currentRows) {
  return JSON.stringify(normalizeAttendanceDraftRows(initialRows)) !==
    JSON.stringify(normalizeAttendanceDraftRows(currentRows));
}

function getAttendanceDraftRows() {
  return Array.from(
    document.querySelectorAll("#attendanceSessionContent [data-attendance-row]"),
    row => ({
      student_id: row.dataset.studentId,
      status: row.querySelector(".attendance-status-select").value,
      lateRaw: row.querySelector(".attendance-late-input").value,
      checkin: row.querySelector(".attendance-checkin-select").value
    })
  );
}

function attendanceHasUnsavedChanges() {
  return hasAttendanceDraftChanges(attendanceInitialDraftRows, getAttendanceDraftRows());
}

function confirmAttendanceDraftDiscard(actionLabel) {
  return !attendanceHasUnsavedChanges() ||
    confirm("目前有尚未儲存的出缺席修改。確定要" + actionLabel + "？未儲存的內容將會遺失。");
}

function attendanceInjectStyles() {
  if (document.getElementById("attendanceFeatureStyles")) return;
  const style = document.createElement("style");
  style.id = "attendanceFeatureStyles";
  style.textContent = [
    ".attendance-day-layout{display:grid;grid-template-columns:minmax(360px,435px) minmax(0,1fr);gap:16px;align-items:stretch;margin-top:0}",
    ".attendance-left-column{display:flex;flex-direction:column;gap:16px;min-width:0}",
    ".attendance-day-layout>.panel,.attendance-left-column>.panel{margin:0;min-width:0;box-sizing:border-box}",
    ".attendance-calendar{width:100%;max-width:435px;margin:0;box-sizing:border-box}",
    ".attendance-session-panel{flex:1;min-height:150px}",
    ".attendance-session-panel h3,.attendance-session-content-panel h3{margin-top:0}",
    ".attendance-session-content-panel{display:block;width:100%;max-width:none;min-width:0;box-sizing:border-box;margin:0}",
    "@media(max-width:760px){.attendance-day-layout{grid-template-columns:minmax(0,1fr);gap:12px}.attendance-left-column{gap:12px}.attendance-calendar{max-width:100%}.attendance-session-content-panel{margin-top:0}}",
    ".attendance-calendar-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}",
    ".attendance-calendar-heading strong{color:#23466b;}",
    ".attendance-calendar-heading button{width:36px;height:34px;min-height:34px;margin:0;padding:0;border:0;border-radius:7px;background:#edf1f5;color:#315d86;}",
    ".attendance-calendar-weekdays,.attendance-calendar-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;text-align:center}",
    ".attendance-calendar-weekdays{margin-bottom:5px;color:#64748b;font-weight:700}",
    ".attendance-calendar-weekdays span{padding:3px 0}",
    ".attendance-calendar-day{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:100%;height:44px;min-height:44px;margin:0;padding:2px;border:1px solid transparent;border-radius:6px;background:#fff;color:#263445;}",
    ".attendance-calendar-day:hover{background:#edf3f9}",
    ".attendance-calendar-day.selected{border-color:#315d86;background:#315d86;color:#fff}",
    ".attendance-calendar-day.has-records:after{content:'';display:block;width:6px;height:6px;border-radius:50%;background:#dc2626}",
    ".attendance-calendar-day.selected.has-records:after{background:#dc2626}",
    ".attendance-calendar-empty{height:44px}",
    ".attendance-calendar-legend{margin:7px 0 0;color:#64748b}",
    ".attendance-calendar-error{margin:8px 0;color:#b32626;}",
    ".attendance-session-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0 12px}",
    "@media(max-width:480px){.attendance-session-grid{grid-template-columns:minmax(0,1fr)}}",
    ".attendance-session-btn{display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:7px;width:100%;min-width:0;padding:8px 10px;border:1px solid #d7e0e9;border-radius:8px;background:#fff;color:#263445;text-align:left;white-space:nowrap}",
    ".attendance-session-btn strong{line-height:1.35;color:#23466b;white-space:nowrap}",
    ".attendance-session-btn span{line-height:1.35;color:#526477;white-space:nowrap}",
    ".attendance-session-btn:hover,.attendance-session-btn:focus-visible,.attendance-session-btn.active{border:2px solid #315d86;background:#315d86;color:#fff}",
    ".attendance-session-btn:hover strong,.attendance-session-btn:hover span,.attendance-session-btn:focus-visible strong,.attendance-session-btn:focus-visible span,.attendance-session-btn.active strong,.attendance-session-btn.active span{color:#fff}",
    ".attendance-session-btn:disabled{opacity:.6;cursor:not-allowed}",
    ".attendance-record-table{width:100%;min-width:0;max-width:100%;table-layout:fixed}",
    "@media(max-width:600px){.attendance-record-table-wrap{overflow-x:visible;width:100%;max-width:100%}.attendance-record-table{display:block;width:100%;max-width:100%;min-width:0;table-layout:auto}.attendance-record-table thead{display:none}.attendance-record-table tbody{display:block;width:100%}.attendance-record-table tbody tr{display:block;width:100%;box-sizing:border-box;margin:0 0 12px;padding:8px 10px;border:1px solid #dce4ec;border-radius:9px;background:#fff}.attendance-record-table tbody td,.attendance-record-table tbody td:nth-child(n){display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-width:0;max-width:100%;box-sizing:border-box;padding:6px 0;border:0;line-height:1.35;text-align:left}.attendance-record-table tbody td::before{content:attr(data-label);flex:0 0 34%;min-width:0;color:#53677b;font-weight:700}.attendance-record-table tbody td:nth-child(1),.attendance-record-table tbody td:nth-child(2){}.attendance-record-table tbody td:nth-child(2) strong{font-weight:700}.attendance-record-table select,.attendance-record-table input,.attendance-record-table .attendance-status-select,.attendance-record-table .attendance-late-input,.attendance-record-table .attendance-checkin-select{flex:0 1 62%;width:62%;min-width:0;max-width:62%;height:40px;min-height:40px;max-height:40px;box-sizing:border-box}.attendance-record-table .attendance-late-input{text-align:center}.attendance-record-table tbody td+td{border-top:1px solid #f0f3f6}}",
    "@media(max-width:600px){.attendance-record-table .attendance-status-select{flex:0 1 34%;width:34%;max-width:34%}}",
    ".attendance-record-table th:nth-child(1),.attendance-record-table td:nth-child(1){width:16%}",
    ".attendance-record-table th:nth-child(2),.attendance-record-table td:nth-child(2){width:19%}",
    ".attendance-record-table th:nth-child(3),.attendance-record-table td:nth-child(3){width:20%}",
    ".attendance-record-table th:nth-child(4),.attendance-record-table td:nth-child(4){width:22.5%}",
    ".attendance-record-table th:nth-child(5),.attendance-record-table td:nth-child(5){width:22.5%}",
    ".attendance-record-table .attendance-status-select,.attendance-record-table .attendance-late-input,.attendance-record-table .attendance-checkin-select{width:100%;min-width:0;max-width:100px;padding:3px}",
    ".attendance-clear-session:disabled{opacity:.55;cursor:not-allowed}",
    ".attendance-clear-session{border:1px solid #d7a0a0;background:#fff;color:#b32626}",
    ".attendance-record-table th,.attendance-record-table td{padding:5px 8px;line-height:1.3;vertical-align:middle}",
    ".attendance-record-table select,.attendance-record-table input{width:100%;min-width:0;max-width:100px;height:40px;min-height:40px;max-height:40px;box-sizing:border-box;padding:3px 6px;border:1px solid #ccd4df;border-radius:7px;background:#fff;line-height:1.3}",
    ".attendance-record-table .attendance-status-select{border-radius:8px;overflow:hidden}",
    ".attendance-record-table .attendance-late-input{width:100%;min-width:0;max-width:100px;height:40px;min-height:40px;max-height:40px;box-sizing:border-box;text-align:center;}",
    ".attendance-record-table .attendance-checkin-select{width:100%;min-width:0;max-width:100px;height:40px;min-height:40px;max-height:40px;box-sizing:border-box;}",
    ".attendance-record-table .attendance-status-select,.attendance-record-table .attendance-checkin-select{text-align:center;text-align-last:center;-webkit-text-align-last:center;}",
    ".attendance-record-table .attendance-status-select.is-leave{color:#dc2626;font-weight:600}",
    ".attendance-record-table .attendance-late-input.has-late-value{color:#d32626;font-weight:600;font-style:normal}",
    ".attendance-record-table .attendance-checkin-select.is-unchecked{color:#d32626;font-weight:800}",
    ".attendance-record-table tbody td{padding:2px 8px;line-height:1.2;vertical-align:middle}",
    ".attendance-record-table tbody td:nth-child(2) strong{font-weight:400}",
    ".attendance-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}",
    ".attendance-actions button{width:auto;min-height:36px;margin:0;padding:6px 12px;line-height:1.3}",
    ".attendance-status-message{margin:12px 0;padding:11px 13px;border-radius:8px;background:#edf4fa;color:#315d86}",
    ".attendance-status-message.error{background:#fde8e8;color:#a32626}",
    ".attendance-status-message.success{background:#e3f5e9;color:#20683d}",
    ".attendance-parent-summary{display:flex;flex-direction:column;gap:5px;margin:0 0 15px;padding:10px 12px;border-radius:9px;background:#f5f7fa;line-height:1.55}",
    ".attendance-parent-summary .attendance-alert{color:#bd3030;font-weight:800}",
    "@media(max-width:600px){.attendance-session-grid{grid-template-columns:1fr}.attendance-session-btn{padding:12px}.attendance-parent-summary{}}",
    ".attendance-weekly-overview{margin:0 0 var(--admin-panel-gap)}",
    ".attendance-weekly-overview h3{margin:0 0 24px;color:#23466b}",
    ".attendance-weekly-filters{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:12px}",
    ".attendance-weekly-filter{flex:1 1 220px;min-width:0}",
    ".attendance-weekly-filter label{margin:0 0 6px;font-weight:700}",
    ".attendance-weekly-filter select{width:100%;height:40px;min-height:40px;box-sizing:border-box;border-radius:7px}",
    ".attendance-weekly-filter input,.attendance-weekly-filter select{width:100%;height:40px;min-height:40px;box-sizing:border-box;border:1px solid #ccd4df;border-radius:7px;padding:6px 9px;font:inherit}",
    ".attendance-weekly-date-range-control{position:relative;width:100%}",
    ".attendance-weekly-date-range-control input{width:100%;height:40px;min-height:40px;padding:0 42px 0 11px;border:1px solid #ccd4df;border-radius:7px;background:#fff;color:#263445;cursor:pointer;}",
    ".attendance-weekly-date-range-control>button{position:absolute;right:2px;top:2px;width:36px;height:36px;min-height:36px;margin:0;padding:0;border:0;border-radius:6px;background:#edf1f5;color:#315d86;}",
    ".attendance-weekly-date-calendar{width:100%;max-width:400px;margin:6px 0 10px;padding:10px;border:1px solid #d7e0e9;border-radius:9px;background:#fff;box-sizing:border-box;position:relative;z-index:5}",
    ".attendance-weekly-date-calendar .attendance-calendar-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}",
    ".attendance-weekly-date-calendar button.attendance-calendar-day{appearance:none;-webkit-appearance:none;border-radius:6px;min-width:0;width:100%;min-height:44px;margin:0;padding:0}",
    ".attendance-weekly-date-calendar .attendance-calendar-day.in-range{background:#e7eff8;color:#23466b}",
    ".attendance-weekly-student{border:0;border-bottom:1px solid #e7edf3;border-radius:0;margin:0;overflow:visible;background:transparent}",
    ".attendance-weekly-student.has-alert{border-color:#e7edf3}",
    ".attendance-weekly-student summary,.attendance-weekly-student .attendance-weekly-student-static-row{display:flex;flex-direction:row;align-items:center;flex-wrap:wrap;column-gap:24px;row-gap:8px;padding:8px 10px;list-style:none;line-height:1.35;min-height:44px;border:0;border-radius:0}",
    ".attendance-weekly-student summary{cursor:pointer}",
    ".attendance-weekly-student summary::-webkit-details-marker{display:none}",
    ".attendance-weekly-student-name{font-weight:400;color:#33485d;line-height:1.35}",
    ".attendance-weekly-student-summary{display:flex;align-items:center;flex-wrap:wrap;column-gap:24px;row-gap:8px;font-weight:400;line-height:1.35;color:#4b5d70}",
    ".attendance-weekly-stat{white-space:nowrap}",
    ".attendance-weekly-stat strong{font-weight:600;color:#263445}" +
    ".attendance-weekly-stat strong.is-alert{color:#c62828}",
    ".attendance-weekly-alert{color:#c62828;font-weight:600}",
    ".attendance-weekly-details{padding:0 10px 10px}",
    ".attendance-weekly-detail-table{width:100%;min-width:560px;table-layout:fixed;border-collapse:collapse}",
    ".attendance-weekly-detail-table th,.attendance-weekly-detail-table td{padding:7px 8px;text-align:left;border-bottom:1px solid #e7edf3;}",
    ".attendance-weekly-detail-table th{background:#f5f7fa;color:#526477}",
    "@media(max-width:600px){.attendance-weekly-detail-table th,.attendance-weekly-detail-table td{padding:8px 10px;}.attendance-weekly-student summary,.attendance-weekly-student .attendance-weekly-student-static-row{padding:8px 10px;column-gap:14px;row-gap:7px}.attendance-weekly-student-name{}.attendance-weekly-student-summary{column-gap:14px;row-gap:7px}.attendance-weekly-date-calendar{max-width:100%}}",
  ].join("");
  document.head.appendChild(style);
}

function attendanceCalendarMonthRange(monthISO) {
  const parts = monthISO.split("-").map(Number);
  const year = parts[0], month = parts[1];
  const first = year + "-" + String(month).padStart(2, "0") + "-01";
  const lastDay = new Date(year, month, 0).getDate();
  const last = year + "-" + String(month).padStart(2, "0") + "-" + String(lastDay).padStart(2, "0");
  return { year: year, month: month, first: first, last: last, lastDay: lastDay };
}

function renderAttendanceCalendar(errorText) {
  const calendar = $("attendanceCalendar");
  if (!calendar) return;
  const range = attendanceCalendarMonthRange(attendanceCalendarMonth);
  const firstWeekday = new Date(range.year, range.month - 1, 1).getDay();
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  let cells = "";
  for (let i = 0; i < firstWeekday; i++) cells += "<span class='attendance-calendar-empty'></span>";
  for (let day = 1; day <= range.lastDay; day++) {
    const dateISO = range.year + "-" + String(range.month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const selected = dateISO === attendanceSelectedDate ? " selected" : "";
    const marked = attendanceCalendarMarkedDates.has(dateISO) ? " has-records" : "";
    cells += "<button type='button' class='attendance-calendar-day" + selected + marked +
      "' data-attendance-calendar-date='" + dateISO + "' aria-label='" + dateISO +
      (marked ? "，已有出缺席紀錄" : "") + "'><span>" + day + "</span></button>";
  }
  calendar.innerHTML =
    "<div class='attendance-calendar-heading'>" +
      "<button type='button' data-attendance-calendar-month='-1' aria-label='上一個月'>‹</button>" +
      "<strong>" + range.year + " 年 " + range.month + " 月</strong>" +
      "<button type='button' data-attendance-calendar-month='1' aria-label='下一個月'>›</button>" +
    "</div>" +
    "<div class='attendance-calendar-weekdays'>" + weekdays.map(day => "<span>" + day + "</span>").join("") + "</div>" +
    "<div class='attendance-calendar-days'>" + cells + "</div>" +
    "<p class='attendance-calendar-legend admin-feature-note'>紅點表示當日已有出缺席紀錄</p>" +
    (errorText ? "<p class='attendance-calendar-error'>" + escapeHtml(errorText) + "</p>" : "");

  calendar.querySelectorAll("[data-attendance-calendar-date]").forEach(button => {
    button.addEventListener("click", function () {
      if (blockAttendanceNavigationDuringSave()) return;
      if (!confirmAttendanceDraftDiscard("切換日期")) return;
      attendanceSelectedDate = this.dataset.attendanceCalendarDate;
      attendanceSelectedSession = null;
      attendanceLoadedStudents = [];
      attendanceSavedSessionId = "";
      attendanceInitialDraftRows = [];
      const dateInput = $("attendanceDate");
      if (dateInput) dateInput.value = attendanceSelectedDate;
      renderAttendanceManagement();
    });
  });
  calendar.querySelectorAll("[data-attendance-calendar-month]").forEach(button => {
    button.addEventListener("click", function () {
      const next = new Date(range.year, range.month - 1 + Number(this.dataset.attendanceCalendarMonth), 1);
      attendanceCalendarMonth = next.getFullYear() + "-" + String(next.getMonth() + 1).padStart(2, "0");
      attendanceCalendarMarkedDates = new Set();
      renderAttendanceCalendar();
      loadAttendanceCalendarMarks();
    });
  });
}

async function loadAttendanceCalendarMarks() {
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  const requestId = ++attendanceCalendarRequestId;
  const range = attendanceCalendarMonthRange(attendanceCalendarMonth);
  // 管理員可讀取課堂及其出缺席紀錄；透過 FK 巢狀查詢一次取得有紀錄的日期，
  // 避免先查課堂、再依 session IDs 查紀錄的連續兩次網路往返。
  const sessionsResult = await db.from("attendance_sessions")
    .select("id,session_date,attendance_records(id)")
    .gte("session_date", range.first)
    .lte("session_date", range.last);
  if (requestId !== attendanceCalendarRequestId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  if (sessionsResult.error) {
    renderAttendanceCalendar("日期紀錄讀取失敗：" + sessionsResult.error.message);
    return;
  }
  const sessions = sessionsResult.data || [];
  attendanceCalendarMarkedDates = new Set(
    sessions.filter(item => Array.isArray(item.attendance_records) && item.attendance_records.length > 0)
      .map(item => item.session_date)
  );
  renderAttendanceCalendar();
}


// =========================================================
// 管理員：自訂日期範圍的班級遲到／未帶卡統計
// =========================================================
let attendanceWeeklyOverviewRequestId = 0;
let attendanceWeeklyOverviewStart = "";
let attendanceWeeklyOverviewEnd = "";
let attendanceWeeklyOverviewClass = "";
let attendanceWeeklyOverviewCalendarMonth = new Date();
let attendanceWeeklyOverviewCalendarOpen = false;
let attendanceWeeklyOverviewCalendarSelectingEnd = false;


function updateAttendanceOverviewDateRangeDisplay() {
  const display = document.getElementById("attendanceWeeklyDateRangeDisplay");
  if (!display) return;
  display.value = attendanceWeeklyOverviewStart && attendanceWeeklyOverviewEnd
    ? formatDateInputDisplay(attendanceWeeklyOverviewStart) + " ～ " + formatDateInputDisplay(attendanceWeeklyOverviewEnd)
    : attendanceWeeklyOverviewStart
      ? formatDateInputDisplay(attendanceWeeklyOverviewStart) + " ～ 請選擇結束日期"
      : "請選擇開始日期與結束日期";
}

function renderAttendanceOverviewDateCalendar() {
  const panel = document.getElementById("attendanceWeeklyDateCalendar");
  if (!panel) return;
  panel.innerHTML = buildDateRangeCalendarHtml({
    year: attendanceWeeklyOverviewCalendarMonth.getFullYear(),
    monthIndex: attendanceWeeklyOverviewCalendarMonth.getMonth(),
    startDate: attendanceWeeklyOverviewStart,
    endDate: attendanceWeeklyOverviewEnd,
    selectingEnd: attendanceWeeklyOverviewCalendarSelectingEnd,
    navAttribute: "data-attendance-range-nav",
    dateAttribute: "data-attendance-range-date"
  });
  panel.hidden = !attendanceWeeklyOverviewCalendarOpen;
}

function openAttendanceOverviewDateCalendar() {
  attendanceWeeklyOverviewCalendarOpen = true;
  const date = attendanceWeeklyOverviewStart || getTaiwanDateISO();
  const parts = date.split("-").map(Number);
  attendanceWeeklyOverviewCalendarMonth = new Date(parts[0], parts[1] - 1, 1);
  attendanceWeeklyOverviewCalendarSelectingEnd = Boolean(attendanceWeeklyOverviewStart && !attendanceWeeklyOverviewEnd);
  renderAttendanceOverviewDateCalendar();
}

const ATTENDANCE_OVERVIEW_CALENDAR_BOUND_HOSTS = new WeakSet();

function handleAttendanceOverviewCalendarClick(event) {
  const trigger = event.target.closest("#attendanceWeeklyDateRangeDisplay, #attendanceWeeklyDateCalendarTrigger");
  if (trigger) {
    event.preventDefault();
    event.stopPropagation();
    openAttendanceOverviewDateCalendar();
    return;
  }
  const panel = event.target.closest("#attendanceWeeklyDateCalendar");
  if (!panel) return;
  // 保留兩段式日期選擇：開始日期 render 後，避免 detached target 觸發外部點擊關閉。
  event.stopPropagation();
  const nav = event.target.closest("[data-attendance-range-nav]");
  const day = event.target.closest("[data-attendance-range-date]");
  if (nav) {
    event.preventDefault();
    attendanceWeeklyOverviewCalendarMonth.setMonth(
      attendanceWeeklyOverviewCalendarMonth.getMonth() + Number(nav.dataset.attendanceRangeNav)
    );
    renderAttendanceOverviewDateCalendar();
    return;
  }
  if (!day) return;
  event.preventDefault();
  const selectedDate = day.dataset.attendanceRangeDate;
  if (!attendanceWeeklyOverviewCalendarSelectingEnd) {
    attendanceWeeklyOverviewStart = selectedDate;
    attendanceWeeklyOverviewEnd = "";
    attendanceWeeklyOverviewCalendarSelectingEnd = true;
    const parts = selectedDate.split("-").map(Number);
    attendanceWeeklyOverviewCalendarMonth = new Date(parts[0], parts[1] - 1, 1);
  } else if (selectedDate < attendanceWeeklyOverviewStart) {
    attendanceWeeklyOverviewStart = selectedDate;
    attendanceWeeklyOverviewEnd = "";
  } else {
    attendanceWeeklyOverviewEnd = selectedDate;
    attendanceWeeklyOverviewCalendarSelectingEnd = false;
    attendanceWeeklyOverviewCalendarOpen = false;
  }
  updateAttendanceOverviewDateRangeDisplay();
  renderAttendanceOverviewDateCalendar();
  if (attendanceWeeklyOverviewStart && attendanceWeeklyOverviewEnd) loadAttendanceWeeklyOverview();
}

const ATTENDANCE_OVERVIEW_CALENDAR_OUTSIDE_CLICK_BOUND = (() => {
  document.addEventListener("click", event => {
    if (!attendanceWeeklyOverviewCalendarOpen) return;
    if (event.target.closest("#attendanceWeeklyDateCalendar, #attendanceWeeklyDateRangeDisplay, #attendanceWeeklyDateCalendarTrigger")) return;
    attendanceWeeklyOverviewCalendarOpen = false;
    renderAttendanceOverviewDateCalendar();
  });
  return true;
})();

function attendanceWeeklyOverviewGetWeek(dateISO) {
  const d = new Date(dateISO + "T00:00:00Z");
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (day === 0 ? -6 : 1 - day));
  const start = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return { start, end: d.toISOString().slice(0, 10) };
}

function summarizeAttendanceRangeByStudent(students, sessions, records) {
  const sessionsById = new Map((sessions || []).map(session => [String(session.id), session]));
  const recordsByStudent = new Map();
  (records || []).forEach(record => {
    const session = sessionsById.get(String(record.session_id));
    if (!session) return;
    const studentId = String(record.student_id);
    if (!recordsByStudent.has(studentId)) recordsByStudent.set(studentId, []);
    recordsByStudent.get(studentId).push({ ...record, session });
  });
  return (students || []).map(student => {
    const studentRecords = (recordsByStudent.get(String(student.id)) || []).sort((a, b) =>
      String(a.session.session_date).localeCompare(String(b.session.session_date)) ||
      String(a.session.start_time || "").localeCompare(String(b.session.start_time || ""))
    );
    const normalRecords = studentRecords.filter(record => record.attendance_status === "normal");
    return {
      student,
      studentRecords,
      lateTotal: normalRecords.reduce((sum, record) => sum + Math.max(0, Number(record.late_minutes) || 0), 0),
      uncheckedCount: normalRecords.filter(record => record.checkin_status === "not_checked_in").length,
      leaveCount: studentRecords.filter(record => record.attendance_status === "leave" || record.attendance_status === "absent").length,
      checkedInSummary: normalRecords.length > 0 && normalRecords.every(record => record.checkin_status === "checked_in") ? "已打卡" : "—"
    };
  });
}

function isAttendanceExceptionRecord(record) {
  if (!record) return false;
  if (record.attendance_status === "leave" || record.attendance_status === "absent") return true;
  if (record.attendance_status !== "normal") return false;
  return Math.max(0, Number(record.late_minutes) || 0) > 0 ||
    record.checkin_status === "not_checked_in";
}

function renderAttendanceWeeklyOverview() {
  const host = document.getElementById("attendanceWeeklyOverview");
  if (!host) return;
  const currentWeek = attendanceWeeklyOverviewGetWeek(getTaiwanDateISO());
  if (!attendanceWeeklyOverviewStart) attendanceWeeklyOverviewStart = currentWeek.start;
  if (!attendanceWeeklyOverviewEnd) attendanceWeeklyOverviewEnd = currentWeek.end;
  host.innerHTML =
    "<div class='attendance-weekly-overview'>" +
      "<h3>遲到／未帶卡統計</h3>" +
      "<div class='attendance-weekly-filters'>" +
        "<div class='attendance-weekly-filter attendance-weekly-date-filter'><label for='attendanceWeeklyDateRangeDisplay'>日期區間</label>" +
          "<div class='attendance-weekly-date-range-control'>" +
            "<input id='attendanceWeeklyDateRangeDisplay' type='text' readonly aria-label='選擇統計開始與結束日期' placeholder='請選擇日期區間'>" +
            "<button type='button' id='attendanceWeeklyDateCalendarTrigger' aria-label='開啟日期日曆'>▦</button>" +
            "<div id='attendanceWeeklyDateCalendar' class='attendance-calendar attendance-weekly-date-calendar' hidden></div>" +
          "</div></div>" +
        "<div class='attendance-weekly-filter'><label for='attendanceWeeklyClassSelect'>選擇班級</label>" +
          "<select id='attendanceWeeklyClassSelect'><option value=''>請選擇班級</option>" +
            classOrder.map(name => "<option value='" + escapeHtml(name) + "' " + (name === attendanceWeeklyOverviewClass ? "selected" : "") + ">" + escapeHtml(name) + "</option>").join("") +
          "</select></div>" +
      "</div>" +
      "<div id='attendanceWeeklyOverviewResults'><div class='empty'>請選擇日期範圍及班級，查看全班統計。</div></div>" +
    "</div>";
  updateAttendanceOverviewDateRangeDisplay();
  renderAttendanceOverviewDateCalendar();
  if (!ATTENDANCE_OVERVIEW_CALENDAR_BOUND_HOSTS.has(host)) {
    host.addEventListener("click", handleAttendanceOverviewCalendarClick);
    ATTENDANCE_OVERVIEW_CALENDAR_BOUND_HOSTS.add(host);
  }
  document.getElementById("attendanceWeeklyClassSelect").addEventListener("change", function () {
    attendanceWeeklyOverviewClass = this.value;
    loadAttendanceWeeklyOverview();
  });
  if (attendanceWeeklyOverviewClass) loadAttendanceWeeklyOverview();
}

async function loadAttendanceWeeklyOverview() {
  const host = document.getElementById("attendanceWeeklyOverviewResults");
  if (!host) return;
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  const requestId = ++attendanceWeeklyOverviewRequestId;
  const startDate = attendanceWeeklyOverviewStart;
  const endDate = attendanceWeeklyOverviewEnd;
  const className = attendanceWeeklyOverviewClass;
  if (!className) {
    host.innerHTML = "<div class='empty'>請先選擇班級，查看該班學生遲到及未帶卡統計。</div>";
    return;
  }
  if (!startDate || !endDate || startDate > endDate) {
    host.innerHTML = "<div class='attendance-status-message error'>請確認開始日期及結束日期，且開始日期不可晚於結束日期。</div>";
    return;
  }
  host.innerHTML = "<div class='empty'>正在載入日期範圍內的全班紀錄……</div>";
  // 使用共用分頁讀取，避免長日期區間超過 PostgREST 單次回傳筆數上限而漏算。
  const [studentsResult, sessionsResult] = await Promise.all([
    fetchAllRows(() => db.from("students").select("id,student_code,full_name,class_name").eq("class_name", className).eq("is_active", true).order("student_code", { ascending: true })),
    fetchAllRows(() => db.from("attendance_sessions").select("id,session_date,class_name,subject,start_time").eq("class_name", className).gte("session_date", startDate).lte("session_date", endDate).order("session_date", { ascending: true }).order("start_time", { ascending: true }))
  ]);
  if (requestId !== attendanceWeeklyOverviewRequestId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  if (studentsResult.error || sessionsResult.error) {
    host.innerHTML = "<div class='attendance-status-message error'>讀取班級出缺席統計失敗：" + escapeHtml((studentsResult.error || sessionsResult.error).message) + "</div>";
    return;
  }
  const students = studentsResult.data || [];
  const sessions = sessionsResult.data || [];
  let records = [];
  if (sessions.length) {
    const recordsResult = await fetchAllRows(() => db.from("attendance_records").select("session_id,student_id,attendance_status,late_minutes,checkin_status").in("session_id", sessions.map(item => item.id)));
    if (requestId !== attendanceWeeklyOverviewRequestId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (recordsResult.error) {
      host.innerHTML = "<div class='attendance-status-message error'>讀取學生遲到／未帶卡紀錄失敗：" + escapeHtml(recordsResult.error.message) + "</div>";
      return;
    }
    records = recordsResult.data || [];
  }
  const summaries = summarizeAttendanceRangeByStudent(students, sessions, records);
  const cards = summaries.map(summary => {
    const studentRecords = summary.studentRecords;
    const exceptionRecords = studentRecords.filter(isAttendanceExceptionRecord);
    const detailRows = exceptionRecords.map(record => {
      const status = record.attendance_status === "leave" || record.attendance_status === "absent" ? "請假" : "出席";
      const late = record.attendance_status === "normal" && Number(record.late_minutes || 0) > 0
        ? "<strong class='attendance-weekly-alert'>" + Number(record.late_minutes) + "</strong> 分鐘" : "0 分鐘";
      const checkin = record.attendance_status !== "normal" ? "—" : record.checkin_status === "not_checked_in"
        ? "<strong class='attendance-weekly-alert'>未帶卡</strong>" : record.checkin_status === "checked_in" ? "已打卡" : "—";
      return "<tr><td>" + escapeHtml(formatDate(record.session.session_date)) + "</td><td>" + escapeHtml(record.session.subject) + "</td><td>" + status + "</td><td>" + late + "</td><td>" + checkin + "</td></tr>";
    }).join("");
    const hasAlert = summary.lateTotal > 0 || summary.uncheckedCount > 0 || summary.leaveCount > 0;
    const summaryContent =
      "<span class='attendance-weekly-student-name'>" + escapeHtml(summary.student.student_code) + "　" + escapeHtml(summary.student.full_name) + "</span>" +
      "<span class='attendance-weekly-student-summary'>" +
        "<span class='attendance-weekly-stat'>遲到 <strong" + (summary.lateTotal > 0 ? " class='is-alert'" : "") + ">" + summary.lateTotal + "</strong> 分鐘</span>" +
        "<span class='attendance-weekly-stat'>請假 <strong" + (summary.leaveCount > 0 ? " class='is-alert'" : "") + ">" + summary.leaveCount + "</strong> 次</span>" +
        "<span class='attendance-weekly-stat'>未帶卡 <strong" + (summary.uncheckedCount > 0 ? " class='is-alert'" : "") + ">" + summary.uncheckedCount + "</strong> 次</span>" +
      "</span>";
    if (!exceptionRecords.length) {
      return "<div class='attendance-weekly-student" + (hasAlert ? " has-alert" : "") + "'><div class='attendance-weekly-student-static-row'>" + summaryContent + "</div></div>";
    }
    return "<details class='attendance-weekly-student" + (hasAlert ? " has-alert" : "") + "'>" +
      "<summary>" + summaryContent + "</summary>" +
      "<div class='attendance-weekly-details'>" +
        "<div class='table-wrap'><table class='attendance-weekly-detail-table'><colgroup><col style='width:26%'><col style='width:18.5%'><col style='width:18.5%'><col style='width:18.5%'><col style='width:18.5%'></colgroup><thead><tr><th>日期</th><th>科目</th><th>出勤</th><th>遲到</th><th>打卡</th></tr></thead><tbody>" + detailRows + "</tbody></table></div>" +
      "</div></details>";
  }).join("");
  host.innerHTML =
    (summaries.length ? cards : "<div class='empty'>此班目前沒有啟用中的學生。</div>");
}

// 在原有出缺席管理頁面上方加入週次／班級篩選與學生個別週摘要。

function renderAttendanceManagement() {
  attendanceInjectStyles();
  const content = $("adminContent");
  if (!content) return;

  // 重新繪製頁面時作廢舊請求，但保留目前日期與選取課堂，供切換頁籤返回時恢復。
  attendanceLoadRequestId++;

  if (!attendanceSelectedDate) attendanceSelectedDate = getTaiwanDateISO();

  const date = new Date(attendanceSelectedDate + "T00:00:00");
  const day = date.getDay();
  const sessions = getAttendanceScheduledSessions(day, attendanceSelectedDate);
  // 預載當日課程的班級／科目名單；每次重新繪製日期頁面時重建快取。
  attendanceRosterCache = new Map();
  sessions.forEach(session => getAttendanceRosterForSession(session).catch(() => {}));
  if (attendanceSelectedSession) {
    attendanceSelectedSession = sessions.find(item =>
      item.className === attendanceSelectedSession.className &&
      item.subject === attendanceSelectedSession.subject &&
      item.time === attendanceSelectedSession.time
    ) || null;
  }
  attendanceLoadedStudents = [];
  attendanceSavedSessionId = "";
  attendanceInitialDraftRows = [];

  content.innerHTML =
    "<h2 class='section-title'>出缺席管理</h2>" +
    
    "<div id='attendanceWeeklyOverview' class='panel attendance-weekly-overview'></div>" +
    "<div class='attendance-day-layout'>" +
      "<div class='attendance-left-column'>" +
        "<div id='attendanceCalendar' class='panel attendance-calendar' aria-label='出缺席登錄日期日曆'></div>" +
        "<div class='panel attendance-session-panel'>" +
          "<h3>當日課程</h3>" +
          (sessions.length
            ? "<div class='attendance-session-grid'>" + sessions.map((item, index) =>
                "<button type='button' class='attendance-session-btn" + (attendanceSelectedSession && attendanceSelectedSession.className === item.className && attendanceSelectedSession.subject === item.subject && attendanceSelectedSession.time === item.time ? " active" : "") + "' data-attendance-session='" + index + "'>" +
                  "<strong>" + escapeHtml(item.time) + "　" + escapeHtml(item.className) + "</strong>" +
                  "<span>" + escapeHtml(item.subject) + "</span>" +
                "</button>"
              ).join("") + "</div>"
            : "<div class='empty'>當日沒有排定課程。</div>") +
        "</div>" +
      "</div>" +
      "<div class='panel attendance-session-content-panel' id='attendanceSessionContent'>" +
        "<h3>課程學生出缺席登記</h3>" +
        (attendanceSelectedSession ? "<div class='empty'>正在恢復課堂學生名單……</div>" : "<div class='empty'>請選擇左側當日課程，載入學生名單。</div>") +
      "</div>" +
    "</div>";

  if (!attendanceCalendarMonth) attendanceCalendarMonth = attendanceSelectedDate.slice(0, 7);
  renderAttendanceWeeklyOverview();
  renderAttendanceCalendar();
  loadAttendanceCalendarMarks();


  content.querySelectorAll("[data-attendance-session]").forEach(button => {
    button.addEventListener("click", async function () {
      if (blockAttendanceNavigationDuringSave()) return;
      if (!confirmAttendanceDraftDiscard("切換課堂")) return;
      const index = Number(this.dataset.attendanceSession);
      attendanceSelectedSession = sessions[index];
      content.querySelectorAll(".attendance-session-btn").forEach(item => item.classList.remove("active"));
      this.classList.add("active");
      await loadAttendanceSessionStudents();
    });
  });

  // 返回出缺席頁時，若原本已有選取課堂，自動重新載入學生名單及資料庫紀錄。
  if (attendanceSelectedSession) loadAttendanceSessionStudents();
}

async function loadAttendanceSessionStudents() {
  const panel = $("attendanceSessionContent");
  if (!panel || !attendanceSelectedSession) return;

  // 避免快速切換課堂時，較慢的舊請求覆蓋最新畫面。
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  const requestId = ++attendanceLoadRequestId;
  const selectedDate = attendanceSelectedDate;
  const selectedSession = { ...attendanceSelectedSession };

  panel.innerHTML = "<div class='empty'>正在載入學生名單及既有紀錄……</div>";
  attendanceSavedSessionId = "";
  attendanceInitialDraftRows = [];

  // 名單已在課程清單顯示時背景預載；課堂紀錄與名單結果平行等待。
  const [sessionLookup, rosterResult] = await Promise.all([
    db
      .from("attendance_sessions")
      .select("id")
      .eq("session_date", selectedDate)
      .eq("class_name", selectedSession.className)
      .eq("subject", selectedSession.subject)
      .eq("start_time", selectedSession.dbTime || selectedSession.time)
      .maybeSingle(),
    getAttendanceRosterForSession(selectedSession)
  ]);

  if (requestId !== attendanceLoadRequestId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  if (sessionLookup.error) {
    panel.innerHTML = "<div class='attendance-status-message error'>讀取課堂資料失敗：" +
      escapeHtml(sessionLookup.error.message) + "</div>";
    return;
  }
  if (rosterResult.error) {
    panel.innerHTML = "<div class='attendance-status-message error'>讀取學生名單／修課科目失敗：" +
      escapeHtml(rosterResult.error.message) + "</div>";
    return;
  }

  const savedSessionId = sessionLookup.data ? sessionLookup.data.id : "";
  attendanceSavedSessionId = savedSessionId;
  attendanceLoadedStudents = rosterResult.data || [];

  let existingRecords = [];
  if (savedSessionId) {
    const recordsResult = await db
      .from("attendance_records")
      .select("id,student_id,attendance_status,late_minutes,checkin_status")
      .eq("session_id", savedSessionId);
    if (requestId !== attendanceLoadRequestId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (recordsResult.error) {
      panel.innerHTML = "<div class='attendance-status-message error'>讀取既有出缺席紀錄失敗：" +
        escapeHtml(recordsResult.error.message) + "</div>";
      return;
    }
    existingRecords = recordsResult.data || [];
  }

  const recordsByStudent = new Map(existingRecords.map(item => [String(item.student_id), item]));
  const rows = attendanceLoadedStudents.map(student => {
    const record = recordsByStudent.get(String(student.id)) || {};
    const status = record.attendance_status === "absent" ? "leave" : (record.attendance_status || "normal");
    const checkin = record.checkin_status || "";
    const inactiveCheckin = status !== "normal" ? "disabled" : "";
    return "<tr data-attendance-row data-student-id='" + escapeHtml(student.id) + "'>" +
      "<td data-label='學生編號'>" + escapeHtml(student.student_code) + "</td>" +
      "<td data-label='學生姓名'><strong>" + escapeHtml(student.full_name) + "</strong></td>" +
      "<td data-label='出缺席'><select class='attendance-status-select' aria-label='出席狀態'>" +
        "<option value='normal' " + (status === "normal" ? "selected" : "") + ">出席</option>" +
        "<option value='leave' " + (status === "leave" ? "selected" : "") + ">請假</option>" +
      "</select></td>" +
      "<td data-label='遲到分鐘'><input class='attendance-late-input' type='number' min='0' step='1' value='" +
        (status === "normal" ? escapeHtml(record.late_minutes == null ? 0 : record.late_minutes) : "0") +
        "' aria-label='遲到分鐘' " + (status !== "normal" ? "disabled" : "") + "></td>" +
      "<td data-label='打卡狀態'><select class='attendance-checkin-select' aria-label='打卡狀態' " + inactiveCheckin + ">" +
        "<option value=''>請選擇</option>" +
        "<option value='checked_in' " + (checkin === "checked_in" ? "selected" : "") + ">打卡</option>" +
        "<option value='not_checked_in' " + (checkin === "not_checked_in" ? "selected" : "") + ">未帶卡</option>" +
      "</select></td>" +
    "</tr>";
  }).join("");

  panel.innerHTML =
    "<h3>課程學生出缺席登記</h3>" +
    "<h3>" + escapeHtml(formatDate(attendanceSelectedDate)) + "　" +
      escapeHtml(attendanceSelectedSession.time) + "　" +
      escapeHtml(attendanceSelectedSession.className) + "　" +
      escapeHtml(attendanceSelectedSession.subject) + "</h3>" +
    (attendanceSavedSessionId
      ? "<p class='muted admin-feature-note'>已找到本堂既有紀錄；儲存時會更新原紀錄，不會重複新增。</p>"
      : "<p class='muted admin-feature-note'>這堂課尚未儲存紀錄，完成登錄後可一次儲存全班。</p>") +
    (attendanceLoadedStudents.length
      ? "<div class='table-wrap attendance-record-table-wrap'><table class='attendance-record-table'>" +
          "<thead><tr><th>學生編號</th><th>學生姓名</th><th>出缺席</th><th>遲到分鐘</th><th>打卡狀態</th></tr></thead>" +
          "<tbody>" + rows + "</tbody></table></div>" +
        "<div class='attendance-actions'>" +
          "<button type='button' class='btn btn-success' id='attendanceSaveButton' " + (attendanceSaveInProgress ? "disabled" : "") + ">" + (attendanceSaveInProgress ? "前一堂儲存中……" : "儲存全班紀錄") + "</button>" +
          "<button type='button' class='btn btn-secondary' id='attendanceReloadButton' " + (attendanceSaveInProgress ? "disabled" : "") + ">重新載入</button>" +
          (attendanceSavedSessionId && existingRecords.length ? "<button type='button' class='btn attendance-clear-session' id='attendanceClearSessionButton' " + (attendanceSaveInProgress ? "disabled" : "") + ">清除整堂紀錄</button>" : "") +
        "</div>" +
        "<div id='attendanceSaveMessage' aria-live='polite'></div>"
      : "<div class='empty'>此班目前沒有啟用中的學生。</div>");

  attendanceInitialDraftRows = getAttendanceDraftRows();

  panel.querySelectorAll("[data-attendance-row]").forEach(row => {
    const statusSelect = row.querySelector(".attendance-status-select");
    const lateInput = row.querySelector(".attendance-late-input");
    const checkinSelect = row.querySelector(".attendance-checkin-select");
    const updateCheckinAppearance = function () {
      checkinSelect.classList.toggle("is-unchecked", checkinSelect.value === "not_checked_in");
    };
    const updateLateAppearance = function () {
      lateInput.classList.toggle("has-late-value", lateInput.value !== "" && Number(lateInput.value) > 0);
    };
    const updateStatusAppearance = function () {
      statusSelect.classList.toggle("is-leave", statusSelect.value === "leave");
    };
    updateStatusAppearance();
    updateLateAppearance();
    updateCheckinAppearance();
    lateInput.addEventListener("input", updateLateAppearance);
    checkinSelect.addEventListener("change", updateCheckinAppearance);
    statusSelect.addEventListener("change", function () {
      updateStatusAppearance();
      const normal = this.value === "normal";
      lateInput.disabled = !normal;
      checkinSelect.disabled = !normal;
      if (!normal) {
        lateInput.value = "0";
        updateLateAppearance();
        checkinSelect.value = "";
        updateCheckinAppearance();
      } else if (!checkinSelect.value) {
        checkinSelect.value = "";
      }
    });
  });

  if ($("attendanceSaveButton")) {
    $("attendanceSaveButton").addEventListener("click", saveAttendanceSessionRecords);
    $("attendanceReloadButton").addEventListener("click", function () {
      if (confirmAttendanceDraftDiscard("重新載入")) loadAttendanceSessionStudents();
    });
    if ($("attendanceClearSessionButton")) {
      $("attendanceClearSessionButton").addEventListener("click", clearAttendanceSessionRecords);
    }
  }
}

let attendanceSaveInProgress = false;

// 儲存尚未完成時，禁止離開目前課堂，避免新課堂畫面被前一筆儲存流程干擾。
function blockAttendanceNavigationDuringSave() {
  if (!attendanceSaveInProgress) return false;
  const message = $("attendanceSaveMessage");
  if (message) {
    message.className = "attendance-status-message error";
    message.textContent = "出缺席紀錄正在儲存，請稍候完成後再切換日期或課堂。";
  }
  return true;
}

function buildAttendanceRecordPayload(rows) {
  const payload = [];
  for (const row of rows || []) {
    const status = String(row.status || "");
    const lateRaw = String(row.lateRaw == null ? "" : row.lateRaw);
    const checkin = String(row.checkin || "");
    const late = Number(lateRaw);
    if (!["normal", "leave"].includes(status)) {
      return { error: "出缺席狀態不正確，請重新確認。", payload: [] };
    }
    if (status === "normal" && !["checked_in", "not_checked_in"].includes(checkin)) {
      return { error: "請先完成所有出席學生的打卡狀態選擇。", payload: [] };
    }
    if (lateRaw === "" || !Number.isInteger(late) || late < 0) {
      return { error: "遲到分鐘必須是大於或等於 0 的整數。", payload: [] };
    }
    payload.push({
      student_id: row.student_id,
      attendance_status: status,
      late_minutes: status === "normal" ? late : 0,
      checkin_status: status === "normal" ? checkin : null
    });
  }
  return { error: "", payload };
}

async function saveAttendanceSessionRecords() {
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId || !isCurrentAppSession(sessionGeneration, sessionUserId)) return;

  const button = $("attendanceSaveButton");
  const message = $("attendanceSaveMessage");
  if (!button || !message || !attendanceSelectedSession || attendanceSaveInProgress) return;

  // 儲存期間固定使用本次選取的課堂快照，避免切換日期／課堂後寫入錯誤資料。
  const selectedDate = attendanceSelectedDate;
  const selectedSession = { ...attendanceSelectedSession };
  const rows = Array.from(
    document.querySelectorAll("#attendanceSessionContent [data-attendance-row]"),
    row => ({
      student_id: row.dataset.studentId,
      status: row.querySelector(".attendance-status-select").value,
      lateRaw: row.querySelector(".attendance-late-input").value,
      checkin: row.querySelector(".attendance-checkin-select").value
    })
  );
  const validation = buildAttendanceRecordPayload(rows);
  if (validation.error) {
    message.className = "attendance-status-message error";
    message.textContent = validation.error;
    return;
  }
  const payload = validation.payload;

  if (!payload.length) {
    message.className = "attendance-status-message error";
    message.textContent = "目前沒有可儲存的學生紀錄。";
    return;
  }

  attendanceSaveInProgress = true;
  button.disabled = true;
  button.textContent = "儲存中……";

  try {
    const sessionResult = await db
      .from("attendance_sessions")
      .upsert({
        session_date: selectedDate,
        class_name: selectedSession.className,
        subject: selectedSession.subject,
        start_time: selectedSession.dbTime || selectedSession.time
      }, {
        onConflict: "session_date,class_name,subject,start_time"
      })
      .select("id")
      .single();

    if (sessionResult.error) throw sessionResult.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    // 課堂資料已成功建立或確認存在；即使後續學生紀錄儲存失敗，
    // 新課堂也會改變週考檢閱的「本週是否有上課」判斷，因此必須立即失效快取。
    if (typeof invalidateStudentReviewDataCache === "function") invalidateStudentReviewDataCache();

    const savedSessionId = sessionResult.data.id;
    const records = payload.map(item => ({
      session_id: savedSessionId,
      student_id: item.student_id,
      attendance_status: item.attendance_status,
      late_minutes: item.late_minutes,
      checkin_status: item.checkin_status,
    }));

    const saveResult = await db
      .from("attendance_records")
      .upsert(records, { onConflict: "session_id,student_id" });

    if (saveResult.error) throw saveResult.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;

    // 只有仍停留在原課堂時，才更新目前畫面使用的既有課堂 ID。
    if (
      attendanceSelectedDate === selectedDate &&
      attendanceSelectedSession &&
      attendanceSelectedSession.className === selectedSession.className &&
      attendanceSelectedSession.subject === selectedSession.subject &&
      attendanceSelectedSession.time === selectedSession.time
    ) {
      attendanceSavedSessionId = savedSessionId;
      attendanceInitialDraftRows = rows;
    }

    message.className = "attendance-status-message success";
    message.textContent = "全班 " + records.length + " 位學生的出缺席紀錄已儲存。";
    if (selectedDate.slice(0, 7) === attendanceCalendarMonth) loadAttendanceCalendarMarks();
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    message.className = "attendance-status-message error";
    message.textContent = "儲存失敗：" + (error.message || String(error));
  } finally {
    attendanceSaveInProgress = false;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    // 舊畫面可能已因切換日期／課堂而卸載；只更新仍在畫面上的按鈕。
    const currentButton = $("attendanceSaveButton");
    if (currentButton) {
      currentButton.textContent = "儲存全班紀錄";
      currentButton.disabled = false;
    }
    const currentReloadButton = $("attendanceReloadButton");
    if (currentReloadButton) currentReloadButton.disabled = false;
  }
}


function confirmAttendanceSessionClear(sessionLabel) {
  if (!confirmAttendanceDraftDiscard("清除整堂紀錄")) return false;
  return confirm("確定清除「" + sessionLabel + "」整堂出缺席紀錄嗎？\n本堂所有學生紀錄都會刪除，但不影響學生資料及其他課堂紀錄。此操作無法復原。");
}

async function clearAttendanceSessionRecords() {
  if (!attendanceSavedSessionId || attendanceSaveInProgress) return;
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  if (!sessionUserId) return;
  const sessionId = attendanceSavedSessionId;
  const sessionLabel = attendanceSelectedDate + " " + attendanceSelectedSession.time +
    " " + attendanceSelectedSession.className + " " + attendanceSelectedSession.subject;
  if (!confirmAttendanceSessionClear(sessionLabel)) return;
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;

  const button = $("attendanceClearSessionButton");
  const message = $("attendanceSaveMessage");
  if (button) {
    button.disabled = true;
    button.textContent = "清除中……";
  }
  try {
    // 外鍵 ON DELETE CASCADE 會一併清除本堂 attendance_records。
    const result = await db.from("attendance_sessions").delete().eq("id", sessionId);
    if (result.error) throw result.error;
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    // 刪除整堂出缺席紀錄後，同步使管理員週考檢閱快取失效。
    if (typeof invalidateStudentReviewDataCache === "function") invalidateStudentReviewDataCache();
    attendanceSavedSessionId = "";
    await loadAttendanceSessionStudents();
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (attendanceSelectedDate.slice(0, 7) === attendanceCalendarMonth) loadAttendanceCalendarMarks();
    const currentMessage = $("attendanceSaveMessage");
    if (currentMessage) {
      currentMessage.className = "attendance-status-message success";
      currentMessage.textContent = "本堂所有出缺席紀錄已清除。";
    }
  } catch (error) {
    if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
    if (button) {
      button.disabled = false;
      button.textContent = "清除整堂紀錄";
    }
    if (message) {
      message.className = "attendance-status-message error";
      message.textContent = "清除失敗：" + (error.message || String(error));
    }
  }
}

function resetAttendanceStateAfterLogout() {
  attendanceLoadRequestId++;
  attendanceCalendarRequestId++;
  attendanceWeeklyOverviewRequestId++;
  attendanceSelectedDate = "";
  attendanceSelectedSession = null;
  attendanceLoadedStudents = [];
  attendanceSavedSessionId = "";
  attendanceInitialDraftRows = [];
  attendanceCalendarMonth = "";
  attendanceCalendarMarkedDates = new Set();
  attendanceWeeklyOverviewStart = "";
  attendanceWeeklyOverviewEnd = "";
  attendanceWeeklyOverviewClass = "";
  attendanceWeeklyOverviewCalendarOpen = false;
  attendanceWeeklyOverviewCalendarSelectingEnd = false;
}
