-- HR Management desk: employees, leave, attendance, payroll, recruitment, performance, training.
-- Safe to re-run.

begin;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('admin', 'admissions', 'accounts', 'academics', 'library', 'store', 'clubs', 'hr', 'officer', 'staff', 'parent', 'student'));

alter table public.dashboard_access drop constraint if exists dashboard_access_dashboard_check;
alter table public.dashboard_access add constraint dashboard_access_dashboard_check
  check (dashboard in ('admin', 'admissions', 'accounts', 'academics', 'library', 'store', 'clubs', 'hr'));

alter table public.desk_staff_campus_scope drop constraint if exists desk_staff_campus_scope_dashboard_check;
alter table public.desk_staff_campus_scope
  add constraint desk_staff_campus_scope_dashboard_check
  check (dashboard in ('admin', 'admissions', 'accounts', 'academics', 'store', 'library', 'clubs', 'hr'));

create or replace function public.is_hr_staff()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return public.is_full_admin()
    or exists (
      select 1 from public.dashboard_grant_lookup
      where profile_id = auth.uid() and dashboard = 'hr'
    )
    or exists (
      select 1 from public.profile_role_lookup
      where id = auth.uid() and role = 'hr'
    );
end;
$$;

revoke all on function public.is_hr_staff() from public;
grant execute on function public.is_hr_staff() to authenticated, service_role;

-- ---------------------------------------------------------------- settings & catalogues

create table if not exists public.hr_settings (
  id int primary key default 1 check (id = 1),
  currency_label text not null default 'UGX',
  employee_prefix text not null default 'EMP',
  employee_next int not null default 1 check (employee_next >= 1),
  payroll_prefix text not null default 'PAY',
  payroll_next int not null default 1 check (payroll_next >= 1),
  opening_prefix text not null default 'JOB',
  opening_next int not null default 1 check (opening_next >= 1),
  updated_at timestamptz not null default now()
);

insert into public.hr_settings (id) values (1)
on conflict (id) do nothing;

create table if not exists public.hr_departments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_departments_name_uniq
  on public.hr_departments (lower(name));

create table if not exists public.hr_job_grades (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  level_no int not null default 1,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_job_grades_name_uniq
  on public.hr_job_grades (lower(name));

create table if not exists public.hr_leave_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  days_per_year numeric(6, 1) not null default 0 check (days_per_year >= 0),
  paid boolean not null default true,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_leave_types_name_uniq
  on public.hr_leave_types (lower(name));

create table if not exists public.hr_allowance_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  default_amount numeric(14, 2) not null default 0 check (default_amount >= 0),
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_allowance_types_name_uniq
  on public.hr_allowance_types (lower(name));

create table if not exists public.hr_deduction_types (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  default_amount numeric(14, 2) not null default 0 check (default_amount >= 0),
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_deduction_types_name_uniq
  on public.hr_deduction_types (lower(name));

-- ---------------------------------------------------------------- employees

create table if not exists public.hr_employees (
  id uuid primary key default gen_random_uuid(),
  staff_no text not null,
  full_name text not null,
  preferred_name text not null default '',
  email text not null default '',
  phone text not null default '',
  department_id uuid references public.hr_departments (id) on delete set null,
  grade_id uuid references public.hr_job_grades (id) on delete set null,
  job_title text not null default '',
  employment_type text not null default 'full_time'
    check (employment_type in ('full_time', 'part_time', 'contract', 'temporary', 'intern')),
  status text not null default 'active'
    check (status in ('active', 'on_leave', 'terminated')),
  campus text not null default 'Kitante',
  hire_date date,
  end_date date,
  date_of_birth date,
  gender text not null default '',
  national_id text not null default '',
  address text not null default '',
  emergency_contact text not null default '',
  emergency_phone text not null default '',
  base_salary numeric(14, 2) not null default 0 check (base_salary >= 0),
  bank_name text not null default '',
  bank_account text not null default '',
  notes text not null default '',
  profile_id uuid unique references public.profiles (id) on delete set null,
  teaching_staff_id uuid unique references public.teaching_staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_employees_staff_no_uniq on public.hr_employees (lower(staff_no));
create index if not exists hr_employees_name_idx on public.hr_employees (lower(full_name));
create index if not exists hr_employees_status_idx on public.hr_employees (status);
create index if not exists hr_employees_dept_idx on public.hr_employees (department_id);

create table if not exists public.hr_employee_documents (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  title text not null,
  doc_kind text not null default 'other',
  storage_path text not null default '',
  notes text not null default '',
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists hr_employee_documents_emp_idx on public.hr_employee_documents (employee_id);

-- ---------------------------------------------------------------- attendance & leave

create table if not exists public.hr_attendance (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  work_date date not null,
  status text not null default 'present'
    check (status in ('present', 'absent', 'late', 'half_day')),
  notes text not null default '',
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_date)
);

create index if not exists hr_attendance_date_idx on public.hr_attendance (work_date desc);

create table if not exists public.hr_leave_balances (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  leave_type_id uuid not null references public.hr_leave_types (id) on delete cascade,
  year int not null,
  entitled numeric(6, 1) not null default 0 check (entitled >= 0),
  used numeric(6, 1) not null default 0 check (used >= 0),
  unique (employee_id, leave_type_id, year)
);

create table if not exists public.hr_leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  leave_type_id uuid not null references public.hr_leave_types (id) on delete restrict,
  start_date date not null,
  end_date date not null,
  days numeric(6, 1) not null check (days > 0),
  reason text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists hr_leave_requests_status_idx on public.hr_leave_requests (status, created_at desc);
create index if not exists hr_leave_requests_emp_idx on public.hr_leave_requests (employee_id);

-- ---------------------------------------------------------------- payroll

create table if not exists public.hr_payroll_runs (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  period_label text not null default '',
  period_start date not null,
  period_end date not null,
  status text not null default 'draft'
    check (status in ('draft', 'posted', 'paid')),
  notes text not null default '',
  total_gross numeric(14, 2) not null default 0,
  total_deductions numeric(14, 2) not null default 0,
  total_net numeric(14, 2) not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  posted_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_payroll_runs_number_uniq on public.hr_payroll_runs (number);
create index if not exists hr_payroll_runs_status_idx on public.hr_payroll_runs (status, period_start desc);

create table if not exists public.hr_payslips (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.hr_payroll_runs (id) on delete cascade,
  employee_id uuid not null references public.hr_employees (id) on delete restrict,
  base_salary numeric(14, 2) not null default 0,
  allowances numeric(14, 2) not null default 0,
  deductions numeric(14, 2) not null default 0,
  gross numeric(14, 2) not null default 0,
  net numeric(14, 2) not null default 0,
  notes text not null default '',
  unique (run_id, employee_id)
);

create index if not exists hr_payslips_run_idx on public.hr_payslips (run_id);

create table if not exists public.hr_payslip_lines (
  id uuid primary key default gen_random_uuid(),
  payslip_id uuid not null references public.hr_payslips (id) on delete cascade,
  kind text not null check (kind in ('earning', 'deduction')),
  label text not null,
  amount numeric(14, 2) not null default 0,
  sort_order int not null default 0
);

create index if not exists hr_payslip_lines_slip_idx on public.hr_payslip_lines (payslip_id);

-- ---------------------------------------------------------------- recruitment

create table if not exists public.hr_job_openings (
  id uuid primary key default gen_random_uuid(),
  number text not null,
  title text not null,
  department_id uuid references public.hr_departments (id) on delete set null,
  campus text not null default '',
  employment_type text not null default 'full_time',
  status text not null default 'open'
    check (status in ('draft', 'open', 'filled', 'closed')),
  openings int not null default 1 check (openings between 1 and 99),
  summary text not null default '',
  vacancy_id uuid references public.vacancies (id) on delete set null,
  closes_on date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists hr_job_openings_number_uniq on public.hr_job_openings (number);
create index if not exists hr_job_openings_status_idx on public.hr_job_openings (status);

create table if not exists public.hr_candidates (
  id uuid primary key default gen_random_uuid(),
  opening_id uuid not null references public.hr_job_openings (id) on delete cascade,
  full_name text not null,
  email text not null default '',
  phone text not null default '',
  stage text not null default 'applied'
    check (stage in ('applied', 'screen', 'interview', 'offer', 'hired', 'rejected')),
  notes text not null default '',
  job_application_id uuid references public.job_applications (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists hr_candidates_opening_idx on public.hr_candidates (opening_id, stage);

-- ---------------------------------------------------------------- performance & training

create table if not exists public.hr_performance_cycles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'open'
    check (status in ('draft', 'open', 'closed')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hr_reviews (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.hr_performance_cycles (id) on delete cascade,
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  reviewer_name text not null default '',
  rating numeric(3, 1),
  summary text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, employee_id)
);

create table if not exists public.hr_goals (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.hr_reviews (id) on delete cascade,
  title text not null,
  done boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.hr_courses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  provider text not null default '',
  hours numeric(6, 1) not null default 0 check (hours >= 0),
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hr_enrollments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hr_courses (id) on delete cascade,
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  status text not null default 'enrolled'
    check (status in ('enrolled', 'in_progress', 'completed', 'cancelled')),
  started_on date,
  completed_on date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, employee_id)
);

-- ---------------------------------------------------------------- RLS

alter table public.hr_settings enable row level security;
alter table public.hr_departments enable row level security;
alter table public.hr_job_grades enable row level security;
alter table public.hr_leave_types enable row level security;
alter table public.hr_allowance_types enable row level security;
alter table public.hr_deduction_types enable row level security;
alter table public.hr_employees enable row level security;
alter table public.hr_employee_documents enable row level security;
alter table public.hr_attendance enable row level security;
alter table public.hr_leave_balances enable row level security;
alter table public.hr_leave_requests enable row level security;
alter table public.hr_payroll_runs enable row level security;
alter table public.hr_payslips enable row level security;
alter table public.hr_payslip_lines enable row level security;
alter table public.hr_job_openings enable row level security;
alter table public.hr_candidates enable row level security;
alter table public.hr_performance_cycles enable row level security;
alter table public.hr_reviews enable row level security;
alter table public.hr_goals enable row level security;
alter table public.hr_courses enable row level security;
alter table public.hr_enrollments enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'hr_settings', 'hr_departments', 'hr_job_grades', 'hr_leave_types',
    'hr_allowance_types', 'hr_deduction_types', 'hr_employees', 'hr_employee_documents',
    'hr_attendance', 'hr_leave_balances', 'hr_leave_requests', 'hr_payroll_runs',
    'hr_payslips', 'hr_payslip_lines', 'hr_job_openings', 'hr_candidates',
    'hr_performance_cycles', 'hr_reviews', 'hr_goals', 'hr_courses', 'hr_enrollments'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', t || '_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_hr_staff()) with check (public.is_hr_staff())',
      t || '_all', t
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- seeds

insert into public.hr_departments (name, sort_order)
select v.name, v.sort_order
from (values
  ('Administration', 1),
  ('Academics', 2),
  ('Finance', 3),
  ('Operations', 4),
  ('Support', 5),
  ('Human Resources', 6)
) as v(name, sort_order)
where not exists (
  select 1 from public.hr_departments d where lower(d.name) = lower(v.name)
);

insert into public.hr_job_grades (name, level_no, sort_order)
select v.name, v.level_no, v.sort_order
from (values
  ('Grade 1', 1, 1),
  ('Grade 2', 2, 2),
  ('Grade 3', 3, 3),
  ('Grade 4', 4, 4),
  ('Grade 5', 5, 5)
) as v(name, level_no, sort_order)
where not exists (
  select 1 from public.hr_job_grades g where lower(g.name) = lower(v.name)
);

insert into public.hr_leave_types (name, days_per_year, paid, sort_order)
select v.name, v.days_per_year, v.paid, v.sort_order
from (values
  ('Annual', 21.0, true, 1),
  ('Sick', 10.0, true, 2),
  ('Unpaid', 0.0, false, 3),
  ('Maternity', 84.0, true, 4),
  ('Paternity', 7.0, true, 5)
) as v(name, days_per_year, paid, sort_order)
where not exists (
  select 1 from public.hr_leave_types t where lower(t.name) = lower(v.name)
);

insert into public.hr_allowance_types (name, default_amount, sort_order)
select v.name, v.default_amount, v.sort_order
from (values
  ('Transport', 0::numeric, 1),
  ('Housing', 0::numeric, 2),
  ('Responsibility', 0::numeric, 3)
) as v(name, default_amount, sort_order)
where not exists (
  select 1 from public.hr_allowance_types a where lower(a.name) = lower(v.name)
);

insert into public.hr_deduction_types (name, default_amount, sort_order)
select v.name, v.default_amount, v.sort_order
from (values
  ('PAYE', 0::numeric, 1),
  ('NSSF', 0::numeric, 2),
  ('Advance', 0::numeric, 3)
) as v(name, default_amount, sort_order)
where not exists (
  select 1 from public.hr_deduction_types d where lower(d.name) = lower(v.name)
);

commit;
