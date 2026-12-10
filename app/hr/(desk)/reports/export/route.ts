import { requireHr } from "@/lib/hr-access";

function csvEscape(value: unknown) {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvResponse(body: string, filename: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  const auth = await requireHr("reports");
  if ("error" in auth) {
    return new Response(auth.error, { status: 401 });
  }

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind") || "employees";

  if (kind === "leave") {
    const { data } = await auth.supabase
      .from("hr_leave_requests")
      .select("start_date, end_date, days, status, reason, hr_employees(full_name, staff_no), hr_leave_types(name)")
      .order("start_date", { ascending: false })
      .limit(5000);
    const header = ["staff_no", "employee", "type", "start_date", "end_date", "days", "status", "reason"];
    const lines = [header.join(",")];
    for (const row of data || []) {
      const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
      const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
      lines.push(
        [
          csvEscape((emp as { staff_no?: string } | null)?.staff_no),
          csvEscape((emp as { full_name?: string } | null)?.full_name),
          csvEscape((typ as { name?: string } | null)?.name),
          csvEscape(row.start_date),
          csvEscape(row.end_date),
          csvEscape(row.days),
          csvEscape(row.status),
          csvEscape(row.reason),
        ].join(","),
      );
    }
    return csvResponse(lines.join("\n"), "hr-leave.csv");
  }

  if (kind === "payroll") {
    const { data } = await auth.supabase
      .from("hr_payroll_runs")
      .select("number, period_label, period_start, period_end, status, total_gross, total_deductions, total_net")
      .order("period_start", { ascending: false })
      .limit(500);
    const header = ["number", "period_label", "period_start", "period_end", "status", "total_gross", "total_deductions", "total_net"];
    const lines = [header.join(",")];
    for (const row of data || []) {
      lines.push(
        [
          csvEscape(row.number),
          csvEscape(row.period_label),
          csvEscape(row.period_start),
          csvEscape(row.period_end),
          csvEscape(row.status),
          csvEscape(row.total_gross),
          csvEscape(row.total_deductions),
          csvEscape(row.total_net),
        ].join(","),
      );
    }
    return csvResponse(lines.join("\n"), "hr-payroll.csv");
  }

  const { data } = await auth.supabase
    .from("hr_employees")
    .select(
      "staff_no, full_name, email, phone, job_title, employment_type, status, campus, hire_date, base_salary, hr_departments(name), hr_job_grades(name)",
    )
    .order("full_name")
    .limit(5000);
  const header = [
    "staff_no",
    "full_name",
    "email",
    "phone",
    "job_title",
    "department",
    "grade",
    "employment_type",
    "status",
    "campus",
    "hire_date",
    "base_salary",
  ];
  const lines = [header.join(",")];
  for (const row of data || []) {
    const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0] : row.hr_departments;
    const grade = Array.isArray(row.hr_job_grades) ? row.hr_job_grades[0] : row.hr_job_grades;
    lines.push(
      [
        csvEscape(row.staff_no),
        csvEscape(row.full_name),
        csvEscape(row.email),
        csvEscape(row.phone),
        csvEscape(row.job_title),
        csvEscape((dept as { name?: string } | null)?.name),
        csvEscape((grade as { name?: string } | null)?.name),
        csvEscape(row.employment_type),
        csvEscape(row.status),
        csvEscape(row.campus),
        csvEscape(row.hire_date),
        csvEscape(row.base_salary),
      ].join(","),
    );
  }
  return csvResponse(lines.join("\n"), "hr-employees.csv");
}
