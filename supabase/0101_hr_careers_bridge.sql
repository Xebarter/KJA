-- HR desk ↔ public careers bridge.
-- Lets HR publish vacancies and read inbound job applications.
-- Safe to re-run.

begin;

-- HR can manage careers vacancies (alongside admins).
drop policy if exists vacancies_read on public.vacancies;
create policy vacancies_read on public.vacancies for select to anon, authenticated
  using (published or public.is_admin() or public.is_hr_staff());

drop policy if exists vacancies_insert on public.vacancies;
create policy vacancies_insert on public.vacancies for insert to authenticated
  with check (public.is_admin() or public.is_hr_staff());

drop policy if exists vacancies_update on public.vacancies;
create policy vacancies_update on public.vacancies for update to authenticated
  using (public.is_admin() or public.is_hr_staff())
  with check (public.is_admin() or public.is_hr_staff());

drop policy if exists vacancies_delete on public.vacancies;
create policy vacancies_delete on public.vacancies for delete to authenticated
  using (public.is_admin() or public.is_hr_staff());

-- HR can read / update inbound applications for hiring.
drop policy if exists job_applications_select on public.job_applications;
create policy job_applications_select on public.job_applications for select to authenticated
  using (public.is_admin() or public.is_hr_staff());

drop policy if exists job_applications_update on public.job_applications;
create policy job_applications_update on public.job_applications for update to authenticated
  using (public.is_admin() or public.is_hr_staff())
  with check (public.is_admin() or public.is_hr_staff());

drop policy if exists job_activity_select on public.job_application_activity;
create policy job_activity_select on public.job_application_activity for select to authenticated
  using (public.is_admin() or public.is_hr_staff());

drop policy if exists job_activity_insert on public.job_application_activity;
create policy job_activity_insert on public.job_application_activity for insert to authenticated
  with check ((public.is_admin() or public.is_hr_staff()) and actor_id = auth.uid());

drop policy if exists job_files_read on storage.objects;
create policy job_files_read on storage.objects for select to authenticated
  using (bucket_id = 'job-applications' and (public.is_admin() or public.is_hr_staff()));

-- One HR candidate per online application.
create unique index if not exists hr_candidates_job_application_uniq
  on public.hr_candidates (job_application_id)
  where job_application_id is not null;

create index if not exists hr_job_openings_vacancy_idx
  on public.hr_job_openings (vacancy_id)
  where vacancy_id is not null;

commit;
