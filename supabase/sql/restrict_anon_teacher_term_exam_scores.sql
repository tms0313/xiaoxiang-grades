-- 小象成績查詢系統：限制教師段考成績 RPC 的匿名執行權限
--
-- 此 RPC 僅由已登入教師儀表板呼叫；函式本身亦會驗證教師角色與授課班級。
-- 移除 anon 的直接 EXECUTE 權限，保留 authenticated 教師呼叫權限。
-- 不變更函式內容、RLS、資料表或既有教師查詢流程。

REVOKE EXECUTE
ON FUNCTION public.get_teacher_term_exam_scores(uuid[], text)
FROM anon;

-- authenticated 權限維持既有設定，不在此腳本中重設或擴大。
