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
