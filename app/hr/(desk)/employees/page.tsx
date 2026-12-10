import { PageHeader } from "@/components/admin/PageHeader";
import { EmployeesDesk } from "@/components/hr/EmployeesDesk";
import { loadHrSettings, schemaHint } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Employees" };

export default async function HrEmployeesPage() {
  const auth = await requireHr("employees");
  if ("error" in auth) return null;

  const [employeesPack, departmentsPack, gradesPack, settings] = await Promise.all([
    auth.supabase
      .from("hr_employees")
      .select(
        "id, staff_no, full_name, email, phone, job_title, employment_type, status, campus, base_salary, department_id, grade_id, hr_departments(name), hr_job_grades(name)",
      )
      .order("full_name"),
    auth.supabase.from("hr_departments").select("id, name").eq("active", true).order("sort_order").order("name"),
    auth.supabase.from("hr_job_grades").select("id, name").eq("active", true).order("sort_order").order("name"),
    loadHrSettings(auth.supabase),
  ]);

  const hint = schemaHint(employeesPack.error?.message);

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="People"
        icon="fa-id-badge"
        title="Employees"
        description="Directory of teaching and non-teaching staff with contracts and pay."
      />

      {hint ? (
        <div className="hr-notice">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <div>
            <h2>Database not ready</h2>
            <p>{hint}</p>
          </div>
        </div>
      ) : null}

      <EmployeesDesk
        rows={(employeesPack.data || []) as never}
        departments={departmentsPack.data || []}
        grades={gradesPack.data || []}
        currency={settings.currency_label}
      />
    </div>
  );
}
