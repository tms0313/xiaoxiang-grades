-- Parent review UI reads existing review state and inserts the guardian's review.
-- RLS policies restrict SELECT/INSERT to the linked guardian; admin SELECT is also preserved.
GRANT SELECT, INSERT ON TABLE public.monthly_attendance_review_records TO authenticated;
