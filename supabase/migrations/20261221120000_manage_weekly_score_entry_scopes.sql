-- Safely rename or remove a saved weekly score scope.
-- Rename updates linked scores in the same transaction; removal is allowed only
-- when no score rows exist for this exam/class/subject/scope.
create or replace function public.rename_weekly_score_entry_scope(
  p_exam_id uuid,
  p_class_name text,
  p_subject text,
  p_old_scope text,
  p_new_scope text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  entry_id uuid;
begin
  if actor_id is null then
    raise exception '請先登入。';
  end if;
  if length(btrim(coalesce(p_new_scope, ''))) = 0 then
    raise exception '考試範圍不可空白。';
  end if;
  if not (
    public.is_admin()
    or exists (
      select 1 from public.teacher_assignments ta
      where ta.teacher_id = actor_id
        and ta.class_name = p_class_name
        and ta.subject = p_subject
    )
  ) then
    raise exception '沒有修改此班級與科目的權限。';
  end if;

  select id into entry_id
  from public.weekly_score_entries
  where exam_id = p_exam_id
    and class_name = p_class_name
    and subject = p_subject
    and scope = p_old_scope
  for update;

  if entry_id is null then
    raise exception '找不到原本儲存的考試範圍，請重新整理後再試。';
  end if;

  if exists (
    select 1 from public.weekly_score_entries
    where exam_id = p_exam_id
      and class_name = p_class_name
      and subject = p_subject
      and scope = btrim(p_new_scope)
      and id <> entry_id
  ) then
    raise exception '相同考試週期、班級及科目已存在這個範圍，請更換名稱。';
  end if;

  if exists (
    select 1
    from public.scores old_score
    join public.students student on student.id = old_score.student_id
    join public.scores new_score
      on new_score.student_id = old_score.student_id
      and new_score.exam_id = old_score.exam_id
      and new_score.subject = old_score.subject
      and new_score.scope = btrim(p_new_scope)
    where old_score.exam_id = p_exam_id
      and old_score.subject = p_subject
      and coalesce(old_score.scope, '') = p_old_scope
      and student.class_name = p_class_name
  ) then
    raise exception '部分學生已存在新範圍的成績，為避免覆蓋資料，請先處理重複成績後再修改。';
  end if;

  if not public.is_admin() and exists (
    select 1
    from public.scores score
    join public.students student on student.id = score.student_id
    where score.exam_id = p_exam_id
      and score.subject = p_subject
      and coalesce(score.scope, '') = p_old_scope
      and student.class_name = p_class_name
  ) then
    raise exception '這個範圍已有學生成績；教師帳號不能修改既有成績的範圍，請由管理者處理。';
  end if;

  update public.scores score
  set scope = btrim(p_new_scope)
  where score.exam_id = p_exam_id
    and score.subject = p_subject
    and coalesce(score.scope, '') = p_old_scope
    and exists (
      select 1 from public.students student
      where student.id = score.student_id
        and student.class_name = p_class_name
    );

  update public.weekly_score_entries
  set scope = btrim(p_new_scope),
      updated_by = actor_id,
      updated_at = now()
  where id = entry_id;
end;
$$;

create or replace function public.delete_weekly_score_entry_scope(
  p_exam_id uuid,
  p_class_name text,
  p_subject text,
  p_scope text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  entry_id uuid;
begin
  if actor_id is null then
    raise exception '請先登入。';
  end if;
  if not (
    public.is_admin()
    or exists (
      select 1 from public.teacher_assignments ta
      where ta.teacher_id = actor_id
        and ta.class_name = p_class_name
        and ta.subject = p_subject
    )
  ) then
    raise exception '沒有移除此班級與科目範圍的權限。';
  end if;

  select id into entry_id
  from public.weekly_score_entries
  where exam_id = p_exam_id
    and class_name = p_class_name
    and subject = p_subject
    and scope = p_scope
  for update;

  if entry_id is null then
    raise exception '找不到要移除的考試範圍，請重新整理後再試。';
  end if;

  if exists (
    select 1
    from public.scores score
    join public.students student on student.id = score.student_id
    where score.exam_id = p_exam_id
      and score.subject = p_subject
      and coalesce(score.scope, '') = p_scope
      and student.class_name = p_class_name
  ) then
    raise exception '這個範圍已有學生登錄成績，為保護成績資料，不能直接移除；請使用「修改範圍」。';
  end if;

  delete from public.weekly_score_entries where id = entry_id;
end;
$$;

revoke all on function public.rename_weekly_score_entry_scope(uuid, text, text, text, text) from public, anon;
revoke all on function public.delete_weekly_score_entry_scope(uuid, text, text, text) from public, anon;
grant execute on function public.rename_weekly_score_entry_scope(uuid, text, text, text, text) to authenticated;
grant execute on function public.delete_weekly_score_entry_scope(uuid, text, text, text) to authenticated;
