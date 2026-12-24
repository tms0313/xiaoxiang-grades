// ==================================================
// 小象成績管理系統｜管理員主畫面模組
// 管理員頁籤導覽、路由切換及班級最高分預覽。
// 依賴 app.js 提供的全域狀態、快取與共用工具；在 app.js 前載入。
// ==================================================

const ADMIN_PREVIEW_KNOWN_CLASS_NAMES = new Set(["國一班", "國二班", "國三班"]);
const ADMIN_PREVIEW_TEXT_COLLATOR = new Intl.Collator("zh-Hant");

const ADMIN_TAB_KEYS = new Set([
  "overview", "reviews", "scores", "termScores", "parentPreview",
  "students", "attendance", "guardians", "teachers",
  "alumni", "export", "logs"
]);

// 管理員各頁籤切換時保留操作狀態；只存在目前登入工作階段的記憶體中。
const ADMIN_TAB_STATE_CACHE = new Map();

function getAdminTabStateControlKey(element, keyCounts) {
  if (element.id) return "id:" + element.id;
  if (element.dataset && element.dataset.stateKey) return "state:" + element.dataset.stateKey;
  if (element.dataset && element.dataset.selectionKey) return "selection:" + element.dataset.selectionKey;
  const bulkRow = element.closest && element.closest("tr[data-bulk-student]");
  if (bulkRow && bulkRow.dataset.bulkStudent) {
    if (element.hasAttribute("data-bulk-score")) return "bulk-score:" + bulkRow.dataset.bulkStudent;
    if (element.hasAttribute("data-bulk-grade")) return "bulk-grade:" + bulkRow.dataset.bulkStudent;
    if (element.hasAttribute("data-bulk-status")) return "bulk-status:" + bulkRow.dataset.bulkStudent;
  }
  if (element.name) {
    const base = "name:" + element.name + ":" + (element.type || element.tagName);
    const occurrence = keyCounts.get(base) || 0;
    keyCounts.set(base, occurrence + 1);
    return base + ":" + occurrence;
  }
  return "";
}

function captureAdminTabState(tab) {
  const content = $("adminContent");
  if (!tab || !content) return;
  if (tab === "scores") {
    if (typeof saveBulkScoreDraft === "function") saveBulkScoreDraft(true);
  }
  const keyCounts = new Map();
  const controls = Array.from(content.querySelectorAll("input, select, textarea"))
    .filter(function (element) {
      return !["hidden", "password", "file", "button", "submit", "reset"].includes(String(element.type || "").toLowerCase());
    })
    .map(function (element) {
      const key = getAdminTabStateControlKey(element, keyCounts);
      if (!key) return null;
      return {
        key: key,
        tag: element.tagName,
        type: element.type || "",
        value: element.multiple
          ? Array.from(element.selectedOptions).map(option => option.value)
          : element.value,
        checked: !!element.checked
      };
    }).filter(Boolean);
  const scrollTargets = Array.from(content.querySelectorAll(".table-wrap, .panel, [data-scroll-state]"))
    .map(function (element, index) {
      return {
        key: element.id ? "id:" + element.id : "scroll:" + index,
        top: element.scrollTop,
        left: element.scrollLeft
      };
    });
  const activeElement = document.activeElement;
  const focusKey = activeElement && content.contains(activeElement)
    ? getAdminTabStateControlKey(activeElement, new Map())
    : "";
  ADMIN_TAB_STATE_CACHE.set(tab, {
    controls: controls,
    scrollTargets: scrollTargets,
    windowScrollY: window.scrollY || 0,
    windowScrollX: window.scrollX || 0,
    focusKey: focusKey,
    overviewCurrentPage: tab === "overview" && Number.isInteger(overviewCurrentPage)
      ? overviewCurrentPage
      : null
  });
}

function restoreAdminTabState(tab) {
  const state = ADMIN_TAB_STATE_CACHE.get(tab);
  const content = $("adminContent");
  if (!state || !content) return;
  const keyCounts = new Map();
  const controls = Array.from(content.querySelectorAll("input, select, textarea"));
  const controlsByKey = new Map();
  controls.forEach(function (element) {
    const key = getAdminTabStateControlKey(element, keyCounts);
    if (key) controlsByKey.set(key, element);
  });

  state.controls.forEach(function (saved) {
    const element = controlsByKey.get(saved.key);
    if (!element) return;
    if (element.type === "checkbox" || element.type === "radio") {
      element.checked = saved.checked;
    } else if (element.multiple && Array.isArray(saved.value)) {
      Array.from(element.options).forEach(option => {
        option.selected = saved.value.includes(option.value);
      });
    } else {
      const optionExists = element.tagName !== "SELECT" ||
        Array.from(element.options).some(option => option.value === String(saved.value));
      if (optionExists) element.value = saved.value;
    }
  });

  // 先還原核取方塊／單選按鈕的實際狀態，讓委派的 change handler
  // 有機會同步內部選取集合；之後再觸發篩選，避免重繪使欄位脫離 DOM。
  state.controls.forEach(function (saved) {
    const element = controlsByKey.get(saved.key);
    if (!element) return;
    if (element.type === "checkbox" || element.type === "radio") {
      element.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  // 讓篩選與成績名冊依還原後的選項重新整理，而非只改變畫面上的欄位文字。
  state.controls.forEach(function (saved) {
    const element = controlsByKey.get(saved.key);
    if (!element) return;
    if (element.tagName === "SELECT") {
      element.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (
      element.matches("input[type='search']") ||
      ["overviewSearch", "termFilterStudentName", "alumniNameFilter"].includes(element.id)
    ) {
      // 搜尋欄位還原後必須重新執行 input handler，讓清單結果同步套用篩選。
      element.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  const refreshedScrollTargets = Array.from(content.querySelectorAll(".table-wrap, .panel, [data-scroll-state]"));
  state.scrollTargets.forEach(function (saved, index) {
    const target = saved.key.startsWith("id:")
      ? content.querySelector("#" + CSS.escape(saved.key.slice(3)))
      : refreshedScrollTargets[index];
    if (!target) return;
    target.scrollTop = saved.top;
    target.scrollLeft = saved.left;
  });
  window.scrollTo(state.windowScrollX, state.windowScrollY);

  if (state.focusKey) {
    const focusTarget = controlsByKey.get(state.focusKey);
    if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus({ preventScroll: true });
  }
}

function getAdminTabFromHash() {
  const match = String(window.location.hash || "").match(/^#admin\/([^/]+)$/);
  if (match && match[1] === "passwords") return "guardians";
  return match && ADMIN_TAB_KEYS.has(match[1]) ? match[1] : "";
}

function handleAdminTabHashChange() {
  const nextTab = getAdminTabFromHash();
  if (!nextTab || nextTab === activeTab || !document.getElementById("adminTabs")) return;
  if (activeTab === "attendance" && nextTab !== "attendance" && blockAttendanceNavigationDuringSave()) {
    window.history.replaceState(null, "", "#admin/attendance");
    return;
  }
  if (
    activeTab === "attendance" &&
    nextTab !== "attendance" &&
    !confirmAttendanceDraftDiscard("離開出缺席管理頁")
  ) {
    // 使用者取消離開時，還原網址列頁籤，保留目前出缺席畫面及輸入。
    window.history.replaceState(null, "", "#admin/attendance");
    return;
  }
  captureAdminTabState(activeTab);
  activeTab = nextTab;
  renderAdminTab();
}

function renderAdminDashboard() {
  appRoot.innerHTML =
    "<div class='topbar admin-topbar'>" +
      "<div><h1>小象文教機構｜成績管理系統</h1><small>管理員後台</small></div>" +
      "<div><button class='tab-btn logout-action' id='logoutButton'>登出</button></div>" +
    "</div>" +
    "<main class='dashboard admin-dashboard'>" +
      "<div id='systemMessage' class='system-message'></div>" +
      "<div class='tabs' id='adminTabs'>" +
        "<a class='tab-btn' href='#admin/overview' data-tab='overview'>週成績總覽</a>" +
        "<a class='tab-btn' href='#admin/scores' data-tab='scores'>週成績登錄</a>" +
        "<a class='tab-btn' href='#admin/attendance' data-tab='attendance'>出缺席管理</a>" +
        "<a class='tab-btn' href='#admin/reviews' data-tab='reviews'>週考檢閱紀錄</a>" +
        "<a class='tab-btn' href='#admin/termScores' data-tab='termScores'>段考成績登錄</a>" +
        "<a class='tab-btn' href='#admin/parentPreview' data-tab='parentPreview'>家長頁面預覽</a>" +
        "<a class='tab-btn' href='#admin/students' data-tab='students'>學生管理</a>" +
        
        "<a class='tab-btn' href='#admin/guardians' data-tab='guardians'>家長帳號管理</a>" +
        "<a class='tab-btn' href='#admin/teachers' data-tab='teachers'>教師管理</a>" +
        "<a class='tab-btn' href='#admin/alumni' data-tab='alumni'>模考成績</a>" +
        "<a class='tab-btn' href='#admin/export' data-tab='export'>成績匯出</a>" +
        "<a class='tab-btn' href='#admin/logs' data-tab='logs'>登入紀錄</a>" +
      "</div>" +
      "<section id='adminContent'></section>" +
    "</main>" +
    "<div class='footer admin-footer'>© 小象文教機構</div>";

  $("logoutButton").addEventListener("click", handleLogout);

  activeTab = getAdminTabFromHash() || "overview";
  window.removeEventListener("hashchange", handleAdminTabHashChange);
  window.addEventListener("hashchange", handleAdminTabHashChange);

  renderAdminTab();
}

let adminParentPreviewStudentId = "";
let adminParentPreviewClassName = "";
let adminParentPreviewGuardianId = "";

function renderAdminParentPreview() {
  const content = $("adminContent");
  if (!content) return;
  if (!currentProfile || currentProfile.role !== "admin") {
    content.innerHTML = "<div class='empty'>只有管理者可以使用此功能。</div>";
    return;
  }

  // 與系統其他管理者學生清單一致：is_active=false 代表已離班；重新回班設為 true 後即可重新出現。
  const students = (studentsCache || []).filter(student => student.is_active !== false).slice().sort(function (a, b) {
    const classCompare = String(a.class_name || "未分班").localeCompare(
      String(b.class_name || "未分班"), "zh-Hant", { numeric: true }
    );
    return classCompare || String(a.student_code || "").localeCompare(
      String(b.student_code || ""), "zh-Hant", { numeric: true }
    );
  });
  if (!students.length) {
    content.innerHTML =
      "<h2 class='section-title'>家長頁面預覽</h2>" +
      "<div class='empty'>目前沒有可供預覽的學生資料。</div>";
    return;
  }

  const classNames = Array.from(new Set(students.map(student => String(student.class_name || "未分班"))));
  const selectedStudent = students.find(student => String(student.id) === String(adminParentPreviewStudentId));
  if (!classNames.includes(adminParentPreviewClassName)) {
    adminParentPreviewClassName = selectedStudent
      ? String(selectedStudent.class_name || "未分班")
      : classNames[0];
  }

  let classStudents = students.filter(student =>
    String(student.class_name || "未分班") === adminParentPreviewClassName
  );
  if (!classStudents.some(student => String(student.id) === String(adminParentPreviewStudentId))) {
    adminParentPreviewStudentId = String(classStudents[0].id);
  }

  const classOptions = classNames.map(function (className) {
    return "<option value='" + escapeHtml(className) + "'>" + escapeHtml(className) + "</option>";
  }).join("");
  const studentOptions = classStudents.map(function (student) {
    const label = [student.full_name, student.student_code].filter(Boolean).join("｜");
    return "<option value='" + escapeHtml(student.id) + "'>" + escapeHtml(label) + "</option>";
  }).join("");
  const selectedStudentForGuardians = classStudents.find(student => String(student.id) === String(adminParentPreviewStudentId));
  const studentGuardianLinks = selectedStudentForGuardians
    ? (guardianLinksCache || []).filter(link => String(link.student_id) === String(selectedStudentForGuardians.id))
    : [];
  const studentGuardians = studentGuardianLinks.map(link => {
    const profile = (profilesCache || []).find(item => String(item.id) === String(link.guardian_id));
    return profile
      ? { id: String(profile.id), label: [
          profile.display_name || (selectedStudentForGuardians.full_name + "家長"),
          profile.email || profile.phone || ""
        ].filter(Boolean).join("｜") }
      : { id: String(link.guardian_id), label: selectedStudentForGuardians.full_name + "家長" };
  });
  if (!studentGuardians.some(item => item.id === String(adminParentPreviewGuardianId))) {
    adminParentPreviewGuardianId = studentGuardians.length ? studentGuardians[0].id : "";
  }
  const guardianSelector = studentGuardians.length > 1
    ? "<label for='adminParentPreviewGuardian'><strong>家長帳號</strong></label>" +
      "<select id='adminParentPreviewGuardian'>" + studentGuardians.map(item =>
        "<option value='" + escapeHtml(item.id) + "'>" + escapeHtml(item.label) + "</option>"
      ).join("") + "</select>"
    : (studentGuardians.length === 1
        ? "<span class='muted'>預覽家長：" + escapeHtml(studentGuardians[0].label) + "</span>"
        : "<span class='muted'>此學生尚未綁定家長帳號，無法比對家長專屬檢閱狀態。</span>");

  content.innerHTML =
    "<h2 class='section-title'>家長頁面預覽</h2>" +
    "<p class='muted'>選擇班級與學生後，畫面依正式家長端的成績開放時間、成績、出缺席及指定家長的檢閱狀態呈現。預覽為唯讀，不會新增或修改任何家長檢閱紀錄。</p>" +
    "<div class='toolbar admin-parent-preview-toolbar'>" +
      "<label for='adminParentPreviewClass'><strong>選擇班級</strong></label>" +
      "<select id='adminParentPreviewClass'>" + classOptions + "</select>" +
      "<label for='adminParentPreviewStudent'><strong>選擇學生</strong></label>" +
      "<select id='adminParentPreviewStudent'>" + studentOptions + "</select>" +
      guardianSelector +
    "</div>" +
    (studentGuardians.length ? "" : "<div class='system-message' style='display:block'>此學生目前沒有綁定家長帳號，正式家長端無法查看此學生。</div>") +
    "<div id='adminParentPreviewSurface' class='admin-parent-preview-surface'></div>";

  const classSelector = $("adminParentPreviewClass");
  classSelector.value = adminParentPreviewClassName;
  classSelector.addEventListener("change", function () {
    adminParentPreviewClassName = this.value;
    adminParentPreviewStudentId = "";
    adminParentPreviewGuardianId = "";
    renderAdminParentPreview();
  });

  const studentSelector = $("adminParentPreviewStudent");
  studentSelector.value = adminParentPreviewStudentId;
  studentSelector.addEventListener("change", function () {
    adminParentPreviewStudentId = this.value;
    renderAdminParentPreview();
  });

  const guardianSelectorElement = $("adminParentPreviewGuardian");
  if (guardianSelectorElement) {
    guardianSelectorElement.value = adminParentPreviewGuardianId;
    guardianSelectorElement.addEventListener("change", function () {
      adminParentPreviewGuardianId = this.value;
      renderAdminParentPreview();
    });
  }

  const surface = $("adminParentPreviewSurface");
  renderParentDashboard({
    preview: true,
    studentId: adminParentPreviewStudentId,
    guardianId: adminParentPreviewGuardianId,
    container: surface
  }).catch(function (error) {
    if (!surface.isConnected) return;
    surface.innerHTML = "<div class='system-message' style='display:block'>" +
      escapeHtml(error && error.message ? error.message : "家長頁面預覽載入失敗。") +
      "</div>";
  });
}

function renderAdminTab() {
  const renderedTab = activeTab;
  if (renderedTab !== "parentPreview") {
    parentDashboardRequestId++;
    if (currentProfile && currentProfile.role === "admin") document.body.classList.remove("parent-page");
  }
  if (renderedTab !== "overview") stopOverviewAutoRefresh();
  const systemMessage = $("systemMessage");
  const dashboard = document.querySelector(".dashboard");
  const adminTabs = $("adminTabs");
  if (systemMessage && dashboard && adminTabs) dashboard.insertBefore(systemMessage, adminTabs);
  if (systemMessage && renderedTab === "overview") systemMessage.style.display = "none";

  if (adminTabs) {
    adminTabs.querySelectorAll(".tab-btn").forEach(function (button) {
      button.classList.toggle("active", button.dataset.tab === renderedTab);
    });
  }

  let renderResult;
  switch (renderedTab) {
    case "overview": {
      const savedOverviewState = ADMIN_TAB_STATE_CACHE.get("overview");
      const preservedPage = savedOverviewState && Number.isInteger(savedOverviewState.overviewCurrentPage)
        ? savedOverviewState.overviewCurrentPage
        : undefined;
      renderResult = renderOverview(undefined, undefined, preservedPage);
      break;
    }
    case "scores": renderResult = renderScoreEntry(); break;
    case "termScores": renderResult = renderTermExamEntry(); break;
    case "parentPreview": renderResult = renderAdminParentPreview(); break;
    case "students": renderResult = renderStudents(); break;
    case "attendance": renderResult = renderAttendanceManagement(); break;
    case "guardians": renderResult = renderGuardians(); break;
    case "teachers": renderResult = renderTeacherManagement(); break;
    case "logs": renderResult = renderLoginLogs(); break;
    case "reviews": renderResult = renderStudentReviewRecords(); break;
    case "export": renderResult = renderExport(); break;
    case "alumni": renderResult = renderAlumniMockScores(); break;
  }

  const restore = function () {
    if (activeTab === renderedTab) restoreAdminTabState(renderedTab);
  };
  if (renderResult && typeof renderResult.then === "function") {
    renderResult.then(restore);
  } else {
    restore();
  }
}

// ==================================================
// 管理員專用：班級最高分預覽
// 不受家長端週六 18:00 開放時間限制；不顯示其他學生個別成績。
// ==================================================

function renderAdminClassHighestPreview() {
  const content = $("adminContent");
  if (!content) return;

  // 考試索引已依日期排序；直接篩選並取前三筆，避免每次切換頁面重複排序。
  const latestThreeExams = examsByDateDescCache
    .filter(exam => exam.start_date || exam.end_date)
    .slice(0, 3);

  if (!latestThreeExams.length) {
    content.innerHTML =
      "<h2 class='section-title'>班級最高分預覽</h2>" +
      "<div class='empty'>目前沒有可預覽的考試週期。</div>";
    return;
  }

  const availableExamIds = latestThreeExams.map(exam => String(exam.id));
  if (!availableExamIds.includes(String(adminHighestPreviewExamId))) {
    adminHighestPreviewExamId = String(latestThreeExams[0].id);
  }

  const selectedExam = latestThreeExams.find(
    exam => String(exam.id) === String(adminHighestPreviewExamId)
  );

  const examOptions = latestThreeExams.map(function (exam) {
    return "<option value='" + escapeHtml(exam.id) + "'>" +
      escapeHtml(formatDateRange(exam)) + "</option>";
  }).join("");

  // 同一考試週期的最高分統計只計算一次；班級／科目篩選直接重用結果。
  const classOrder = ["國一班", "國二班", "國三班"];
  const previewExamKey = String(selectedExam.id);
  let cachedPreview = adminHighestPreviewCache.get(previewExamKey);
  if (!cachedPreview) {
  // 重用管理員資料載入時建立的學生 ID 索引，避免每次切換考試重新建 Map。
  const studentMap = studentsByIdCache;
  const groups = new Map();

  scoresCache.forEach(function (score) {
    if (String(score.exam_id) !== String(selectedExam.id)) return;
    if (score.grade_level === "請假" || score.grade_level === "缺考") return;

    const student = studentMap.get(String(score.student_id));
    if (!student || !student.class_name) return;

    const grade3NonMath =
      isGrade3Class(student.class_name) && score.subject !== "數學";
    const rawValue = grade3NonMath ? score.correct_count : score.score;
    if (rawValue === null || rawValue === undefined || rawValue === "") return;

    const value = Number(rawValue);
    if (!Number.isFinite(value)) return;

    const scope = String(score.scope || "");
    // 補考成績保留在學生個人成績中，但不參與班級最高分比序。
    if (scope.includes("補考")) return;
    const key = JSON.stringify([
      student.class_name,
      score.subject,
      scope
    ]);

    if (!groups.has(key)) {
      groups.set(key, {
        className: student.class_name,
        subject: score.subject,
        scope: scope,
        valueUnit: grade3NonMath ? "題" : "分",
        highestValue: value,
        highestGradeLevel: score.grade_level || null,
        highestStudentName: student.full_name || "未命名學生",
        validCount: 1
      });
      return;
    }

    const group = groups.get(key);
    group.validCount += 1;

    if (
      value > group.highestValue ||
      (
        value === group.highestValue &&
        String(score.grade_level || "").localeCompare(
          String(group.highestGradeLevel || "")
        ) < 0
      )
    ) {
      group.highestValue = value;
      group.highestGradeLevel = score.grade_level || null;
      group.highestStudentName = student.full_name || "未命名學生";
    }
  });

  const rows = Array.from(groups.values()).sort(function (a, b) {
    const classDiff =
      classOrder.indexOf(a.className) - classOrder.indexOf(b.className);
    if (classDiff !== 0) {
      if (classOrder.includes(a.className) && classOrder.includes(b.className)) {
        return classDiff;
      }
      if (classOrder.includes(a.className)) return -1;
      if (classOrder.includes(b.className)) return 1;
      return ADMIN_PREVIEW_TEXT_COLLATOR.compare(a.className, b.className);
    }

    const subjectDiff =
      SUBJECTS.indexOf(a.subject) - SUBJECTS.indexOf(b.subject);
    if (subjectDiff !== 0) return subjectDiff;
    return ADMIN_PREVIEW_TEXT_COLLATOR.compare(a.scope, b.scope);
  });
    cachedPreview = { rows: rows };
    adminHighestPreviewCache.set(previewExamKey, cachedPreview);
  }
  const rows = cachedPreview.rows;

  // 學生班級名稱已在管理資料索引重建時建立；切換篩選時直接重用，避免反覆掃描全體學生。
  const availableClassNames = studentClassNamesCache;
  const knownClassNames = ADMIN_PREVIEW_KNOWN_CLASS_NAMES;
  const classOptions = classOrder.filter(className => availableClassNames.has(className));
  const otherClassOptions = Array.from(availableClassNames)
    .filter(className => !knownClassNames.has(className))
    .sort((a, b) => ADMIN_PREVIEW_TEXT_COLLATOR.compare(a, b));
  classOptions.push(...otherClassOptions);

  const filteredRows = rows.filter(function (item) {
    return (!adminHighestPreviewClassName || item.className === adminHighestPreviewClassName) &&
      (!adminHighestPreviewSubject || item.subject === adminHighestPreviewSubject);
  });

  const tableRows = filteredRows.map(function (item) {
    const isGrade3NonMath =
      item.valueUnit === "題";
    const highestText =
      escapeHtml(item.highestValue) + " " + item.valueUnit +
      (
        isGrade3NonMath && item.highestGradeLevel
          ? " " + gradeTag(item.highestGradeLevel)
          : ""
      );

    return "<tr>" +
      "<td>" + escapeHtml(item.className) + " " + escapeHtml(item.highestStudentName) + "</td>" +
      "<td>" + escapeHtml(item.subject) + "</td>" +
      "<td>" + escapeHtml(item.scope || "—") + "</td>" +
      "<td><strong>" + highestText + "</strong></td>" +
      "<td>" + escapeHtml(item.validCount) + " 筆</td>" +
    "</tr>";
  }).join("");

  content.innerHTML =
    "<h2 class='section-title'>班級最高分預覽</h2>" +
    "<p class='muted'>管理員測試功能：可提前查看計算結果，不受家長端週六 18:00 開放時間限制。此頁只顯示各班各科各範圍的最高成績，不列出其他學生的個別成績。</p>" +
    "<div class='toolbar'>" +
      "<label for='classHighestPreviewExam'><strong>考試週期</strong></label>" +
      "<select id='classHighestPreviewExam'>" + examOptions + "</select>" +
      "<label for='classHighestPreviewClass'><strong>班級</strong></label>" +
      "<select id='classHighestPreviewClass'><option value=''>全部班級</option>" +
        classOptions.map(className => "<option value='" + escapeHtml(className) + "'>" + escapeHtml(className) + "</option>").join("") +
      "</select>" +
      "<label for='classHighestPreviewSubject'><strong>科目</strong></label>" +
      "<select id='classHighestPreviewSubject'><option value=''>全部科目</option>" +
        SUBJECTS.map(subject => "<option value='" + escapeHtml(subject) + "'>" + escapeHtml(subject) + "</option>").join("") +
      "</select>" +
    "</div>" +
    "<div class='table-wrap'>" +
      "<table class='class-highest-preview-table'>" +
        "<thead><tr>" +
          "<th>班級／學生姓名</th><th>科目</th><th>範圍</th>" +
          "<th>班級最高</th><th>有效成績</th>" +
        "</tr></thead>" +
        "<tbody>" +
          (
            tableRows ||
            "<tr><td colspan='5' class='empty'>此考試週期目前沒有可計算的有效成績。</td></tr>"
          ) +
        "</tbody>" +
      "</table>" +
    "</div>";

  $("classHighestPreviewExam").value = adminHighestPreviewExamId;
  $("classHighestPreviewClass").value = adminHighestPreviewClassName;
  $("classHighestPreviewSubject").value = adminHighestPreviewSubject;

  $("classHighestPreviewExam").addEventListener("change", function () {
    adminHighestPreviewExamId = this.value;
    renderAdminClassHighestPreview();
  });
  $("classHighestPreviewClass").addEventListener("change", function () {
    adminHighestPreviewClassName = this.value;
    renderAdminClassHighestPreview();
  });
  $("classHighestPreviewSubject").addEventListener("change", function () {
    adminHighestPreviewSubject = this.value;
    renderAdminClassHighestPreview();
  });
}

function resetAdminDashboardStateAfterLogout() {
  ADMIN_TAB_STATE_CACHE.clear();
  adminHighestPreviewExamId = "";
  adminHighestPreviewClassName = "";
  adminHighestPreviewSubject = "";
  adminDataLoadMetrics = null;
  adminParentPreviewStudentId = "";
  adminParentPreviewClassName = "";
  adminParentPreviewGuardianId = "";
  activeTab = "overview";
}
