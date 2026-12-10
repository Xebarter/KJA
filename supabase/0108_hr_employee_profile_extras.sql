-- Employee profile extras: probation, supervisor, referees, next of kin, beneficiaries.
-- Safe to re-run.

begin;

-- ---------------------------------------------------------------- hr_employees columns

alter table public.hr_employees
  add column if not exists on_probation boolean not null default false;

alter table public.hr_employees
  add column if not exists probation_months int not null default 0;

alter table public.hr_employees
  drop constraint if exists hr_employees_probation_months_check;
alter table public.hr_employees
  add constraint hr_employees_probation_months_check check (probation_months >= 0);

alter table public.hr_employees
  add column if not exists probation_end_date date;

alter table public.hr_employees
  add column if not exists supervisor_id uuid references public.hr_employees (id) on delete set null;

create index if not exists hr_employees_supervisor_idx
  on public.hr_employees (supervisor_id)
  where supervisor_id is not null;

-- ---------------------------------------------------------------- child contact tables

create table if not exists public.hr_employee_referees (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  full_name text not null,
  position text not null default '',
  phone text not null default '',
  email text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists hr_employee_referees_emp_idx
  on public.hr_employee_referees (employee_id);

create table if not exists public.hr_employee_next_of_kin (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  full_name text not null,
  phone text not null default '',
  email text not null default '',
  residence text not null default '',
  occupation text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists hr_employee_next_of_kin_emp_idx
  on public.hr_employee_next_of_kin (employee_id);

create table if not exists public.hr_employee_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.hr_employees (id) on delete cascade,
  full_name text not null,
  phone text not null default '',
  email text not null default '',
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists hr_employee_beneficiaries_emp_idx
  on public.hr_employee_beneficiaries (employee_id);

-- ---------------------------------------------------------------- RLS

alter table public.hr_employee_referees enable row level security;
alter table public.hr_employee_next_of_kin enable row level security;
alter table public.hr_employee_beneficiaries enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'hr_employee_referees',
    'hr_employee_next_of_kin',
    'hr_employee_beneficiaries'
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

commit;
