/* ==================================================
   小象文教機構｜管理員資料載入與索引
   依賴 app.js 提供的 db、快取狀態及 app-utils.js 共用工具。
   本檔在 app.js 前載入；函式只於 initializeApp 啟動後呼叫。
   ================================================== */

function hasLatestExamReachedReleaseTime(exam) {
  return isExamReleasedAt(exam, new Date());
}

async function cleanupOldMissingExclusions() {
  const sessionGeneration = appSessionGeneration;
  // 僅保留日期最新的兩個週考週期；第三週起的舊提醒資料自動清除。
  const datedExams = examsByDateDescCache.filter(exam => exam.start_date || exam.end_date);
  if (datedExams.length <= 2 || !missingExclusionsCache.length) return;

  const retainedExamIds = new Set(datedExams.slice(0, 2).map(exam => String(exam.id)));
  const expiredExamIds = new Set(
    missingExclusionsCache
      .map(item => String(item.exam_id))
      .filter(examId => !retainedExamIds.has(examId))
  );
  if (!expiredExamIds.size) return;

  const result = await db.from("score_missing_exclusions")
    .delete()
    .in("exam_id", Array.from(expiredExamIds));

  if (result.error) throw result.error;
  if (sessionGeneration !== appSessionGeneration) return;

  // 同步更新前端快取，避免畫面繼續顯示已清除的舊提醒。
  missingExclusionsCache = missingExclusionsCache.filter(
    item => !expiredExamIds.has(String(item.exam_id))
  );
}

async function loadAdminData() {
  const sessionGeneration = appSessionGeneration;
  const sessionUserId = currentUser && currentUser.id;
  const scoreCacheRevisionAtStart = scoresCacheRevision;
  const adminLoadStartedAt = performance.now();
  const adminQueriesStartedAt = performance.now();
  const measureAdminQuery = async (name, queryFactory) => {
    const startedAt = performance.now();
    const result = await fetchAllRows(queryFactory);
    return { ...result, elapsedMs: performance.now() - startedAt, metricName: name };
  };
  // profiles 原本分別查詢家長、教師及全部帳號；合併為一次讀取，降低後台啟動時的重複請求。
  const results = await Promise.all([
    measureAdminQuery("學生資料", () => db.from("students").select("id, student_code, full_name, class_name, is_active").order("id", { ascending: true })),
    measureAdminQuery("考試資料", () => db.from("exams").select("id, title, start_date, end_date").order("id", { ascending: true })),
    measureAdminQuery("全部帳號", () => db.from("profiles").select("id, role, display_name, email, phone").order("id", { ascending: true })),
    measureAdminQuery("成績資料", () => db.from("scores").select("id, student_id, exam_id, subject, scope, score, correct_count, grade_level").order("id", { ascending: true })),
    measureAdminQuery("家長綁定資料", () => db.from("guardian_students").select("guardian_id, student_id").order("guardian_id", { ascending: true }).order("student_id", { ascending: true })),
    measureAdminQuery("學生修課資料", () => db.from("student_subjects").select("student_id, subject, is_active").order("student_id", { ascending: true }).order("subject", { ascending: true })),
    measureAdminQuery("教師授課權限", () => db.from("teacher_assignments").select("id, teacher_id, class_name, subject").order("id", { ascending: true })),
    measureAdminQuery("額外身分資料", () => db.from("profile_roles").select("user_id, role").eq("role", "teacher").order("user_id", { ascending: true })),
    measureAdminQuery("未登錄排除資料", () => db.from("score_missing_exclusions").select("id, exam_id, student_id, subject, scope").order("id", { ascending: true }))
  ]);
  // 登出或切換帳號後，丟棄舊帳號尚未完成的查詢結果。
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;
  const adminQueriesMs = performance.now() - adminQueriesStartedAt;

  const names = ["學生資料", "考試資料", "全部帳號", "成績資料", "家長綁定資料", "學生修課資料", "教師授課權限", "額外身分資料", "未登錄排除資料"];

  for (let i = 0; i < results.length; i++) {
    if (results[i].error) {
      throw new Error(names[i] + "讀取失敗：" + results[i].error.message);
    }
  }

  const allProfiles = results[2].data || [];
  // 登入紀錄頁重用本次完整帳號查詢結果，避免開啟頁面時再查一次 profiles。
  primeLoginProfilesDataCache(allProfiles);
  studentsCache = results[0].data || [];
  examsCache = results[1].data || [];
  rebuildExamIndexes();
  // 若查詢期間已有成績寫入或其他快取更新，不套用這份可能過期的整表查詢結果。
  if (isScoreCacheRevisionCurrent(scoreCacheRevisionAtStart)) {
    scoresCache = results[3].data || [];
    rebuildScoresByIdCache();
    invalidateAdminHighestPreviewCache();
  }
  guardianLinksCache = results[4].data || [];
  rebuildGuardianBindingIndexes();
  studentSubjectsCache = results[5].data || [];
  rebuildActiveSubjectsByStudentCache();
  teacherAssignmentsCache = results[6].data || [];
  profileRolesCache = results[7].data || [];
  teacherRoleIdsCache = new Set(profileRolesCache.filter(item => item.role === "teacher").map(item => String(item.user_id)));
  missingExclusionsCache = results[8].data || [];

  // 一次走訪帳號資料，同時建立家長清單與教師索引，避免重複 filter 全表。
  const additionalTeacherIds = new Set(profileRolesCache.map(item => String(item.user_id)));
  const parentProfiles = [];
  const teacherMap = new Map();
  allProfiles.forEach(profile => {
    const profileId = String(profile.id);
    if (profile.role === "parent") parentProfiles.push(profile);
    if (profile.role === "teacher") {
      teacherMap.set(profileId, {
        ...profile,
        isAdditionalTeacherRole: false
      });
    }
    if (additionalTeacherIds.has(profileId)) {
      teacherMap.set(profileId, {
        ...profile,
        isAdditionalTeacherRole: true
      });
    }
  });
  profilesCache = parentProfiles;
  rebuildAdminEntityIndexes();
  teacherProfilesCache = Array.from(teacherMap.values());
  teacherProfilesByIdCache = new Map(teacherProfilesCache.map(profile => [String(profile.id), profile]));

  // 每次載入管理資料時，將已排除提醒的保存範圍限制在最近兩個週考週期。
  try {
    await cleanupOldMissingExclusions();
  } catch (error) {
    console.error("清除兩週以外的已排除提醒失敗：", error);
  }
  if (!isCurrentAppSession(sessionGeneration, sessionUserId)) return;

  adminDataLoadMetrics = {
    queryMs: adminQueriesMs,
    totalMs: performance.now() - adminLoadStartedAt,
    students: studentsCache.length,
    exams: examsCache.length,
    scores: scoresCache.length,
    queryBreakdown: results.map(result => ({
      name: result.metricName,
      elapsedMs: result.elapsedMs,
      rows: (result.data || []).length
    }))
  };
}
