-- Allow a guardian with at least one linked student to read the exam calendar.
-- Exam rows must remain visible even when the linked student has no score row,
-- so the parent dashboard can render the released week with "本週無成績".
drop policy if exists exams_guardian_read on public.exams;

create policy exams_guardian_read
on public.exams
for select
to authenticated
using (
  exists (
    select 1
    from public.guardian_students g
    where g.guardian_id = (select auth.uid())
  )
);
