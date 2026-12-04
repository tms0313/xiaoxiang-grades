-- 教師成績檢閱：安全讀取教師有授課權限的段考單科成績。
-- 不開放 term_exam_scores 整張資料表給教師，避免同一筆資料的其他科目欄位外洩。
CREATE OR REPLACE FUNCTION public.get_teacher_term_exam_scores(
  p_student_ids uuid[],
  p_subject text
)
RETURNS TABLE (
  student_id uuid,
  subject text,
  academic_year text,
  semester text,
  exam_number integer,
  score numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    t.student_id,
    p_subject,
    t.academic_year,
    t.semester,
    t.exam_number,
    CASE p_subject
      WHEN '國文' THEN t.subject_chinese
      WHEN '英文' THEN t.subject_english
      WHEN '數學' THEN t.subject_math
      WHEN '自然' THEN t.subject_natural
      ELSE NULL
    END AS score
  FROM public.term_exam_scores AS t
  WHERE COALESCE(public.has_app_role(auth.uid(), 'teacher'), false)
    AND p_subject = ANY (ARRAY['國文', '英文', '數學', '自然']::text[])
    AND t.student_id = ANY (COALESCE(p_student_ids, ARRAY[]::uuid[]))
    AND public.teacher_can_view_subject(t.student_id, p_subject)
    AND CASE p_subject
      WHEN '國文' THEN t.subject_chinese
      WHEN '英文' THEN t.subject_english
      WHEN '數學' THEN t.subject_math
      WHEN '自然' THEN t.subject_natural
      ELSE NULL
    END IS NOT NULL
  ORDER BY t.academic_year DESC, t.semester, t.exam_number;
$function$;

REVOKE ALL ON FUNCTION public.get_teacher_term_exam_scores(uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_teacher_term_exam_scores(uuid[], text) TO authenticated;
