-- Term behavior (conduct) and clubs captured from the marks workbook before report cards exist.
-- Report preparation copies these onto draft cards that do not already have a value.
-- Safe to re-run.

begin;

create table if not exists public.primary_term_discipline (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  term_id uuid not null references public.fee_terms (id) on delete cascade,
  campus text not null default 'Kitante',
  class_code text,
  stream text not null default '',
  conduct text,
  clubs text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  unique (student_id, term_id)
);

create index if not exists primary_term_discipline_term_idx
  on public.primary_term_discipline (term_id);
create index if not exists primary_term_discipline_class_idx
  on public.primary_term_discipline (term_id, class_code, stream);

comment on table public.primary_term_discipline is
  'Term behavior rating and clubs list saved from the marks workbook, including before report cards are prepared.';

alter table public.primary_term_discipline enable row level security;

drop policy if exists primary_term_discipline_staff on public.primary_term_discipline;
create policy primary_term_discipline_staff on public.primary_term_discipline
  for all to authenticated
  using ((select public.is_academics_staff()))
  with check ((select public.is_academics_staff()));

drop policy if exists primary_term_discipline_teacher_write on public.primary_term_discipline;
create policy primary_term_discipline_teacher_write on public.primary_term_discipline
  for all to authenticated
  using (
    (select public.is_linked_teacher())
    and public.is_class_teacher(term_id, class_code, stream, campus)
  )
  with check (
    (select public.is_linked_teacher())
    and public.is_class_teacher(term_id, class_code, stream, campus)
  );

grant select, insert, update, delete on public.primary_term_discipline to authenticated;

commit;
