/* ==================================================
   每月出缺席統計檢閱
   獨立於週成績檢閱；只有家長實際按鈕寫入成功才算已檢閱。
   ================================================== */
(function () {
  "use strict";

  function taiwanYearMonth() {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit"
    }).formatToParts(new Date());
    const values = {};
    parts.forEach(part => values[part.type] = part.value);
    return { year: Number(values.year), month: Number(values.month) };
  }

  function getReportMonthFromLabel(label) {
    const match = String(label || "").match(/(\d{1,2})月(?:整月)?統計/);
    if (!match) return null;
    const shownMonth = Number(match[1]);
    const now = taiwanYearMonth();
    let year = now.year;
    if (shownMonth >= now.month) year -= 1;
    return year + "-" + String(shownMonth).padStart(2, "0") + "-01";
  }

  function formatReviewedAt(value) {
    return value ? new Date(value).toLocaleString("zh-TW", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit",
      day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
    }) : "";
  }

  async function decorateParentMonthlySections() {
    if (!currentUser || !currentProfile || currentProfile.role !== "parent") return;
    const sections = Array.from(document.querySelectorAll(".parent-monthly-attendance"))
      .filter(section => !section.dataset.monthlyReviewReady);
    if (!sections.length) return;

    // 先同步鎖定所有區塊，再開始任何非同步查詢，避免 MutationObserver
    // 在資料載入期間重複進入，為同一月份插入多個檢閱按鈕。
    sections.forEach(section => {
      section.dataset.monthlyReviewReady = "loading";
    });

    const resetLoadingSections = () => {
      sections.forEach(section => {
        if (section.dataset.monthlyReviewReady === "loading") {
          section.dataset.monthlyReviewReady = "";
        }
      });
    };

    const linksResult = await db.from("guardian_students")
      .select("student_id").eq("guardian_id", currentUser.id);
    if (linksResult.error) {
      resetLoadingSections();
      console.error("讀取每月出席檢閱綁定資料失敗：", linksResult.error);
      return;
    }
    const ids = (linksResult.data || []).map(item => item.student_id);
    if (!ids.length) {
      resetLoadingSections();
      return;
    }
    const studentsResult = await db.from("students")
      .select("id, student_code, full_name, class_name")
      .in("id", ids).order("student_code");
    if (studentsResult.error) {
      resetLoadingSections();
      console.error("讀取每月出席檢閱學生資料失敗：", studentsResult.error);
      return;
    }
    const studentByKey = new Map((studentsResult.data || []).map(student => [
      String(student.full_name) + "|" + String(student.class_name), student
    ]));

    for (const section of sections) {
      const title = section.querySelector(".parent-attendance-month-title");
      const reportMonth = getReportMonthFromLabel(title && title.textContent);
      const card = section.closest(".student-card");
      const heading = card && card.querySelector(".student-heading");
      const name = heading && heading.querySelector(".student-name");
      const className = heading && heading.querySelector(".student-class");
      const student = studentByKey.get(String(name && name.textContent || "").trim() +
        "|" + String(className && className.textContent || "").trim());
      if (!reportMonth || !student) {
        section.dataset.monthlyReviewReady = "";
        continue;
      }
      const existingActions = section.querySelectorAll(".parent-monthly-review-action");
      if (existingActions.length) {
        // 舊版重複 observer 可能已留下多個操作列；保留第一個並清除其餘項目。
        existingActions.forEach((item, index) => {
          if (index > 0) item.remove();
        });
        section.dataset.monthlyReviewReady = "true";
        continue;
      }

      // 檢閱狀態以學生與月份為單位：任一已綁定家長完成檢閱，
      // 其他綁定家長也應看到相同的已檢閱狀態。
      const existingResult = await db.from("monthly_attendance_review_records")
        .select("reviewed_at")
        .eq("student_id", student.id)
        .eq("report_month", reportMonth)
        .order("reviewed_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (existingResult.error) {
        section.dataset.monthlyReviewReady = "";
        console.error("讀取每月出席檢閱紀錄失敗：", existingResult.error);
        continue;
      }

      const action = document.createElement("div");
      action.className = "parent-monthly-review-action";
      action.style.cssText = "margin-top:12px;display:flex;flex-direction:column;gap:6px";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "parent-review-btn parent-monthly-review-btn";
      button.textContent = existingResult.data
        ? "已檢閱" + Number(reportMonth.slice(5, 7)) + "月出席統計"
        : "我已檢閱" + Number(reportMonth.slice(5, 7)) + "月出席統計";
      button.disabled = !!existingResult.data;
      button.dataset.studentId = student.id;
      button.dataset.reportMonth = reportMonth;
      action.appendChild(button);
      if (existingResult.data && existingResult.data.reviewed_at) {
        const time = document.createElement("small");
        time.textContent = "檢閱時間：" + formatReviewedAt(existingResult.data.reviewed_at);
        time.style.cssText = "color:#647487;font-size:12px";
        action.appendChild(time);
      }
      section.appendChild(action);
      section.dataset.monthlyReviewReady = "true";

      button.addEventListener("click", async function () {
        if (button.disabled) return;
        // 記錄按鈕操作前的視窗位置，避免操作後頁面跳回最上方。
        const scrollX = window.scrollX;
        const scrollY = window.scrollY;
        const restoreScrollPosition = () => {
          const html = document.documentElement;
          const previousBehavior = html.style.scrollBehavior;
          html.style.scrollBehavior = "auto";
          window.scrollTo(scrollX, scrollY);
          requestAnimationFrame(() => {
            window.scrollTo(scrollX, scrollY);
            html.style.scrollBehavior = previousBehavior;
          });
        };
        button.disabled = true;
        button.textContent = "正在儲存……";
        const sessionGeneration = appSessionGeneration;
        const sessionUserId = currentUser && currentUser.id;
        try {
          const result = await db.from("monthly_attendance_review_records").insert({
            guardian_id: currentUser.id,
            student_id: student.id,
            report_month: reportMonth
          });
          if (result.error && result.error.code !== "23505") throw result.error;
          if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
          button.textContent = "已檢閱" + Number(reportMonth.slice(5, 7)) + "月出席統計";
          button.disabled = true;
          const time = document.createElement("small");
          time.textContent = "檢閱時間：" + formatReviewedAt(new Date().toISOString());
          time.style.cssText = "color:#647487;font-size:12px";
          action.appendChild(time);
          restoreScrollPosition();
        } catch (error) {
          if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
          button.disabled = false;
          button.textContent = "我已檢閱" + Number(reportMonth.slice(5, 7)) + "月出席統計";
          restoreScrollPosition();
          alert("儲存每月出席檢閱紀錄失敗：" + (error.message || "請稍後重試。"));
        }
      });
    }
  }

  function installAdminIntegration() {
    if (typeof window.renderAdminTab !== "function" ||
        window.__monthlyAttendanceReviewAdminIntegration) return;
    ADMIN_TAB_KEYS.add("monthlyAttendanceReviews");
    const originalRenderAdminTab = window.renderAdminTab;
    window.renderAdminTab = function () {
      if (activeTab === "monthlyAttendanceReviews") {
        const adminTabs = document.getElementById("adminTabs");
        if (adminTabs) {
          adminTabs.querySelectorAll(".tab-btn").forEach(function (button) {
            button.classList.toggle("active", button.dataset.tab === activeTab);
          });
        }
        renderMonthlyAttendanceReviewRecords();
        return;
      }
      return originalRenderAdminTab.apply(this, arguments);
    };
    window.__monthlyAttendanceReviewAdminIntegration = true;

    // 若管理員直接以每月檢閱網址進入，補上頁籤後立即切換至指定頁面。
    if (window.location.hash === "#admin/monthlyAttendanceReviews") {
      activeTab = "monthlyAttendanceReviews";
      window.renderAdminTab();
    }
  }

  async function renderMonthlyAttendanceReviewRecords() {
    const content = document.getElementById("adminContent");
    if (!content) return;
    const now = taiwanYearMonth();
    const defaultMonth = now.month === 1 ? (now.year - 1) + "-12" :
      now.year + "-" + String(now.month - 1).padStart(2, "0");
    content.innerHTML =
      "<h2 class='section-title'>每月出席統計檢閱紀錄</h2>" +
      "<div class='toolbar review-record-toolbar' style='align-items:flex-end'>" +
        "<div class='field' style='margin:0;min-width:220px;flex:1'>" +
          "<label for='monthlyReviewMonth'>統計月份</label>" +
          "<input id='monthlyReviewMonth' type='month' value='" + defaultMonth + "' style='width:100%;padding:10px;border:1px solid #ccd4df;border-radius:8px'>" +
        "</div>" +
        "<div class='field' style='margin:0;min-width:150px;flex:1'>" +
          "<label for='monthlyReviewClass'>班級</label>" +
          "<select id='monthlyReviewClass' style='width:100%;padding:10px;border:1px solid #ccd4df;border-radius:8px'>" +
            "<option value=''>全部班級</option><option value='國一班'>國一班</option>" +
            "<option value='國二班'>國二班</option><option value='國三班'>國三班</option>" +
          "</select>" +
        "</div>" +
        "<button class='btn btn-secondary' id='monthlyReviewRefresh' type='button'>重新整理</button>" +
      "</div><div id='monthlyReviewContent' class='empty review-record-content'>正在讀取檢閱紀錄……</div>";
    const monthInput = document.getElementById("monthlyReviewMonth");
    const classSelect = document.getElementById("monthlyReviewClass");
    const refreshButton = document.getElementById("monthlyReviewRefresh");
    const resultBox = document.getElementById("monthlyReviewContent");
    let cachedMonth = "";
    let cachedReviewMap = new Map();
    let cachedAttendanceMonth = "";
    let cachedMonthlySessions = [];
    let cachedMonthlyAttendanceRecords = [];
    let latestRequestId = 0;

    async function loadRecords(forceReload) {
      const requestId = ++latestRequestId;
      const selectedMonth = monthInput.value;
      const selectedClass = classSelect.value;
      resultBox.innerHTML = "<div class='empty'>正在讀取檢閱紀錄……</div>";
      refreshButton.disabled = true;
      try {
        const shouldLoadMonthData = forceReload || cachedMonth !== selectedMonth ||
          cachedAttendanceMonth !== selectedMonth;
        if (shouldLoadMonthData) {
          const [reviewResult, attendanceResult] = await Promise.all([
            forceReload || cachedMonth !== selectedMonth
              ? db.from("monthly_attendance_review_records")
                  .select("student_id, reviewed_at")
                  .eq("report_month", selectedMonth + "-01")
              : Promise.resolve(null),
            forceReload || cachedAttendanceMonth !== selectedMonth
              ? (function () {
                  const parts = selectedMonth.split("-").map(Number);
                  const monthEnd = new Date(Date.UTC(parts[0], parts[1], 0)).toISOString().slice(0, 10);
                  return db.from("attendance_sessions")
                    .select("id, class_name, subject, attendance_records(student_id, attendance_status)")
                    .gte("session_date", selectedMonth + "-01")
                    .lte("session_date", monthEnd);
                })()
              : Promise.resolve(null)
          ]);
          if (reviewResult && reviewResult.error) throw reviewResult.error;
          if (attendanceResult && attendanceResult.error) throw attendanceResult.error;
          if (requestId !== latestRequestId) return;

          if (reviewResult) {
            // 同一學生若有多位家長，任何一位完成檢閱即標記學生已檢閱；
            // 同時保留最新檢閱時間，表格仍以學生為單位、不顯示家長帳號。
            cachedReviewMap = new Map();
            (reviewResult.data || []).forEach(record => {
              const key = String(record.student_id);
              const previous = cachedReviewMap.get(key);
              if (!previous || new Date(record.reviewed_at) > new Date(previous.reviewed_at)) {
                cachedReviewMap.set(key, record);
              }
            });
            cachedMonth = selectedMonth;
          }
          if (attendanceResult) {
            cachedMonthlySessions = [];
            cachedMonthlyAttendanceRecords = [];
            (attendanceResult.data || []).forEach(session => {
              cachedMonthlySessions.push(session);
              (session.attendance_records || []).forEach(record => {
                cachedMonthlyAttendanceRecords.push({
                  session_id: session.id,
                  student_id: record.student_id,
                  attendance_status: record.attendance_status
                });
              });
            });
            cachedAttendanceMonth = selectedMonth;
          }
        }
        if (requestId !== latestRequestId) return;
        // 每月出席檢閱名單以所有明確啟用的學生為準，
        // 不依家長是否綁定，也不依學生是否有啟用修課科目篩選。
        // 未綁定家長或尚無檢閱紀錄的學生仍列入名單，狀態顯示「未檢閱」。
        const activeStudents = getSortedStudentReviewStudents(
          (Array.isArray(studentsCache) ? studentsCache : [])
            .filter(student =>
              student.is_active === true &&
              typeof getStudentActiveReviewSubjects === "function" &&
              getStudentActiveReviewSubjects(student.id).length > 0
            )
        );
        let visibleCount = 0;
        let reviewedCount = 0;
        let leaveCount = 0;
        const rows = [];
        activeStudents.forEach(student => {
          if (selectedClass && student.class_name !== selectedClass) return;
          visibleCount++;
          const record = cachedReviewMap.get(String(student.id));
          const enrolledSubjects = typeof getStudentActiveReviewSubjects === "function"
            ? getStudentActiveReviewSubjects(student.id)
            : [];
          const allEnrolledSubjectsOnLeave = typeof isStudentAllEnrolledSubjectsOnLeave === "function" &&
            isStudentAllEnrolledSubjectsOnLeave(
              student.id,
              student.class_name,
              enrolledSubjects,
              cachedMonthlySessions,
              cachedMonthlyAttendanceRecords
            );
          if (record) reviewedCount++;
          if (allEnrolledSubjectsOnLeave) leaveCount++;
          const statusLabel = allEnrolledSubjectsOnLeave
            ? (record ? "請假／已檢閱" : "請假／未檢閱")
            : (record ? "已檢閱" : "未檢閱");
          const statusStyle = record
            ? "background:#e3f5e9;color:#20683d"
            : (allEnrolledSubjectsOnLeave
                ? "background:#f0edf8;color:#66518c"
                : "background:#fde8e8;color:#a32626");
          const status = "<span class='review-status-badge' style='display:inline-flex;align-items:center;justify-content:center;min-height:30px;padding:0 7px;border-radius:6px;" +
            statusStyle + ";font-size:18px;line-height:30px;font-weight:800;white-space:nowrap'>" +
            escapeHtml(statusLabel) + "</span>";
          const reviewedAt = record ? formatReviewedAt(record.reviewed_at) : "—";
          rows.push("<tr>" +
            "<td>" + escapeHtml(student.class_name || "—") + "</td>" +
            "<td>" + escapeHtml(student.student_code || "—") + "</td>" +
            "<td>" + escapeHtml(student.full_name || "—") + "</td>" +
            "<td>" + status + "</td>" +
            "<td>" + escapeHtml(reviewedAt) + "</td>" +
          "</tr>");
        });
        if (requestId !== latestRequestId) return;
        const pendingCount = visibleCount - reviewedCount;
        const completionRate = visibleCount ? Math.round(reviewedCount / visibleCount * 100) : 0;
        resultBox.innerHTML =
          "<div class='grid' style='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:8px 0 18px'>" +
            "<div class='panel' style='margin:0;padding:7px 10px;text-align:center'><div class='muted' style='line-height:1.2'>已檢閱</div><div style='font-size:20px;line-height:1.2;font-weight:900;color:#27845b'>" + reviewedCount + "</div></div>" +
            "<div class='panel' style='margin:0;padding:7px 10px;text-align:center'><div class='muted' style='line-height:1.2'>未檢閱</div><div style='font-size:20px;line-height:1.2;font-weight:900;color:#bd4242'>" + pendingCount + "</div></div>" +
            "<div class='panel' style='margin:0;padding:7px 10px;text-align:center'><div class='muted' style='line-height:1.2'>完成率</div><div style='font-size:20px;line-height:1.2;font-weight:900;color:#315d86'>" + completionRate + "%</div></div>" +
          "</div>" +
          "<p class='muted'>符合條件的在學學生共 " + visibleCount + " 人，其中整月請假 " + leaveCount + " 人；檢閱狀態依家長實際檢閱紀錄計算。</p>" +
          "<div class='table-wrap'><table class='student-record-table review-record-table' style='min-width:620px'><thead><tr>" +
            "<th>班級</th><th>學生編號</th><th>學生姓名</th><th>檢閱狀態</th><th>檢閱時間</th>" +
          "</tr></thead><tbody>" +
            (rows.join("") || "<tr><td colspan='5' class='empty'>目前沒有符合條件的在學學生。</td></tr>") +
          "</tbody></table></div>";
      } catch (error) {
        if (requestId !== latestRequestId) return;
        resultBox.innerHTML = "<div class='system-message error' style='display:block'>讀取檢閱紀錄失敗：" +
          escapeHtml(error.message) + "</div>";
      } finally {
        if (requestId === latestRequestId) refreshButton.disabled = false;
      }
    }
    monthInput.addEventListener("change", () => loadRecords(true));
    classSelect.addEventListener("change", () => loadRecords(false));
    refreshButton.addEventListener("click", () => loadRecords(true));
    await loadRecords(true);
  }

  function installParentObserver() {
    const root = document.getElementById("appRoot");
    if (!root || root.dataset.monthlyReviewObserver) return;
    root.dataset.monthlyReviewObserver = "true";
    const observer = new MutationObserver(function () {
      decorateParentMonthlySections().catch(error =>
        console.error("每月出席檢閱按鈕載入失敗：", error)
      );
    });
    observer.observe(root, { childList: true, subtree: true });
    decorateParentMonthlySections().catch(error => console.error(error));
  }

  function installAdminTab() {
    installAdminIntegration();
    const tabs = document.getElementById("adminTabs");
    if (!tabs || tabs.querySelector("[data-tab='monthlyAttendanceReviews']")) return;
    const link = document.createElement("a");
    link.className = "tab-btn";
    link.href = "#admin/monthlyAttendanceReviews";
    link.dataset.tab = "monthlyAttendanceReviews";
    link.textContent = "每月出席檢閱";
    const loginLogsTab = tabs.querySelector("[data-tab='logs']");
    if (loginLogsTab) tabs.insertBefore(link, loginLogsTab);
    else tabs.appendChild(link);
  }

  function observeApp() {
    const root = document.getElementById("appRoot") || document.body;
    const observer = new MutationObserver(function () {
      if (currentProfile && currentProfile.role === "parent") installParentObserver();
      if (currentProfile && currentProfile.role === "admin") installAdminTab();
    });
    observer.observe(root, { childList: true, subtree: true });
    if (currentProfile && currentProfile.role === "parent") installParentObserver();
    if (currentProfile && currentProfile.role === "admin") installAdminTab();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", observeApp, { once: true });
  } else {
    observeApp();
  }
})();
