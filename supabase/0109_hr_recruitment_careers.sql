-- Full HR recruitment ↔ careers parity: rich opening body, salary/start/apply email,
-- larger application document allowance, HR media upload for TipTap images.
-- Safe to re-run.

begin;

-- ---------------------------------------------------------------- openings parity with public vacancies

alter table public.hr_job_openings
  add column if not exists body text not null default '';

alter table public.hr_job_openings
  add column if not exists salary text not null default '';

alter table public.hr_job_openings
  add column if not exists start_date date;

alter table public.hr_job_openings
  add column if not exists apply_email text not null default '';

-- ---------------------------------------------------------------- application documents: up to 6 (1 CV + 5 supporting)

alter table public.job_applications drop constraint if exists job_applications_documents_check;
alter table public.job_applications add constraint job_applications_documents_check
  check (jsonb_typeof(documents) = 'array' and jsonb_array_length(documents) <= 6);

-- Keep MIME allow-list explicit (PDF / Word / images).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'job-applications', 'job-applications', false, 5242880,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------- HR can upload images used in job descriptions (media bucket)

drop policy if exists media_insert on storage.objects;
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (public.is_admin() or public.is_hr_staff()));

drop policy if exists media_update on storage.objects;
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and (public.is_admin() or public.is_hr_staff()));

commit;
