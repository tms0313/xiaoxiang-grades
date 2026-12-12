-- Add indexes for foreign-key columns used by monthly attendance review and weekly score entry ownership.
-- These indexes support joins and referenced-row maintenance as the tables grow.

CREATE INDEX IF NOT EXISTS monthly_attendance_review_records_student_id_idx
  ON public.monthly_attendance_review_records USING btree (student_id);

CREATE INDEX IF NOT EXISTS weekly_score_entries_created_by_idx
  ON public.weekly_score_entries USING btree (created_by);

CREATE INDEX IF NOT EXISTS weekly_score_entries_updated_by_idx
  ON public.weekly_score_entries USING btree (updated_by);
