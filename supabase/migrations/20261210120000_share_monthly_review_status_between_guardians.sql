-- Allow a parent to see the monthly review status for a student
-- when any guardian account linked to that same student has completed it.
-- INSERT remains restricted to the currently authenticated guardian.
DROP POLICY IF EXISTS monthly_attendance_review_parent_select
  ON public.monthly_attendance_review_records;

CREATE POLICY monthly_attendance_review_parent_select
  ON public.monthly_attendance_review_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.guardian_students gs
      WHERE gs.guardian_id = (SELECT auth.uid())
        AND gs.student_id = monthly_attendance_review_records.student_id
    )
  );

-- Expose only the fields required by parent/admin review screens.
-- Keep guardian_id and the internal row id unavailable through direct SELECT.
REVOKE SELECT, INSERT ON TABLE public.monthly_attendance_review_records FROM authenticated;
GRANT SELECT (student_id, report_month, reviewed_at)
  ON TABLE public.monthly_attendance_review_records TO authenticated;
GRANT INSERT (guardian_id, student_id, report_month)
  ON TABLE public.monthly_attendance_review_records TO authenticated;
