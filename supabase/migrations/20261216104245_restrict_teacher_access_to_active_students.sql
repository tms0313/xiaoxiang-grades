CREATE OR REPLACE FUNCTION public.teacher_can_view_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    COALESCE(
      public.has_app_role(auth.uid(), 'teacher'),
      false
    )
    AND EXISTS (
      SELECT 1
      FROM public.students s
      JOIN public.teacher_assignments ta
        ON ta.class_name = s.class_name
      JOIN public.student_subjects ss
        ON ss.student_id = s.id
       AND ss.subject = ta.subject
       AND ss.is_active = true
      WHERE s.id = p_student_id
        AND s.is_active = true
        AND ta.teacher_id = auth.uid()
    );
$function$;

CREATE OR REPLACE FUNCTION public.teacher_can_view_subject(p_student_id uuid, p_subject text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    COALESCE(
      public.has_app_role(auth.uid(), 'teacher'),
      false
    )
    AND EXISTS (
      SELECT 1
      FROM public.students s
      JOIN public.teacher_assignments ta
        ON ta.class_name = s.class_name
       AND ta.subject = p_subject
      JOIN public.student_subjects ss
        ON ss.student_id = s.id
       AND ss.subject = p_subject
       AND ss.is_active = true
      WHERE s.id = p_student_id
        AND s.is_active = true
        AND ta.teacher_id = auth.uid()
    );
$function$;

CREATE OR REPLACE FUNCTION public.get_teacher_term_exam_scores(p_student_ids uuid[], p_subject text)
RETURNS TABLE(student_id uuid, subject text, academic_year text, semester text, exam_number integer, score numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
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
    AND EXISTS (
      SELECT 1
      FROM public.students AS s
      JOIN public.teacher_assignments AS ta
        ON ta.class_name = s.class_name
       AND ta.subject = p_subject
      WHERE s.id = t.student_id
        AND s.is_active = true
        AND ta.teacher_id = auth.uid()
    )
    AND CASE p_subject
      WHEN '國文' THEN t.subject_chinese
      WHEN '英文' THEN t.subject_english
      WHEN '數學' THEN t.subject_math
      WHEN '自然' THEN t.subject_natural
      ELSE NULL
    END IS NOT NULL
  ORDER BY t.academic_year DESC, t.semester, t.exam_number;
$function$;
