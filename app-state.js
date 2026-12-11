/* ==================================================
   小象文教機構｜共用工作階段與資料快取重設
   僅管理跨功能共用狀態；各功能模組自行重設其內部狀態。
   ================================================== */

function resetSharedAppStateAfterLogout() {
  // 先讓所有共用資料請求失效，再清空共用資料快取。
  appSessionGeneration++;
  dashboardRenderRequestId++;

  currentUser = null;
  currentProfile = null;
  // 清除家長端跨模組學生快取，避免登出後保留前一個帳號的學生資料。
  window.parentDashboardStudentCache = null;
  profileRolesCache = [];
  teacherRoleIdsCache = new Set();

  studentsCache = [];
  examsCache = [];
  rebuildExamIndexes();
  profilesCache = [];
  rebuildAdminEntityIndexes();

  scoresCache = [];
  rebuildScoresByIdCache();
  invalidateAdminHighestPreviewCache();
  missingExclusionsCache = [];

  guardianLinksCache = [];
  rebuildGuardianBindingIndexes();
  studentSubjectsCache = [];
  rebuildActiveSubjectsByStudentCache();

  teacherProfilesCache = [];
  teacherProfilesByIdCache = new Map();

  // 清除管理頁跨頁籤資料快取，避免登出後殘留前一個帳號的資料。
  if (typeof termExamRecordsCache !== "undefined") termExamRecordsCache = null;
  if (typeof loginLogsDataCache !== "undefined") loginLogsDataCache = null;
  if (typeof loginProfilesDataCache !== "undefined") loginProfilesDataCache.clear();
  if (typeof studentReviewDataCache !== "undefined") studentReviewDataCache.clear();
}
