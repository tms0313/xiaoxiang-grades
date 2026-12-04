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
    const match = String(label || "").match(/(\d{1,2})月整月統計/);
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

    const linksResult = await db.from("guardian_students")
      .select("student_id").eq("guardian_id", currentUser.id);
    if (linksResult.error) {
      console.error("讀取每月出席檢閱綁定資料失敗：", linksResult.error);
      return;
    }
    const ids = (linksResult.data || []).map(item => item.student_id);
    if (!ids.length) return;
    const studentsResult = await db.from("students")
      .select("id, student_code, full_name, class_name")
      .in("id", ids).order("student_code");
    if (studentsResult.error) {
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
      if (!reportMonth || !student) continue;

      section.dataset.monthlyReviewReady = "loading";
      const existingResult = await db.from("monthly_attendance_review_records")
        .select("reviewed_at")
        .eq("guardian_id", currentUser.id)
        .eq("student_id", student.id)
        .eq("report_month", reportMonth)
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
        } catch (error) {
          if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
          button.disabled = false;
          button.textContent = "我已檢閱" + Number(reportMonth.slice(5, 7)) + "月出席統計";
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
      "<div class='toolbar' style='align-items:flex-end'>" +
        "<div class='field' style='margin:0;min-width:180px'><label for='monthlyReviewMonth'>統計月份</label>" +
        "<input id='monthlyReviewMonth' type='month' value='" + defaultMonth + "'></div>" +
        "<button class='btn btn-secondary' id='monthlyReviewRefresh' type='button'>重新整理</button>" +
      "</div><div id='monthlyReviewContent' class='empty'>正在讀取檢閱紀錄……</div>";
    const monthInput = document.getElementById("monthlyReviewMonth");
    const resultBox = document.getElementById("monthlyReviewContent");

    async function load() {
      resultBox.innerHTML = "<div class='empty'>正在讀取檢閱紀錄……</div>";
      const reportMonth = monthInput.value + "-01";
      const recordsResult = await db.from("monthly_attendance_review_records")
        .select("guardian_id, student_id, reviewed_at")
        .eq("report_month", reportMonth);
      if (recordsResult.error) {
        resultBox.innerHTML = "<div class='system-message error' style='display:block'>讀取失敗：" +
          escapeHtml(recordsResult.error.message) + "</div>";
        return;
      }
      const links = Array.isArray(guardianLinksCache) ? guardianLinksCache : [];
      const studentMap = studentsByIdCache;
      const guardianIds = Array.from(new Set(links.map(link => String(link.guardian_id))));
      const profileResult = guardianIds.length
        ? await db.from("profiles").select("id,email").in("id", guardianIds)
        : { data: [], error: null };
      if (profileResult.error) {
        resultBox.innerHTML = "<div class='system-message error' style='display:block'>讀取家長帳號失敗：" +
          escapeHtml(profileResult.error.message) + "</div>";
        return;
      }
      const profileMap = new Map((profileResult.data || []).map(profile => [String(profile.id), profile]));
      const reviewMap = new Map((recordsResult.data || []).map(record => [
        JSON.stringify([String(record.guardian_id), String(record.student_id)]), record
      ]));
      const rows = links.map(link => {
        const student = studentMap.get(String(link.student_id));
        if (!student || student.is_active === false) return "";
        const record = reviewMap.get(JSON.stringify([String(link.guardian_id), String(link.student_id)]));
        const profile = profileMap.get(String(link.guardian_id));
        const status = record
          ? "<span style='color:#20683d;font-weight:800'>已檢閱</span>"
          : "<span style='color:#a32626;font-weight:800'>未檢閱</span>";
        const reviewedAt = record ? formatReviewedAt(record.reviewed_at) : "—";
        return "<tr><td>" + escapeHtml(student.class_name || "—") + "</td>" +
          "<td>" + escapeHtml(student.full_name || "—") + "</td>" +
          "<td>" + escapeHtml(profile && profile.email || "—") + "</td>" +
          "<td>" + status + "</td><td>" + escapeHtml(reviewedAt) + "</td></tr>";
      }).join("");
      const total = links.filter(link => {
        const student = studentMap.get(String(link.student_id));
        return student && student.is_active !== false;
      }).length;
      const reviewed = (recordsResult.data || []).length;
      const pending = Math.max(0, total - reviewed);
      const rate = total ? Math.round(reviewed / total * 100) : 0;
      resultBox.innerHTML =
        "<div class='grid' style='display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:8px 0 18px'>" +
          "<div class='panel' style='margin:0;padding:8px;text-align:center'><div class='muted'>已檢閱</div><strong style='font-size:20px;color:#27845b'>" + reviewed + "</strong></div>" +
          "<div class='panel' style='margin:0;padding:8px;text-align:center'><div class='muted'>未檢閱</div><strong style='font-size:20px;color:#bd4242'>" + pending + "</strong></div>" +
          "<div class='panel' style='margin:0;padding:8px;text-align:center'><div class='muted'>完成率</div><strong style='font-size:20px;color:#315d86'>" + rate + "%</strong></div>" +
        "</div><div class='table-wrap'><table class='student-record-table' style='min-width:650px'><thead><tr>" +
          "<th>班級</th><th>學生姓名</th><th>家長帳號</th><th>檢閱狀態</th><th>檢閱時間</th>" +
        "</tr></thead><tbody>" + (rows || "<tr><td colspan='5' class='empty'>目前沒有綁定中的學生。</td></tr>") +
        "</tbody></table></div>";
    }
    document.getElementById("monthlyReviewRefresh").addEventListener("click", load);
    monthInput.addEventListener("change", load);
    await load();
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
    tabs.appendChild(link);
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
