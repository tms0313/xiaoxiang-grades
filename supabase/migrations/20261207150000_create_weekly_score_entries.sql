-- 週考成績預先登錄：考試範圍與登錄狀態獨立於實際分數保存。
-- 家長端不讀取此表；所有列僅限管理員或具備對應班級／科目授課權限的教師。
create table if not exists public.weekly_score_entries (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  class_name text not null check (class_name = any (array['國一班','國二班','國三班']::text[])),
  subject text not null check (subject = any (array['國文','英文','數學','自然']::text[])),
  scope text not null check (length(btrim(scope)) > 0),
  status text not null default 'draft' check (status = any (array['draft','in_progress','completed']::text[])),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exam_id, class_name, subject, scope)
);

create index if not exists weekly_score_entries_exam_class_subject_idx
  on public.weekly_score_entries (exam_id, class_name, subject);

alter table public.weekly_score_entries enable row level security;
grant select, insert, update, delete on public.weekly_score_entries to authenticated;

create policy "weekly_score_entries_staff_select"
on public.weekly_score_entries for select to authenticated
using (
  public.is_admin()
  or exists (
    select 1 from public.teacher_assignments ta
    where ta.teacher_id = (select auth.uid())
      and ta.class_name = weekly_score_entries.class_name
      and ta.subject = weekly_score_entries.subject
  )
);

create policy "weekly_score_entries_staff_insert"
on public.weekly_score_entries for insert to authenticated
with check (
  created_by = (select auth.uid())
  and updated_by = (select auth.uid())
  and (
    public.is_admin()
    or exists (
      select 1 from public.teacher_assignments ta
      where ta.teacher_id = (select auth.uid())
        and ta.class_name = weekly_score_entries.class_name
        and ta.subject = weekly_score_entries.subject
    )
  )
);

create policy "weekly_score_entries_staff_update"
on public.weekly_score_entries for update to authenticated
using (
  public.is_admin()
  or exists (
    select 1 from public.teacher_assignments ta
    where ta.teacher_id = (select auth.uid())
      and ta.class_name = weekly_score_entries.class_name
      and ta.subject = weekly_score_entries.subject
  )
)
with check (
  updated_by = (select auth.uid())
  and (
    public.is_admin()
    or exists (
      select 1 from public.teacher_assignments ta
      where ta.teacher_id = (select auth.uid())
        and ta.class_name = weekly_score_entries.class_name
        and ta.subject = weekly_score_entries.subject
    )
  )
);

create policy "weekly_score_entries_staff_delete"
on public.weekly_score_entries for delete to authenticated
using (
  public.is_admin()
  or exists (
    select 1 from public.teacher_assignments ta
    where ta.teacher_id = (select auth.uid())
      and ta.class_name = weekly_score_entries.class_name
      and ta.subject = weekly_score_entries.subject
  )
);
