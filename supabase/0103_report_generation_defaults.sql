-- Per-term, per-campus default report card arrangement (title, assessment selection, order, and shares).
-- Saved from the Generate report cards dialog so staff do not repeat setup across classes.
-- Safe to re-run.

begin;

create table if not exists public.report_generation_defaults (
  id uuid primary key default gen_random_uuid(),
  term_id uuid not null references public.fee_terms (id) on delete cascade,
  campus text not null,
  report_title text not null default 'End of Term Report',
  sets jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  unique (term_id, campus)
);

create index if not exists report_generation_defaults_term_idx
  on public.report_generation_defaults (term_id);

comment on table public.report_generation_defaults is
  'Default report card title, assessment arrangement, and percentage shares saved per term and campus.';

alter table public.report_generation_defaults enable row level security;

drop policy if exists report_generation_defaults_staff on public.report_generation_defaults;
create policy report_generation_defaults_staff on public.report_generation_defaults
  for all to authenticated
  using ((select public.is_academics_staff()))
  with check ((select public.is_academics_staff()));

drop policy if exists report_generation_defaults_teacher_read on public.report_generation_defaults;
create policy report_generation_defaults_teacher_read on public.report_generation_defaults
  for select to authenticated
  using ((select public.is_linked_teacher()));

grant select, insert, update, delete on public.report_generation_defaults to authenticated;

commit;
