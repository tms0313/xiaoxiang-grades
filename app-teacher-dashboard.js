// 教師可檢視的段考成績（由受權限控管的 RPC 回傳單一科目分數）。
var teacherTermExamScoresCache = [];
// 段考選單只依 RPC 結果建立一次，切換班級或成績檢視模式時直接重用。
var teacherTermExamOptionsCache = [];
const TEACHER_TERM_EXAM_COLLATOR = new Intl.Collator("zh-Hant", { numeric: true });

function buildTeacherTermExamOptions(records) {
  const optionsByKey = new Map();
  (Array.isArray(records) ? records : []).forEach(function (item) {
    const year = String(item.academic_year || "");
    const semester = String(item.semester || "");
    const examNumber = Number(item.exam_number);
    const key = JSON.stringify([year, semester, examNumber]);
    if (!optionsByKey.has(key)) {
      optionsByKey.set(key, { key, year, semester, examNumber });
    }
  });
  return Array.from(optionsByKey.values()).sort((a, b) =>
    TEACHER_TERM_EXAM_COLLATOR.compare(a.year, b.year) ||
    (a.semester === "上學期" ? 1 : 2) - (b.semester === "上學期" ? 1 : 2) ||
    a.examNumber - b.examNumber
  );
}
// 依學生、學年度、學期、段考次數及科目建立索引，避免教師頁每次渲染逐筆掃描段考成績。
var teacherTermExamScoresByKey = new Map();

// 依班級建立完整在學名冊索引，讓段考查詢與畫面渲染重用同一份班級學生清單。
var teacherStudentsByClass = new Map();

function buildTeacherStudentsByClass(students) {
  const studentsByClass = new Map();
  (students || []).forEach(function (student) {
    const className = String(student && student.class_name || "");
    if (!className) return;
    if (!studentsByClass.has(className)) studentsByClass.set(className, []);
    studentsByClass.get(className).push(student);
  });
  return studentsByClass;
}

function getTeacherTermExamScoreKey(studentId, year, semester, examNumber, subject) {
  return JSON.stringify([
    String(studentId),
    String(year || ""),
    String(semester || ""),
    Number(examNumber),
    String(subject || "")
  ]);
}

function getTeacherTermExamScore(studentId, selectedExam, subject) {
  if (!selectedExam) return null;
  return teacherTermExamScoresByKey.get(getTeacherTermExamScoreKey(
    studentId,
    selectedExam.year,
    selectedExam.semester,
    selectedExam.examNumber,
    subject
  )) || null;
}
// 教師目前選取的段考學年度／學期／次數。
var teacherSelectedTermExamKey = "";
var teacherSelectedTermClassName = "all";
var teacherSelectedResultView = "weekly";

async function renderTeacherDashboard() {
  // 教師模式啟動時，使尚未完成的家長頁面請求失效。
  parentDashboardRequestId++;
  // 防止快速切換模式時，較晚回來的舊請求覆蓋最新教師畫面。
  const requestId = ++teacherDashboardRequestId;
  document.body.classList.remove("parent-page");
  document.body.classList.add("teacher-page");
  // 教師查詢頁背景直接套用至 html、body 與應用根節點，避免外層畫布沿用深藍背景。
  document.documentElement.style.setProperty("background-color", "#f3f5f8", "important");
  document.body.style.setProperty("background-color", "#f3f5f8", "important");
  appRoot.style.setProperty("background-color", "#f3f5f8", "important");
  showLoading("正在載入教師授課資料……");

  // 先取得教師授課範圍，後續學生與修課查詢只載入相關班級／科目。
  const assignmentsResult = await db
    .from("teacher_assignments")
    .select("id, teacher_id, class_name, subject");
  if (assignmentsResult.error) {
    throw new Error("授課權限讀取失敗：" + assignmentsResult.error.message);
  }
  if (requestId !== teacherDashboardRequestId) return;

  teacherAssignmentsCache = assignmentsResult.data || [];
  if (!teacherAssignmentsCache.length) {
    teacherStudentsCache = [];
    teacherStudentsByClass = new Map();
    teacherExamsCache = [];
    teacherExamsByIdCache = new Map();
    teacherExamOptionsCache = "";
    teacherStudentSubjectsCache = [];
    teacherScoresCache = [];
    teacherTermExamScoresCache = [];
    teacherTermExamOptionsCache = [];
    teacherTermExamScoresByKey = new Map();
    teacherPermittedSubjectsByClass = new Map();
    teacherStudentsByClassSubject = new Map();
    teacherScoresByStudentExamSubject = new Map();
    appRoot.innerHTML =
      "<div class='topbar'><div><h1>小象文教機構｜教師專區 僅供查詢</h1><small>教師專區</small></div>" +
      "<main class='dashboard'><div class='system-message' style='display:block'>目前尚未設定授課權限，請聯絡管理員。</div></main>" +
      buildParentBottomNav();
    bindParentActionButtons();
    return;
  }

  const permittedClassesForQuery = Array.from(new Set(teacherAssignmentsCache.map(item => item.class_name).filter(Boolean)));
  const permittedSubjectsForQuery = Array.from(new Set(teacherAssignmentsCache.map(item => item.subject).filter(Boolean)));
  const results = await Promise.all([
    db.from("students")
      .select("id, class_name, student_code, full_name")
      .eq("is_active", true)
      .in("class_name", permittedClassesForQuery)
      .order("student_code"),
    db.from("exams").select("id, start_date, end_date"),
    db.from("student_subjects")
      .select("student_id, subject")
      .eq("is_active", true)
      .in("subject", permittedSubjectsForQuery)
  ]);

  if (requestId !== teacherDashboardRequestId) return;

  const labels = ["學生資料", "考試資料", "學生修課資料"];
  for (let i = 0; i < results.length; i++) {
    if (results[i].error) {
      throw new Error(labels[i] + "讀取失敗：" + results[i].error.message);
    }
  }

  teacherStudentsCache = results[0].data || [];
  teacherStudentsByClass = buildTeacherStudentsByClass(teacherStudentsCache);
  teacherExamsCache = (results[1].data || []).sort(function (a, b) {
    return String(b.end_date || b.start_date || "").localeCompare(String(a.end_date || a.start_date || ""));
  });
  teacherExamsByIdCache = new Map(teacherExamsCache.map(exam => [String(exam.id), exam]));
  teacherExamOptionsCache = teacherExamsCache.map(function (exam) {
    return "<option value='" + escapeHtml(exam.id) + "'>" +
      escapeHtml(formatDateRange(exam)) + "</option>";
  }).join("");
  teacherStudentSubjectsCache = results[2].data || [];

  // 只查詢有授課權限且學生實際有修習的班級／科目組合；每批最多 200 位學生。
  const activeSubjectsByStudent = new Map();
  teacherStudentSubjectsCache.forEach(function (item) {
    const studentId = String(item.student_id);
    if (!activeSubjectsByStudent.has(studentId)) activeSubjectsByStudent.set(studentId, new Set());
    activeSubjectsByStudent.get(studentId).add(item.subject);
  });

  const teacherScoreQueries = [];
  const teacherAssignmentKeys = new Set();
  teacherAssignmentsCache.forEach(function (assignment) {
    const assignmentKey = JSON.stringify([assignment.class_name, assignment.subject]);
    if (teacherAssignmentKeys.has(assignmentKey)) return;
    teacherAssignmentKeys.add(assignmentKey);

    // 先從班級索引縮小名冊，再檢查修課科目，避免每個授課組合都掃描全校學生。
    const studentIds = (teacherStudentsByClass.get(assignment.class_name) || [])
      .filter(function (student) {
        const activeSubjects = activeSubjectsByStudent.get(String(student.id));
        return activeSubjects && activeSubjects.has(assignment.subject);
      })
      .map(student => String(student.id));

    for (let i = 0; i < studentIds.length; i += 200) {
      const batchIds = studentIds.slice(i, i + 200);
      teacherScoreQueries.push(function () {
        return fetchAllRows(() =>
          db.from("scores")
            .select("id, student_id, exam_id, subject, scope, grade_level, score, correct_count")
            .eq("subject", assignment.subject)
            .in("student_id", batchIds)
            .order("student_id", { ascending: true })
            .order("exam_id", { ascending: true })
            .order("scope", { ascending: true })
            .order("id", { ascending: true })
        );
      });
    }
  });

  const teacherScoreResults = [];
  const teacherScoreConcurrency = 6;
  for (let i = 0; i < teacherScoreQueries.length; i += teacherScoreConcurrency) {
    const batchResults = await Promise.all(
      teacherScoreQueries.slice(i, i + teacherScoreConcurrency).map(query => query())
    );
    // 切換角色或重新載入後，立即停止舊請求，不再追加結果或啟動下一批查詢。
    if (requestId !== teacherDashboardRequestId) return;
    teacherScoreResults.push(...batchResults);
  }

  for (const result of teacherScoreResults) {
    if (result.error) throw new Error("成績資料讀取失敗：" + result.error.message);
  }
  teacherScoresCache = teacherScoreResults.flatMap(result => result.data || []);

  // 段考成績透過 SECURITY DEFINER RPC 讀取，只回傳教師對該學生、該科有授課權限的分數。
  const teacherTermExamQueries = [];
  const termAssignmentKeys = new Set();
  teacherAssignmentsCache.forEach(function (assignment) {
    const assignmentKey = JSON.stringify([assignment.class_name, assignment.subject]);
    if (termAssignmentKeys.has(assignmentKey)) return;
    termAssignmentKeys.add(assignmentKey);
    // 段考查詢以教師授課班級的完整在學名冊為基礎，不以 student_subjects 啟用狀態篩掉已登記成績的學生。
    const studentIds = (teacherStudentsByClass.get(assignment.class_name) || [])
      .map(student => String(student.id));
    for (let i = 0; i < studentIds.length; i += 200) {
      const batchIds = studentIds.slice(i, i + 200);
      teacherTermExamQueries.push(function () {
        return db.rpc("get_teacher_term_exam_scores", {
          p_student_ids: batchIds,
          p_subject: assignment.subject
        });
      });
    }
  });
  const teacherTermExamResults = [];
  for (let i = 0; i < teacherTermExamQueries.length; i += 6) {
    const batchResults = await Promise.all(
      teacherTermExamQueries.slice(i, i + 6).map(query => query())
    );
    if (requestId !== teacherDashboardRequestId) return;
    teacherTermExamResults.push(...batchResults);
  }
  for (const result of teacherTermExamResults) {
    if (result.error) throw new Error("段考成績讀取失敗：" + result.error.message);
  }
  teacherTermExamScoresCache = teacherTermExamResults.flatMap(result => result.data || []);
  teacherTermExamOptionsCache = buildTeacherTermExamOptions(teacherTermExamScoresCache);
  teacherTermExamScoresByKey = new Map();
  teacherTermExamScoresCache.forEach(function (record) {
    const key = getTeacherTermExamScoreKey(
      record.student_id,
      record.academic_year,
      record.semester,
      record.exam_number,
      record.subject
    );
    // 若舊資料存在重複鍵，保留原本 find() 會回傳的第一筆紀錄。
    if (!teacherTermExamScoresByKey.has(key)) teacherTermExamScoresByKey.set(key, record);
  });

  // 教師頁切換考試或班級時重用授課、修課與成績索引，避免每次重新掃描完整快取。
  teacherPermittedSubjectsByClass = new Map();
  teacherAssignmentsCache.forEach(function (item) {
    if (!teacherPermittedSubjectsByClass.has(item.class_name)) {
      teacherPermittedSubjectsByClass.set(item.class_name, new Set());
    }
    teacherPermittedSubjectsByClass.get(item.class_name).add(item.subject);
  });

  teacherStudentsByClassSubject = new Map();
  // 沿用建立成績查詢批次時的修課索引，不再重複掃描 student_subjects。
  teacherStudentsCache.forEach(function (student) {
    const activeSubjects = activeSubjectsByStudent.get(String(student.id));
    if (!activeSubjects) return;
    SUBJECTS.forEach(function (subject) {
      if (!activeSubjects.has(subject)) return;
      const key = JSON.stringify([student.class_name, subject]);
      if (!teacherStudentsByClassSubject.has(key)) teacherStudentsByClassSubject.set(key, []);
      teacherStudentsByClassSubject.get(key).push(student);
    });
  });

  teacherScoresByStudentExamSubject = new Map();
  teacherScoresCache.forEach(function (item) {
    const key = JSON.stringify([String(item.student_id), String(item.exam_id), item.subject]);
    if (!teacherScoresByStudentExamSubject.has(key)) {
      teacherScoresByStudentExamSubject.set(key, []);
    }
    teacherScoresByStudentExamSubject.get(key).push(item);
  });

  teacherSelectedExamId = teacherExamsCache.length ? String(teacherExamsCache[0].id) : "";
  renderTeacherResults();
}

function renderTeacherResults() {
  const examOptions = teacherExamOptionsCache;
  const teacherTermExamOptions = teacherTermExamOptionsCache;
  if (!teacherSelectedTermExamKey || !teacherTermExamOptions.some(item => item.key === teacherSelectedTermExamKey)) {
    teacherSelectedTermExamKey = teacherTermExamOptions.length
      ? teacherTermExamOptions[teacherTermExamOptions.length - 1].key
      : "";
  }
  const teacherTermExamSelectOptions = teacherTermExamOptions.map(item => {
    const semesterLabel = item.semester === "上學期" ? "上" : "下";
    const examLabel = ["", "第一次", "第二次", "第三次"][item.examNumber] || ("第" + item.examNumber + "次");
    return "<option value='" + escapeHtml(item.key) + "'>" + escapeHtml(item.year + "(" + semesterLabel + ")" + examLabel) + "</option>";
  }).join("");

  const selectedExam = teacherExamsByIdCache.get(String(teacherSelectedExamId)) || null;

  const scoreKey = (studentId, examId, subject) =>
    JSON.stringify([String(studentId), String(examId), subject]);

  const permittedClasses = Array.from(teacherPermittedSubjectsByClass.keys());
  const classOrder = ["國一班", "國二班", "國三班"];
  const visibleClasses = classOrder.filter(function (className) {
    return permittedClasses.includes(className) &&
      (!teacherSelectedClassName || teacherSelectedClassName === className);
  });

  const classSections = visibleClasses.map(function (className) {
    const permittedSubjects = teacherPermittedSubjectsByClass.get(className) || new Set();
    const subjects = SUBJECTS.filter(subject => permittedSubjects.has(subject));

    const subjectSections = subjects.map(function (subject) {
      const students = teacherStudentsByClassSubject.get(JSON.stringify([className, subject])) || [];

      const groups = new Map();
      students.forEach(function (student) {
        const studentScores = selectedExam
          ? (teacherScoresByStudentExamSubject.get(scoreKey(student.id, selectedExam.id, subject)) || [])
          : [];

        const records = studentScores.length ? studentScores : [null];
        let showTermScores = true;
        records.forEach(function (score) {
          const scope = score && score.scope
            ? String(score.scope).trim()
            : "尚未登錄範圍";
          if (!groups.has(scope)) groups.set(scope, []);

          let resultText = "<span class='grade-missing'>尚未登錄</span>";
          if (score) {
            if (score.grade_level === "請假" || score.grade_level === "缺考") {
              resultText = gradeTag(score.grade_level);
            } else if (isGrade3Math(student.class_name, subject)) {
              resultText = "<span class='parent-score-number " + scoreClass(score.score, student.class_name, subject) + "'>" +
                escapeHtml(score.score == null ? "—" : score.score) + " 分</span> " + gradeTag(score.grade_level);
            } else if (isGrade3Class(student.class_name)) {
              resultText = "<span class='parent-score-number'>" +
                escapeHtml(score.correct_count == null ? "—" : score.correct_count) + " 題</span> " + gradeTag(score.grade_level);
            } else {
              resultText = "<span class='parent-score-number " + scoreClass(score.score, student.class_name, subject) + "'>" +
                escapeHtml(score.score == null ? "—" : score.score) + " 分</span>";
            }
          }

          groups.get(scope).push({
            student: student,
            resultText: resultText,
            code: String(student.student_code || ""),
            isLeaveOrAbsent: !!(score && (score.grade_level === "請假" || score.grade_level === "缺考")),
            sortScore: !score || score.grade_level === "請假" || score.grade_level === "缺考"
              ? -Infinity
              : Number(isGrade3Class(student.class_name) && !isGrade3Math(student.class_name, subject)
                ? score.correct_count
                : score.score),
            showTermScores: showTermScores
          });
          showTermScores = false;
        });
      });

      const selectedTermExam = teacherTermExamOptions.find(item => item.key === teacherSelectedTermExamKey) || null;
      const renderStudentTermScores = function (student) {
        if (!selectedTermExam) return "<div class='teacher-term-empty'>請選擇段考</div>";
        const record = getTeacherTermExamScore(student.id, selectedTermExam, subject);
        if (!record) return "<div class='teacher-term-empty'>尚無段考成績</div>";
        const termScore = record.score == null ? null : Number(record.score);
        const termScoreClass = termScore !== null && Number.isFinite(termScore) && termScore < 60
          ? " low-score"
          : "";
        return "<div class='teacher-term-scores'><span class='teacher-term-score-item'>" +
          "<span class='parent-score-number" + termScoreClass + "'>" +
          escapeHtml(record.score == null ? "—" : record.score) + " 分</span></span></div>";
      };

      const scopeGroups = Array.from(groups.entries()).map(function (entry) {
        const scope = entry[0];
        const rows = entry[1].sort((a, b) =>
          Number(a.isLeaveOrAbsent) - Number(b.isLeaveOrAbsent) ||
          (b.sortScore - a.sortScore) ||
          teacherStudentCodeCollator.compare(a.code, b.code) ||
          teacherStudentNameCollator.compare(String(a.student.full_name || ""), String(b.student.full_name || ""))
        ).map(function (item) {
          return "<div class='teacher-score-row'>" +
            "<div class='teacher-score-student'>" + escapeHtml(item.student.full_name) +
              "<small>" + escapeHtml(item.student.student_code || "") + "</small></div>" +
            "<div class='teacher-score-value'>" + item.resultText + "</div>" +
          "</div>";
        }).join("");

        return "<section class='teacher-scope-group'>" +
          "<div class='teacher-scope-heading'>" + escapeHtml(scope) + "</div>" +
          "<div class='teacher-score-rows'>" + rows + "</div>" +
        "</section>";
      }).join("");

      return "<section class='teacher-subject-section'>" +
        (scopeGroups || "<div class='empty'>目前沒有修讀此科目的在學學生。</div>") +
      "</section>";
    }).join("");

    return "<section class='panel teacher-class-panel'>" +
      "<h3 class='teacher-class-heading'>" + escapeHtml(className) + "</h3>" +
      (subjectSections || "<div class='empty'>目前沒有授權科目。</div>") +
    "</section>";
  }).join("");

  const classOptions =
    "<option value=''>全部</option>" +
    classOrder.map(className =>
      "<option value='" + escapeHtml(className) + "'>" + escapeHtml(className) + "</option>"
    ).join("");


  let termClassName = teacherSelectedTermClassName;
  const selectedTermExam = teacherTermExamOptions.find(item => item.key === teacherSelectedTermExamKey) || null;
  // 班級選項與學生名冊沿用管理員「段考成績登錄」頁的學年度對應規則。
  const historicalTermClasses = selectedTermExam
    ? getTermExamAvailableClasses(selectedTermExam.year)
    : [];
  const visibleTermClasses = historicalTermClasses.filter(function (historicalClassName) {
    const currentRosterClass = getTermExamCurrentRosterClass(selectedTermExam.year, historicalClassName);
    return currentRosterClass && permittedClasses.includes(currentRosterClass);
  });
  if (termClassName !== "all" && !visibleTermClasses.includes(termClassName)) {
    // 切換學年度後，若原班級在新年度不存在或不屬於授課範圍，回到全部班級。
    termClassName = "all";
    teacherSelectedTermClassName = "all";
  }
  const termClassesToRender = termClassName === "all"
    ? visibleTermClasses
    : [termClassName];
  const termClassSections = termClassesToRender.map(className => {
    const currentRosterClass = getTermExamCurrentRosterClass(selectedTermExam.year, className);
    const classSubjects = teacherPermittedSubjectsByClass.get(currentRosterClass) || new Set();
    const subjectSections = SUBJECTS.filter(subject => classSubjects.has(subject)).map(subject => {
      // 段考名冊依授課班級完整列出；已登記的段考成績不受 student_subjects 狀態影響。
      const students = teacherStudentsByClass.get(currentRosterClass) || [];
      const rows = students.map(student => {
        const record = getTeacherTermExamScore(student.id, selectedTermExam, subject);
        return { student, record };
      }).sort((a, b) => {
        const scoreA = a.record && a.record.score != null && Number.isFinite(Number(a.record.score))
          ? Number(a.record.score) : -Infinity;
        const scoreB = b.record && b.record.score != null && Number.isFinite(Number(b.record.score))
          ? Number(b.record.score) : -Infinity;
        return scoreB - scoreA ||
          teacherStudentCodeCollator.compare(String(a.student.student_code || ""), String(b.student.student_code || "")) ||
          teacherStudentNameCollator.compare(String(a.student.full_name || ""), String(b.student.full_name || ""));
      }).map(({ student, record }) => {
        const termScore = record && record.score != null ? Number(record.score) : null;
        const termScoreClass = termScore !== null && Number.isFinite(termScore) && termScore < 60
          ? " low-score"
          : "";
        const resultText = record
          ? "<span class='parent-score-number" + termScoreClass + "'>" + escapeHtml(record.score == null ? "—" : record.score) + " 分</span>"
          : "<span class='grade-missing'>尚未登錄</span>";
        return "<div class='teacher-score-row'>" +
          "<div class='teacher-score-student'>" + escapeHtml(student.full_name) +
            "<small>" + escapeHtml(student.student_code || "") + "</small></div>" +
          "<div class='teacher-score-value'>" + resultText + "</div>" +
        "</div>";
      }).join("");
      return "<section class='teacher-subject-section'>" +
        "<div class='teacher-score-rows'>" +
          (rows || "<div class='empty'>目前沒有修讀此科目的在學學生。</div>") +
        "</div></section>";
    }).join("");
    return "<section class='panel teacher-class-panel'><h3 class='teacher-class-heading'>" +
      escapeHtml(className) + "</h3>" +
      (subjectSections || "<div class='empty'>目前沒有授權科目。</div>") + "</section>";
  }).join("");
  const isTermView = teacherSelectedResultView === "term";
  const termTitle = selectedTermExam
    ? selectedTermExam.year + "（" + (selectedTermExam.semester === "上學期" ? "上" : "下") + "）" +
      (["", "第一次段考", "第二次段考", "第三次段考"][selectedTermExam.examNumber] || ("第" + selectedTermExam.examNumber + "次段考"))
    : "尚未選擇段考";
  const termViewContent = selectedTermExam
    ? (termClassSections || "<div class='empty'>目前沒有授課權限範圍內的班級。</div>")
    : "<div class='empty'>目前沒有段考資料。</div>";

  appRoot.innerHTML =
    "<div class='topbar'><div><h1>小象文教機構｜教師專區 僅供查詢</h1></div></div>" +
    "<main class='dashboard teacher-dashboard'><div class='tabs teacher-result-tabs'>" +
      "<button type='button' class='tab-btn " + (!isTermView ? "active" : "") + "' id='teacherWeeklyViewButton'>週考成績</button>" +
      "<button type='button' class='tab-btn " + (isTermView ? "active" : "") + "' id='teacherTermViewButton'>段考成績</button></div>" +
      "<div class='toolbar teacher-toolbar'>" +
      (isTermView
        ? "<div class='teacher-filter-group'><label for='teacherTermExamSelect'><strong>段考</strong></label><select id='teacherTermExamSelect'>" + (teacherTermExamSelectOptions || "<option value=''>目前沒有段考資料</option>") + "</select></div>" +
          "<div class='teacher-filter-group'><label for='teacherTermClassSelect'><strong>班級</strong></label><select id='teacherTermClassSelect'>" +
          "<option value='all'>全部班級</option>" +
          visibleTermClasses.map(name => "<option value='" + escapeHtml(name) + "'>" + escapeHtml(name) + "</option>").join("") +
          "</select></div>"
        : "<div class='teacher-filter-group'><label for='teacherExamSelect'><strong>考試週期</strong></label><select id='teacherExamSelect'>" + (examOptions || "<option value=''>目前沒有考試週期</option>") + "</select></div>" +
          "<div class='teacher-filter-group'><label for='teacherClassSelect'><strong>班級</strong></label><select id='teacherClassSelect'>" + classOptions + "</select></div>") +
      "<button class='btn btn-secondary' id='teacherRefreshButton'>重新整理</button></div>" +
    (isTermView ? termViewContent : ((selectedExam ? "<p class='muted'>目前顯示：" + escapeHtml(formatDateRange(selectedExam)) + "</p>" : "") +
    (classSections || "<div class='empty'>目前選擇的班級沒有授權範圍內的在學學生。</div>"))) +
    "</main><div class='footer'>© 小象文教機構</div>" +
    buildParentBottomNav();

  bindParentActionButtons();
  if ($("teacherWeeklyViewButton")) $("teacherWeeklyViewButton").addEventListener("click", function () {
    teacherSelectedResultView = "weekly";
    renderTeacherResults();
  });
  if ($("teacherTermViewButton")) $("teacherTermViewButton").addEventListener("click", function () {
    teacherSelectedResultView = "term";
    if (!teacherSelectedTermClassName) teacherSelectedTermClassName = "all";
    renderTeacherResults();
  });
  if ($("teacherTermClassSelect")) {
    $("teacherTermClassSelect").value = teacherSelectedTermClassName;
    $("teacherTermClassSelect").addEventListener("change", function () {
      teacherSelectedTermClassName = this.value;
      renderTeacherResults();
    });
  }
  if ($("teacherTermExamSelect")) {
    $("teacherTermExamSelect").value = teacherSelectedTermExamKey;
    $("teacherTermExamSelect").addEventListener("change", function () {
      teacherSelectedTermExamKey = this.value;
      renderTeacherResults();
    });
  }
  if ($("teacherExamSelect")) {
    $("teacherExamSelect").value = teacherSelectedExamId;
    $("teacherExamSelect").addEventListener("change", function () {
      teacherSelectedExamId = this.value;
      renderTeacherResults();
    });
  }
  if ($("teacherClassSelect")) {
    $("teacherClassSelect").value = teacherSelectedClassName;
    $("teacherClassSelect").addEventListener("change", function () {
      teacherSelectedClassName = this.value;
      renderTeacherResults();
    });
  }
  $("teacherRefreshButton").addEventListener("click", async function () {
    await renderDashboard();
  });
}

function resetTeacherDashboardStateAfterLogout() {
  teacherDashboardRequestId++;
  teacherAssignmentsCache = [];
  teacherStudentsCache = [];
  teacherStudentsByClass = new Map();
  teacherExamsCache = [];
  teacherExamsByIdCache = new Map();
  teacherExamOptionsCache = "";
  teacherScoresCache = [];
  teacherTermExamScoresCache = [];
  teacherTermExamOptionsCache = [];
  teacherStudentSubjectsCache = [];
  teacherPermittedSubjectsByClass = new Map();
  teacherStudentsByClassSubject = new Map();
  teacherScoresByStudentExamSubject = new Map();
  teacherSelectedExamId = "";
  teacherSelectedTermExamKey = "";
  teacherSelectedTermClassName = "all";
  teacherSelectedResultView = "weekly";
  teacherSelectedClassName = "";
}

