CREATE TABLE IF NOT EXISTS public.monthly_attendance_review_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guardian_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  report_month date NOT NULL CHECK (EXTRACT(DAY FROM report_month) = 1),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT monthly_attendance_review_records_unique
    UNIQUE (guardian_id, student_id, report_month)
);

CREATE INDEX IF NOT EXISTS monthly_attendance_review_records_month_idx
  ON public.monthly_attendance_review_records (report_month DESC, student_id);

ALTER TABLE public.monthly_attendance_review_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.monthly_attendance_review_records FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.monthly_attendance_review_records TO authenticated;

DROP POLICY IF EXISTS monthly_attendance_review_parent_select
  ON public.monthly_attendance_review_records;
CREATE POLICY monthly_attendance_review_parent_select
  ON public.monthly_attendance_review_records
  FOR SELECT TO authenticated
  USING (
    guardian_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.guardian_students gs
      WHERE gs.guardian_id = (SELECT auth.uid())
        AND gs.student_id = monthly_attendance_review_records.student_id
    )
  );

DROP POLICY IF EXISTS monthly_attendance_review_parent_insert
  ON public.monthly_attendance_review_records;
CREATE POLICY monthly_attendance_review_parent_insert
  ON public.monthly_attendance_review_records
  FOR INSERT TO authenticated
  WITH CHECK (
    guardian_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.guardian_students gs
      WHERE gs.guardian_id = (SELECT auth.uid())
        AND gs.student_id = monthly_attendance_review_records.student_id
    )
  );

DROP POLICY IF EXISTS monthly_attendance_review_admin_select
  ON public.monthly_attendance_review_records;
CREATE POLICY monthly_attendance_review_admin_select
  ON public.monthly_attendance_review_records
  FOR SELECT TO authenticated
  USING (public.is_admin());

COMMENT ON TABLE public.monthly_attendance_review_records IS
  '家長每月整月出缺席統計的實際檢閱紀錄，與週成績檢閱紀錄完全分開。';
