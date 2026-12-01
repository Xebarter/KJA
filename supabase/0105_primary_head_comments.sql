-- Persistent primary head-teacher remarks.
-- Survive cancel / re-prepare of draft report_cards. Run after 0095. Safe to re-run.

begin;

create table if not exists public.primary_head_comments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  term_id uuid not null references public.fee_terms (id) on delete cascade,
  campus text not null default 'Kitante',
  class_code text,
  stream text not null default '',
  comment text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  unique (student_id, term_id)
);

create index if not exists primary_head_comments_term_idx
  on public.primary_head_comments (term_id);
create index if not exists primary_head_comments_class_idx
  on public.primary_head_comments (term_id, class_code, stream);

comment on table public.primary_head_comments is
  'Primary head-teacher remarks that persist independently of report_cards preparation.';

alter table public.primary_head_comments enable row level security;

drop policy if exists primary_head_comments_staff on public.primary_head_comments;
create policy primary_head_comments_staff on public.primary_head_comments
  for all to authenticated
  using ((select public.is_academics_staff()))
  with check ((select public.is_academics_staff()));

drop policy if exists primary_head_comments_teacher_read on public.primary_head_comments;
create policy primary_head_comments_teacher_read on public.primary_head_comments
  for select to authenticated
  using (
    (select public.is_linked_teacher())
    and public.is_class_teacher(term_id, class_code, stream, campus)
  );

drop policy if exists primary_head_comments_teacher_write on public.primary_head_comments;
create policy primary_head_comments_teacher_write on public.primary_head_comments
  for all to authenticated
  using (
    (select public.is_linked_teacher())
    and public.is_class_teacher(term_id, class_code, stream, campus)
  )
  with check (
    (select public.is_linked_teacher())
    and public.is_class_teacher(term_id, class_code, stream, campus)
  );

grant select, insert, update, delete on public.primary_head_comments to authenticated;

insert into public.primary_head_comments (
  student_id, term_id, campus, class_code, stream, comment, updated_at
)
select
  rc.student_id,
  rc.term_id,
  coalesce(nullif(trim(rc.campus), ''), 'Kitante'),
  rc.class_code,
  coalesce(rc.stream, ''),
  nullif(trim(rc.head_comment), ''),
  coalesce(rc.updated_at, now())
from public.report_cards rc
where nullif(trim(rc.head_comment), '') is not null
  and rc.class_code in ('P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7')
on conflict (student_id, term_id) do update
  set
    comment = excluded.comment,
    campus = excluded.campus,
    class_code = excluded.class_code,
    stream = excluded.stream,
    updated_at = greatest(public.primary_head_comments.updated_at, excluded.updated_at)
  where public.primary_head_comments.comment is distinct from excluded.comment
     or public.primary_head_comments.comment is null;

commit;
