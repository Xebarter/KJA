-- Report-card initials typed per class and subject (overrides the teacher's own initials),
-- and allow a subject row to hold initials without a linked teaching_staff record.
-- Run after 0101. Safe to re-run.

begin;

alter table public.subject_teachers
  add column if not exists initials text;

comment on column public.subject_teachers.initials is
  'Initials printed on report cards for this class and subject. Overrides teaching_staff.initials.';

alter table public.subject_teachers
  alter column staff_id drop not null;

alter table public.subject_teachers
  drop constraint if exists subject_teachers_staff_or_initials_check;

alter table public.subject_teachers
  add constraint subject_teachers_staff_or_initials_check
  check (staff_id is not null or coalesce(btrim(initials), '') <> '');

notify pgrst, 'reload schema';

commit;
