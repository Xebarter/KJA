"use server";

import {
  campusOrDefault,
  leaveDays,
  nextHrNumber,
  type AttendanceStatus,
  type CandidateStage,
  type EmployeeStatus,
  type EmploymentType,
  type EnrollmentStatus,
  type LeaveStatus,
  type OpeningStatus,
  type PayrollStatus,
  type ReviewStatus,
} from "@/lib/hr";
import { requireHr, refreshHr } from "@/lib/hr-access";
import {
  importApplicationAsCandidate,
  setOpeningVacancyPublished,
  syncOpeningVacancy,
  type InboundApplication,
} from "@/lib/hr-careers";
import { HR_BASE } from "@/lib/hr-nav";

function text(form: FormData, key: string, max = 200) {
  return String(form.get(key) || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function longText(form: FormData, key: string, max = 2000) {
  return String(form.get(key) || "")
    .trim()
    .slice(0, max);
}

function num(form: FormData, key: string) {
  const value = Number(String(form.get(key) || "").replace(/,/g, ""));
  return Number.isFinite(value) ? value : NaN;
}

function bool(form: FormData, key: string) {
  const value = String(form.get(key) || "");
  return value === "1" || value === "true" || value === "on";
}

function dateOrNull(form: FormData, key: string) {
  const value = text(form, key, 20);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/* ---------------- settings / catalogues ---------------- */

export async function saveHrSettings(formData: FormData) {
  const auth = await requireHr("settings");
  if ("error" in auth) return { error: auth.error };
  const currency_label = text(formData, "currency_label", 12) || "UGX";
  const employee_prefix = text(formData, "employee_prefix", 8) || "EMP";
  const payroll_prefix = text(formData, "payroll_prefix", 8) || "PAY";
  const opening_prefix = text(formData, "opening_prefix", 8) || "JOB";
  const employee_next = Math.max(1, Math.round(num(formData, "employee_next") || 1));
  const payroll_next = Math.max(1, Math.round(num(formData, "payroll_next") || 1));
  const opening_next = Math.max(1, Math.round(num(formData, "opening_next") || 1));
  const { error } = await auth.supabase
    .from("hr_settings")
    .update({
      currency_label,
      employee_prefix,
      payroll_prefix,
      opening_prefix,
      employee_next,
      payroll_next,
      opening_next,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/settings`);
  return { ok: "Settings saved." };
}

async function saveNamedCatalogue(
  table: string,
  formData: FormData,
  pages: string[],
  extra?: (form: FormData) => Record<string, unknown> | { error: string },
) {
  const auth = await requireHr(...pages);
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const name = text(formData, "name", 80);
  const sort_order = Math.round(num(formData, "sort_order") || 0);
  const active = formData.has("active") ? bool(formData, "active") : true;
  if (name.length < 2) return { error: "Enter a name." };
  const more = extra ? extra(formData) : {};
  if ("error" in more) return more;
  const row = { name, sort_order, active, updated_at: new Date().toISOString(), ...more };
  const { error } = id
    ? await auth.supabase.from(table).update(row).eq("id", id)
    : await auth.supabase.from(table).insert(row);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/settings`);
  return { ok: id ? "Updated." : "Added." };
}

export async function saveDepartment(formData: FormData) {
  return saveNamedCatalogue("hr_departments", formData, ["settings"]);
}

export async function saveGrade(formData: FormData) {
  return saveNamedCatalogue("hr_job_grades", formData, ["settings"], (form) => ({
    level_no: Math.max(1, Math.round(num(form, "level_no") || 1)),
  }));
}

export async function saveLeaveType(formData: FormData) {
  return saveNamedCatalogue("hr_leave_types", formData, ["settings"], (form) => {
    const days_per_year = num(form, "days_per_year");
    if (!(days_per_year >= 0)) return { error: "Days per year must be zero or more." };
    return { days_per_year, paid: form.has("paid") ? bool(form, "paid") : true };
  });
}

export async function saveAllowanceType(formData: FormData) {
  return saveNamedCatalogue("hr_allowance_types", formData, ["settings"], (form) => {
    const default_amount = num(form, "default_amount");
    if (!(default_amount >= 0)) return { error: "Amount must be zero or more." };
    return { default_amount };
  });
}

export async function saveDeductionType(formData: FormData) {
  return saveNamedCatalogue("hr_deduction_types", formData, ["settings"], (form) => {
    const default_amount = num(form, "default_amount");
    if (!(default_amount >= 0)) return { error: "Amount must be zero or more." };
    return { default_amount };
  });
}

/* ---------------- employees ---------------- */

export async function saveEmployee(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const full_name = text(formData, "full_name", 120);
  if (full_name.length < 2) return { error: "Enter the employee name." };
  const employment_type = (text(formData, "employment_type", 20) || "full_time") as EmploymentType;
  const status = (text(formData, "status", 20) || "active") as EmployeeStatus;
  const base_salary = num(formData, "base_salary");
  if (!(base_salary >= 0)) return { error: "Base salary must be zero or more." };

  let staff_no = text(formData, "staff_no", 40);
  if (!id && !staff_no) staff_no = await nextHrNumber(auth.supabase, "employee");
  if (!staff_no) return { error: "Staff number is required." };

  const supervisor_id = text(formData, "supervisor_id", 40) || null;
  if (id && supervisor_id && supervisor_id === id) {
    return { error: "An employee cannot be their own supervisor." };
  }
  const probationMonthsRaw = num(formData, "probation_months");
  const probation_months = Number.isFinite(probationMonthsRaw) && probationMonthsRaw >= 0
    ? Math.floor(probationMonthsRaw)
    : 0;

  const row = {
    staff_no,
    full_name,
    preferred_name: text(formData, "preferred_name", 80),
    email: text(formData, "email", 120),
    phone: text(formData, "phone", 40),
    department_id: text(formData, "department_id", 40) || null,
    grade_id: text(formData, "grade_id", 40) || null,
    job_title: text(formData, "job_title", 120),
    employment_type,
    status,
    campus: campusOrDefault(text(formData, "campus", 40)),
    hire_date: dateOrNull(formData, "hire_date"),
    end_date: dateOrNull(formData, "end_date"),
    date_of_birth: dateOrNull(formData, "date_of_birth"),
    gender: text(formData, "gender", 20),
    national_id: text(formData, "national_id", 40),
    address: longText(formData, "address", 400),
    emergency_contact: text(formData, "emergency_contact", 120),
    emergency_phone: text(formData, "emergency_phone", 40),
    base_salary,
    bank_name: text(formData, "bank_name", 80),
    bank_account: text(formData, "bank_account", 60),
    notes: longText(formData, "notes", 1000),
    on_probation: bool(formData, "on_probation"),
    probation_months,
    probation_end_date: dateOrNull(formData, "probation_end_date"),
    supervisor_id,
    updated_at: new Date().toISOString(),
  };

  if (id) {
    const { error } = await auth.supabase.from("hr_employees").update(row).eq("id", id);
    if (error) return { error: error.message };
    refreshHr(`${HR_BASE}/employees`, `${HR_BASE}/employees/${id}`, HR_BASE);
    return { ok: "Employee updated.", href: `${HR_BASE}/employees/${id}` };
  }

  const { data, error } = await auth.supabase.from("hr_employees").insert(row).select("id").single();
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees`, HR_BASE);
  return { ok: "Employee added.", href: `${HR_BASE}/employees/${data.id}` };
}

export async function saveEmployeeDocument(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const employee_id = text(formData, "employee_id", 40);
  const title = text(formData, "title", 120);
  if (!employee_id) return { error: "Missing employee." };
  if (title.length < 2) return { error: "Enter a document title." };
  const { error } = await auth.supabase.from("hr_employee_documents").insert({
    employee_id,
    title,
    doc_kind: text(formData, "doc_kind", 40) || "other",
    storage_path: text(formData, "storage_path", 300),
    notes: longText(formData, "notes", 400),
    uploaded_by: auth.user.id,
  });
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Document noted." };
}

export async function saveEmployeeReferee(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const employee_id = text(formData, "employee_id", 40);
  const full_name = text(formData, "full_name", 120);
  if (!employee_id) return { error: "Missing employee." };
  if (full_name.length < 2) return { error: "Enter the referee name." };
  const { error } = await auth.supabase.from("hr_employee_referees").insert({
    employee_id,
    full_name,
    position: text(formData, "position", 120),
    phone: text(formData, "phone", 40),
    email: text(formData, "email", 120),
  });
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Referee added." };
}

export async function deleteEmployeeReferee(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const employee_id = text(formData, "employee_id", 40);
  if (!id || !employee_id) return { error: "Missing referee." };
  const { error } = await auth.supabase
    .from("hr_employee_referees")
    .delete()
    .eq("id", id)
    .eq("employee_id", employee_id);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Referee removed." };
}

export async function saveEmployeeNextOfKin(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const employee_id = text(formData, "employee_id", 40);
  const full_name = text(formData, "full_name", 120);
  if (!employee_id) return { error: "Missing employee." };
  if (full_name.length < 2) return { error: "Enter the next of kin name." };
  const { error } = await auth.supabase.from("hr_employee_next_of_kin").insert({
    employee_id,
    full_name,
    phone: text(formData, "phone", 40),
    email: text(formData, "email", 120),
    residence: text(formData, "residence", 200),
    occupation: text(formData, "occupation", 120),
  });
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Next of kin added." };
}

export async function deleteEmployeeNextOfKin(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const employee_id = text(formData, "employee_id", 40);
  if (!id || !employee_id) return { error: "Missing next of kin." };
  const { error } = await auth.supabase
    .from("hr_employee_next_of_kin")
    .delete()
    .eq("id", id)
    .eq("employee_id", employee_id);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Next of kin removed." };
}

export async function saveEmployeeBeneficiary(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const employee_id = text(formData, "employee_id", 40);
  const full_name = text(formData, "full_name", 120);
  if (!employee_id) return { error: "Missing employee." };
  if (full_name.length < 2) return { error: "Enter the beneficiary name." };
  const { error } = await auth.supabase.from("hr_employee_beneficiaries").insert({
    employee_id,
    full_name,
    phone: text(formData, "phone", 40),
    email: text(formData, "email", 120),
  });
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Beneficiary added." };
}

export async function deleteEmployeeBeneficiary(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const employee_id = text(formData, "employee_id", 40);
  if (!id || !employee_id) return { error: "Missing beneficiary." };
  const { error } = await auth.supabase
    .from("hr_employee_beneficiaries")
    .delete()
    .eq("id", id)
    .eq("employee_id", employee_id);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/employees/${employee_id}`);
  return { ok: "Beneficiary removed." };
}

/* ---------------- attendance ---------------- */

export async function saveAttendance(formData: FormData) {
  const auth = await requireHr("attendance");
  if ("error" in auth) return { error: auth.error };
  const employee_id = text(formData, "employee_id", 40);
  const work_date = dateOrNull(formData, "work_date");
  const status = (text(formData, "status", 20) || "present") as AttendanceStatus;
  if (!employee_id || !work_date) return { error: "Choose an employee and date." };
  const notes = longText(formData, "notes", 400);
  const { error } = await auth.supabase.from("hr_attendance").upsert(
    {
      employee_id,
      work_date,
      status,
      notes,
      recorded_by: auth.user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "employee_id,work_date" },
  );
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/attendance`, HR_BASE);
  return { ok: "Attendance saved." };
}

export async function markAllPresent(formData: FormData) {
  const auth = await requireHr("attendance");
  if ("error" in auth) return { error: auth.error };
  const work_date = dateOrNull(formData, "work_date");
  if (!work_date) return { error: "Choose a date." };
  const { data: employees, error: empErr } = await auth.supabase
    .from("hr_employees")
    .select("id")
    .eq("status", "active");
  if (empErr) return { error: empErr.message };
  const rows = (employees || []).map((row) => ({
    employee_id: row.id,
    work_date,
    status: "present",
    notes: "",
    recorded_by: auth.user.id,
    updated_at: new Date().toISOString(),
  }));
  if (!rows.length) return { error: "No active employees to mark." };
  const { error } = await auth.supabase.from("hr_attendance").upsert(rows, { onConflict: "employee_id,work_date" });
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/attendance`);
  return { ok: `Marked ${rows.length} present.` };
}

/* ---------------- leave ---------------- */

export async function saveLeaveRequest(formData: FormData) {
  const auth = await requireHr("leave");
  if ("error" in auth) return { error: auth.error };
  const employee_id = text(formData, "employee_id", 40);
  const leave_type_id = text(formData, "leave_type_id", 40);
  const start_date = dateOrNull(formData, "start_date");
  const end_date = dateOrNull(formData, "end_date");
  if (!employee_id || !leave_type_id || !start_date || !end_date) {
    return { error: "Employee, leave type, and dates are required." };
  }
  const days = leaveDays(start_date, end_date);
  if (!(days > 0)) return { error: "End date must be on or after the start date." };
  const { error } = await auth.supabase.from("hr_leave_requests").insert({
    employee_id,
    leave_type_id,
    start_date,
    end_date,
    days,
    reason: longText(formData, "reason", 500),
    status: "pending",
    created_by: auth.user.id,
  });
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/leave`, HR_BASE);
  return { ok: "Leave request submitted." };
}

export async function decideLeaveRequest(formData: FormData) {
  const auth = await requireHr("leave");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const status = text(formData, "status", 20) as LeaveStatus;
  if (!id || !["approved", "rejected", "cancelled"].includes(status)) {
    return { error: "Invalid leave decision." };
  }
  const { data: existing, error: loadErr } = await auth.supabase
    .from("hr_leave_requests")
    .select("id, employee_id, leave_type_id, days, status, start_date")
    .eq("id", id)
    .maybeSingle();
  if (loadErr || !existing) return { error: loadErr?.message || "Leave request not found." };
  if (existing.status !== "pending" && status !== "cancelled") {
    return { error: "Only pending requests can be decided." };
  }

  const { error } = await auth.supabase
    .from("hr_leave_requests")
    .update({
      status,
      decided_by: auth.user.id,
      decided_at: new Date().toISOString(),
      decision_note: longText(formData, "decision_note", 400),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return { error: error.message };

  if (status === "approved") {
    const year = Number(String(existing.start_date).slice(0, 4));
    const { data: balance } = await auth.supabase
      .from("hr_leave_balances")
      .select("id, used, entitled")
      .eq("employee_id", existing.employee_id)
      .eq("leave_type_id", existing.leave_type_id)
      .eq("year", year)
      .maybeSingle();
    if (balance) {
      await auth.supabase
        .from("hr_leave_balances")
        .update({ used: Number(balance.used || 0) + Number(existing.days || 0) })
        .eq("id", balance.id);
    } else {
      const { data: leaveType } = await auth.supabase
        .from("hr_leave_types")
        .select("days_per_year")
        .eq("id", existing.leave_type_id)
        .maybeSingle();
      await auth.supabase.from("hr_leave_balances").insert({
        employee_id: existing.employee_id,
        leave_type_id: existing.leave_type_id,
        year,
        entitled: Number(leaveType?.days_per_year || 0),
        used: Number(existing.days || 0),
      });
    }
    await auth.supabase
      .from("hr_employees")
      .update({ status: "on_leave", updated_at: new Date().toISOString() })
      .eq("id", existing.employee_id)
      .eq("status", "active");
  }

  refreshHr(`${HR_BASE}/leave`, `${HR_BASE}/employees`, HR_BASE);
  return { ok: status === "approved" ? "Leave approved." : status === "rejected" ? "Leave rejected." : "Leave cancelled." };
}

/* ---------------- payroll ---------------- */

export async function createPayrollRun(formData: FormData) {
  const auth = await requireHr("payroll");
  if ("error" in auth) return { error: auth.error };
  const period_start = dateOrNull(formData, "period_start");
  const period_end = dateOrNull(formData, "period_end");
  const period_label = text(formData, "period_label", 80);
  if (!period_start || !period_end) return { error: "Period start and end are required." };
  if (period_end < period_start) return { error: "Period end must be on or after start." };

  const number = await nextHrNumber(auth.supabase, "payroll");
  const { data: employees, error: empErr } = await auth.supabase
    .from("hr_employees")
    .select("id, base_salary, full_name")
    .in("status", ["active", "on_leave"]);
  if (empErr) return { error: empErr.message };

  const [{ data: allowances }, { data: deductions }] = await Promise.all([
    auth.supabase.from("hr_allowance_types").select("name, default_amount").eq("active", true).order("sort_order"),
    auth.supabase.from("hr_deduction_types").select("name, default_amount").eq("active", true).order("sort_order"),
  ]);

  const { data: run, error: runErr } = await auth.supabase
    .from("hr_payroll_runs")
    .insert({
      number,
      period_label: period_label || `${period_start} → ${period_end}`,
      period_start,
      period_end,
      status: "draft",
      notes: longText(formData, "notes", 500),
      created_by: auth.user.id,
    })
    .select("id")
    .single();
  if (runErr || !run) return { error: runErr?.message || "Could not create payroll run." };

  let total_gross = 0;
  let total_deductions = 0;
  let total_net = 0;

  for (const emp of employees || []) {
    const base = Number(emp.base_salary || 0);
    const allowanceTotal = (allowances || []).reduce((sum, row) => sum + Number(row.default_amount || 0), 0);
    const deductionTotal = (deductions || []).reduce((sum, row) => sum + Number(row.default_amount || 0), 0);
    const gross = base + allowanceTotal;
    const net = Math.max(0, gross - deductionTotal);
    total_gross += gross;
    total_deductions += deductionTotal;
    total_net += net;

    const { data: slip, error: slipErr } = await auth.supabase
      .from("hr_payslips")
      .insert({
        run_id: run.id,
        employee_id: emp.id,
        base_salary: base,
        allowances: allowanceTotal,
        deductions: deductionTotal,
        gross,
        net,
      })
      .select("id")
      .single();
    if (slipErr || !slip) continue;

    const lines = [
      { payslip_id: slip.id, kind: "earning", label: "Base salary", amount: base, sort_order: 0 },
      ...(allowances || []).map((row, index) => ({
        payslip_id: slip.id,
        kind: "earning",
        label: row.name,
        amount: Number(row.default_amount || 0),
        sort_order: index + 1,
      })),
      ...(deductions || []).map((row, index) => ({
        payslip_id: slip.id,
        kind: "deduction",
        label: row.name,
        amount: Number(row.default_amount || 0),
        sort_order: index + 50,
      })),
    ].filter((line) => line.amount > 0 || line.label === "Base salary");

    if (lines.length) await auth.supabase.from("hr_payslip_lines").insert(lines);
  }

  await auth.supabase
    .from("hr_payroll_runs")
    .update({ total_gross, total_deductions, total_net, updated_at: new Date().toISOString() })
    .eq("id", run.id);

  refreshHr(`${HR_BASE}/payroll`, `${HR_BASE}/payroll/${run.id}`, HR_BASE);
  return { ok: "Payroll run created.", href: `${HR_BASE}/payroll/${run.id}` };
}

export async function updatePayrollStatus(formData: FormData) {
  const auth = await requireHr("payroll");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const status = text(formData, "status", 20) as PayrollStatus;
  if (!id || !["draft", "posted", "paid"].includes(status)) return { error: "Invalid payroll status." };
  const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (status === "posted") patch.posted_at = new Date().toISOString();
  if (status === "paid") patch.paid_at = new Date().toISOString();
  const { error } = await auth.supabase.from("hr_payroll_runs").update(patch).eq("id", id);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/payroll`, `${HR_BASE}/payroll/${id}`, HR_BASE);
  return { ok: `Payroll marked ${status}.` };
}

/* ---------------- recruitment ---------------- */

export async function uploadRecruitmentMedia(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) throw new Error(auth.error);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Choose an image.");
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
  const storagePath = `hr-recruitment/${Date.now()}-${safeName}`;
  const { error } = await auth.supabase.storage.from("media").upload(storagePath, file, { upsert: false });
  if (error) throw new Error(error.message);
  const { data } = auth.supabase.storage.from("media").getPublicUrl(storagePath);
  return data.publicUrl;
}

export async function saveOpening(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const title = text(formData, "title", 160);
  if (title.length < 2) return { error: "Enter a job title." };
  const status = (text(formData, "status", 20) || "open") as OpeningStatus;
  const openings = Math.min(99, Math.max(1, Math.round(num(formData, "openings") || 1)));
  const publishOnline = bool(formData, "publish_online");
  const department_id = text(formData, "department_id", 40) || null;
  let number = text(formData, "number", 40);
  if (!id && !number) number = await nextHrNumber(auth.supabase, "opening");

  const existingVacancyId = text(formData, "vacancy_id", 40) || null;
  const summary = longText(formData, "summary", 220);
  const body = String(formData.get("body") || "").trim().slice(0, 50_000);
  const salary = text(formData, "salary", 120);
  const start_date = dateOrNull(formData, "start_date");
  const apply_email = text(formData, "apply_email", 120);
  const row = {
    number,
    title,
    department_id,
    campus: text(formData, "campus", 40),
    employment_type: text(formData, "employment_type", 20) || "full_time",
    status,
    openings,
    summary,
    body,
    salary,
    start_date,
    apply_email,
    vacancy_id: existingVacancyId,
    closes_on: dateOrNull(formData, "closes_on"),
    updated_at: new Date().toISOString(),
  };

  let openingId = id;
  if (id) {
    const { error } = await auth.supabase.from("hr_job_openings").update(row).eq("id", id);
    if (error) return { error: error.message };
  } else {
    const { data, error } = await auth.supabase
      .from("hr_job_openings")
      .insert({ ...row, created_by: auth.user.id })
      .select("id, vacancy_id")
      .single();
    if (error) return { error: error.message };
    openingId = data.id;
    row.vacancy_id = data.vacancy_id || row.vacancy_id;
  }

  let careersNote = "";
  if (publishOnline || row.vacancy_id) {
    let department_name: string | null = null;
    if (department_id) {
      const { data: dept } = await auth.supabase.from("hr_departments").select("name").eq("id", department_id).maybeSingle();
      department_name = dept?.name || null;
    }
    const synced = await syncOpeningVacancy(
      auth.supabase,
      {
        id: openingId,
        title,
        summary: row.summary,
        body: row.body,
        campus: row.campus,
        employment_type: row.employment_type,
        openings,
        closes_on: row.closes_on,
        salary: row.salary,
        start_date: row.start_date,
        apply_email: row.apply_email,
        vacancy_id: row.vacancy_id,
        department_name,
        status,
      },
      { publish: publishOnline && status !== "closed" && status !== "filled" },
    );
    if ("error" in synced && synced.error) return { error: synced.error };
    if (synced.vacancyId && synced.vacancyId !== row.vacancy_id) {
      await auth.supabase
        .from("hr_job_openings")
        .update({ vacancy_id: synced.vacancyId, updated_at: new Date().toISOString() })
        .eq("id", openingId);
    }
    careersNote = synced.published
      ? " Live on /vacancies."
      : row.vacancy_id || synced.vacancyId
        ? " Careers listing saved as a draft."
        : "";
  }

  refreshHr(`${HR_BASE}/recruitment`, HR_BASE);
  return {
    ok: (id ? "Opening updated." : "Opening created.") + careersNote,
  };
}

export async function publishOpeningOnline(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const publish = bool(formData, "publish");
  if (!id) return { error: "Missing opening." };

  const { data: opening, error } = await auth.supabase
    .from("hr_job_openings")
    .select(
      "id, title, summary, body, campus, employment_type, openings, closes_on, salary, start_date, apply_email, vacancy_id, status, hr_departments(name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error || !opening) return { error: error?.message || "Opening not found." };

  const dept = Array.isArray(opening.hr_departments) ? opening.hr_departments[0] : opening.hr_departments;
  const synced = await syncOpeningVacancy(
    auth.supabase,
    {
      id: opening.id,
      title: opening.title,
      summary: opening.summary,
      body: opening.body,
      campus: opening.campus,
      employment_type: opening.employment_type,
      openings: opening.openings,
      closes_on: opening.closes_on,
      salary: opening.salary,
      start_date: opening.start_date,
      apply_email: opening.apply_email,
      vacancy_id: opening.vacancy_id,
      department_name: (dept as { name?: string } | null)?.name || null,
      status: opening.status,
    },
    { publish },
  );
  if ("error" in synced && synced.error) return { error: synced.error };

  if (publish && opening.status === "draft") {
    await auth.supabase
      .from("hr_job_openings")
      .update({ status: "open", updated_at: new Date().toISOString() })
      .eq("id", id);
  }
  if (!publish && opening.vacancy_id) {
    await setOpeningVacancyPublished(auth.supabase, opening.vacancy_id, false);
  }

  refreshHr(`${HR_BASE}/recruitment`, HR_BASE);
  return { ok: publish ? "Posted to the careers page." : "Removed from the public careers page." };
}

export async function importOnlineApplications(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const applicationId = text(formData, "application_id", 40);
  const openingId = text(formData, "opening_id", 40);

  const { data: openings, error: openErr } = await auth.supabase
    .from("hr_job_openings")
    .select("id, vacancy_id, title")
    .not("vacancy_id", "is", null);
  if (openErr) return { error: openErr.message };
  const byVacancy = new Map((openings || []).map((row) => [String(row.vacancy_id), row]));
  if (!byVacancy.size) return { error: "Publish an opening online first, then import applications." };

  let query = auth.supabase
    .from("job_applications")
    .select(
      "id, vacancy_id, vacancy_title, full_name, email, phone, status, created_at, cover_letter, qualification, experience, campus",
    )
    .in("vacancy_id", [...byVacancy.keys()])
    .order("created_at", { ascending: false })
    .limit(200);
  if (applicationId) query = query.eq("id", applicationId);

  const { data: apps, error: appsErr } = await query;
  if (appsErr) return { error: appsErr.message };

  const { data: linked } = await auth.supabase
    .from("hr_candidates")
    .select("job_application_id")
    .not("job_application_id", "is", null);
  const already = new Set((linked || []).map((row) => String(row.job_application_id)));

  let imported = 0;
  let skipped = 0;
  for (const app of apps || []) {
    if (already.has(app.id)) {
      skipped += 1;
      continue;
    }
    const vacancyId = app.vacancy_id ? String(app.vacancy_id) : "";
    const opening = byVacancy.get(vacancyId);
    if (!opening) continue;
    if (openingId && opening.id !== openingId) continue;
    const result = await importApplicationAsCandidate(auth.supabase, {
      openingId: opening.id,
      application: app as InboundApplication,
    });
    if ("error" in result && result.error) return { error: result.error };
    if (result.existed) skipped += 1;
    else imported += 1;
  }

  refreshHr(
    `${HR_BASE}/recruitment`,
    HR_BASE,
    ...(applicationId ? [`${HR_BASE}/recruitment/applications/${applicationId}`] : []),
  );
  if (!imported && !skipped) return { ok: "No new online applications to import." };
  return {
    ok: imported
      ? `Imported ${imported} online application${imported === 1 ? "" : "s"}${skipped ? ` · ${skipped} already in pipeline` : ""}.`
      : `All matching applications are already in the pipeline (${skipped}).`,
  };
}

export async function saveCandidate(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const opening_id = text(formData, "opening_id", 40);
  const full_name = text(formData, "full_name", 120);
  if (!opening_id) return { error: "Choose an opening." };
  if (full_name.length < 2) return { error: "Enter the candidate name." };
  const stage = (text(formData, "stage", 20) || "applied") as CandidateStage;
  const job_application_id = text(formData, "job_application_id", 40) || null;
  const row = {
    opening_id,
    full_name,
    email: text(formData, "email", 120),
    phone: text(formData, "phone", 40),
    stage,
    notes: longText(formData, "notes", 800),
    updated_at: new Date().toISOString(),
    ...(job_application_id ? { job_application_id } : {}),
  };
  const { error } = id
    ? await auth.supabase.from("hr_candidates").update(row).eq("id", id)
    : await auth.supabase.from("hr_candidates").insert(row);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/recruitment`);
  return { ok: id ? "Candidate updated." : "Candidate added." };
}

/* ---------------- performance ---------------- */

export async function savePerformanceCycle(formData: FormData) {
  const auth = await requireHr("performance");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const name = text(formData, "name", 120);
  const period_start = dateOrNull(formData, "period_start");
  const period_end = dateOrNull(formData, "period_end");
  if (name.length < 2) return { error: "Enter a cycle name." };
  if (!period_start || !period_end) return { error: "Period dates are required." };
  const row = {
    name,
    period_start,
    period_end,
    status: text(formData, "status", 20) || "open",
    notes: longText(formData, "notes", 500),
    updated_at: new Date().toISOString(),
  };
  const { error } = id
    ? await auth.supabase.from("hr_performance_cycles").update(row).eq("id", id)
    : await auth.supabase.from("hr_performance_cycles").insert(row);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/performance`);
  return { ok: id ? "Cycle updated." : "Cycle created." };
}

export async function saveReview(formData: FormData) {
  const auth = await requireHr("performance");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const cycle_id = text(formData, "cycle_id", 40);
  const employee_id = text(formData, "employee_id", 40);
  if (!cycle_id || !employee_id) return { error: "Cycle and employee are required." };
  const ratingRaw = num(formData, "rating");
  const rating = Number.isFinite(ratingRaw) ? ratingRaw : null;
  const status = (text(formData, "status", 20) || "pending") as ReviewStatus;
  const row = {
    cycle_id,
    employee_id,
    reviewer_name: text(formData, "reviewer_name", 120),
    rating,
    summary: longText(formData, "summary", 2000),
    status,
    updated_at: new Date().toISOString(),
  };
  if (id) {
    const { error } = await auth.supabase.from("hr_reviews").update(row).eq("id", id);
    if (error) return { error: error.message };
    const href = `${HR_BASE}/performance?review=${id}`;
    refreshHr(`${HR_BASE}/performance`, href);
    return { ok: "Appraisal saved.", href };
  }
  const { data, error } = await auth.supabase.from("hr_reviews").insert(row).select("id").maybeSingle();
  if (error) return { error: error.message };
  const href = data?.id ? `${HR_BASE}/performance?review=${data.id}` : `${HR_BASE}/performance`;
  refreshHr(`${HR_BASE}/performance`, href);
  return { ok: "Appraisal started.", href };
}

export async function saveGoal(formData: FormData) {
  const auth = await requireHr("performance");
  if ("error" in auth) return { error: auth.error };
  const review_id = text(formData, "review_id", 40);
  const title = text(formData, "title", 200);
  if (!review_id || title.length < 2) return { error: "Review and goal title are required." };
  const { error } = await auth.supabase.from("hr_goals").insert({
    review_id,
    title,
    done: bool(formData, "done"),
    sort_order: Math.round(num(formData, "sort_order") || 0),
  });
  if (error) return { error: error.message };
  const href = `${HR_BASE}/performance?review=${review_id}`;
  refreshHr(`${HR_BASE}/performance`, href);
  return { ok: "Goal added.", href };
}

export async function toggleGoal(formData: FormData) {
  const auth = await requireHr("performance");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const done = bool(formData, "done");
  const review_id = text(formData, "review_id", 40);
  if (!id) return { error: "Missing goal." };
  const { error } = await auth.supabase.from("hr_goals").update({ done }).eq("id", id);
  if (error) return { error: error.message };
  const href = review_id ? `${HR_BASE}/performance?review=${review_id}` : `${HR_BASE}/performance`;
  refreshHr(`${HR_BASE}/performance`, href);
  return { ok: done ? "Goal completed." : "Goal reopened.", href };
}

/* ---------------- training ---------------- */

export async function saveCourse(formData: FormData) {
  const auth = await requireHr("training");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const title = text(formData, "title", 160);
  if (title.length < 2) return { error: "Enter a course title." };
  const hours = num(formData, "hours");
  if (!(hours >= 0)) return { error: "Hours must be zero or more." };
  const row = {
    title,
    provider: text(formData, "provider", 120),
    hours,
    description: longText(formData, "description", 1000),
    active: formData.has("active") ? bool(formData, "active") : true,
    updated_at: new Date().toISOString(),
  };
  const { error } = id
    ? await auth.supabase.from("hr_courses").update(row).eq("id", id)
    : await auth.supabase.from("hr_courses").insert(row);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/training`);
  return { ok: id ? "Course updated." : "Course added." };
}

export async function saveEnrollment(formData: FormData) {
  const auth = await requireHr("training");
  if ("error" in auth) return { error: auth.error };
  const id = text(formData, "id", 40);
  const course_id = text(formData, "course_id", 40);
  const employee_id = text(formData, "employee_id", 40);
  if (!course_id || !employee_id) return { error: "Course and employee are required." };
  const status = (text(formData, "status", 20) || "enrolled") as EnrollmentStatus;
  const row = {
    course_id,
    employee_id,
    status,
    started_on: dateOrNull(formData, "started_on"),
    completed_on: dateOrNull(formData, "completed_on"),
    notes: longText(formData, "notes", 500),
    updated_at: new Date().toISOString(),
  };
  const { error } = id
    ? await auth.supabase.from("hr_enrollments").update(row).eq("id", id)
    : await auth.supabase.from("hr_enrollments").insert(row);
  if (error) return { error: error.message };
  refreshHr(`${HR_BASE}/training`);
  return { ok: id ? "Enrollment updated." : "Employee enrolled." };
}
