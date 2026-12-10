import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { HrBriefingPanel } from "@/components/hr/HrBriefingPanel";
import { formatDay, money, schemaHint, todayKampala } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Overview" };

export default async function HrOverviewPage() {
  const auth = await requireHr();
  if ("error" in auth) return null;
  const today = todayKampala();

  const [
    employeesPack,
    onLeave,
    pendingLeave,
    draftPayroll,
    openRoles,
    recentLeave,
    recentEmployees,
    settingsPack,
  ] = await Promise.all([
    auth.supabase.from("hr_employees").select("id, status, base_salary", { count: "exact" }),
    auth.supabase.from("hr_employees").select("id", { count: "exact", head: true }).eq("status", "on_leave"),
    auth.supabase.from("hr_leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    auth.supabase.from("hr_payroll_runs").select("id", { count: "exact", head: true }).eq("status", "draft"),
    auth.supabase.from("hr_job_openings").select("id", { count: "exact", head: true }).eq("status", "open"),
    auth.supabase
      .from("hr_leave_requests")
      .select("id, start_date, end_date, status, days, hr_employees(full_name), hr_leave_types(name)")
      .order("created_at", { ascending: false })
      .limit(6),
    auth.supabase
      .from("hr_employees")
      .select("id, full_name, job_title, status, hire_date, hr_departments(name)")
      .order("created_at", { ascending: false })
      .limit(6),
    auth.supabase.from("hr_settings").select("currency_label").eq("id", 1).maybeSingle(),
  ]);

  const hint = schemaHint(employeesPack.error?.message || pendingLeave.error?.message);
  const employees = employeesPack.data || [];
  const active = employees.filter((row) => row.status === "active").length;
  const currency = settingsPack.data?.currency_label || "UGX";
  const payrollMass = employees
    .filter((row) => row.status !== "terminated")
    .reduce((sum, row) => sum + Number(row.base_salary || 0), 0);
  const briefingMetrics = {
    headcount: employeesPack.count ?? employees.length,
    on_leave: onLeave.count ?? 0,
    open_roles: openRoles.count ?? 0,
    live_vacancies: openRoles.count ?? 0,
    pending_leave: pendingLeave.count ?? 0,
    draft_payroll: draftPayroll.count ?? 0,
    leave_days_used: 0,
    departments: [] as Array<{ name: string; count: number }>,
    campuses: [] as Array<{ name: string; count: number }>,
  };

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="Desk"
        icon="fa-people-group"
        title="HR Management"
        description="People, leave, payroll, and hiring — calm operations for the whole school team."
        actions={
          <>
            <Link className="admin-hero-btn" href={`${HR_BASE}/leave`}>
              Leave queue
            </Link>
            <Link className="admin-hero-btn is-primary" href={`${HR_BASE}/employees`}>
              Employees
            </Link>
          </>
        }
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

      <HrBriefingPanel metrics={briefingMetrics} />

      <div className="hr-kpis">
        <div className="hr-kpi">
          <span>Headcount</span>
          <strong>{employeesPack.count ?? employees.length}</strong>
          <em>{active} active · as of {formatDay(today)}</em>
        </div>
        <div className="hr-kpi">
          <span>On leave</span>
          <strong>{onLeave.count ?? 0}</strong>
          <em>{pendingLeave.count ?? 0} awaiting approval</em>
        </div>
        <div className="hr-kpi">
          <span>Open roles</span>
          <strong>{openRoles.count ?? 0}</strong>
          <em>{draftPayroll.count ?? 0} draft payroll runs</em>
        </div>
        <div className="hr-kpi">
          <span>Salary mass</span>
          <strong className="hr-money">{money(payrollMass, currency)}</strong>
          <em>Active + on leave base pay</em>
        </div>
      </div>

      <div className="hr-grid">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Recent leave</h2>
              <p>Latest requests across the team</p>
            </div>
            <Link href={`${HR_BASE}/leave`}>View all</Link>
          </header>
          <div className="hr-panel-body">
            {(recentLeave.data || []).length ? (
              <ul className="hr-list-compact">
                {(recentLeave.data || []).map((row) => {
                  const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                  const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                  return (
                    <li key={row.id}>
                      <div>
                        <strong>{(emp as { full_name?: string } | null)?.full_name || "Employee"}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.82rem" }}>
                          {(typ as { name?: string } | null)?.name || "Leave"} · {formatDay(row.start_date)} –{" "}
                          {formatDay(row.end_date)}
                        </div>
                      </div>
                      <span className={`hr-chip is-${row.status === "approved" ? "ok" : row.status === "pending" ? "warn" : "danger"}`}>
                        {row.status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="hr-empty">
                <i className="fa-solid fa-calendar-days" aria-hidden="true" />
                <p>No leave requests yet.</p>
              </div>
            )}
          </div>
        </section>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Quick links</h2>
              <p>Jump into the common workflows</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <div className="hr-links">
              <Link href={`${HR_BASE}/employees`}>
                <i className="fa-solid fa-id-badge" aria-hidden="true" />
                <span>Add or update employees</span>
              </Link>
              <Link href={`${HR_BASE}/attendance`}>
                <i className="fa-solid fa-user-check" aria-hidden="true" />
                <span>Mark staff attendance</span>
              </Link>
              <Link href={`${HR_BASE}/payroll`}>
                <i className="fa-solid fa-money-check-dollar" aria-hidden="true" />
                <span>Create a payroll run</span>
              </Link>
              <Link href={`${HR_BASE}/recruitment`}>
                <i className="fa-solid fa-user-plus" aria-hidden="true" />
                <span>Manage openings & candidates</span>
              </Link>
              <Link href={`${HR_BASE}/reports`}>
                <i className="fa-solid fa-chart-column" aria-hidden="true" />
                <span>Headcount & leave reports</span>
              </Link>
            </div>
          </div>
        </section>
      </div>

      <section className="hr-panel">
        <header className="hr-panel-head">
          <div>
            <h2>Newest people</h2>
            <p>Recently added employee records</p>
          </div>
          <Link href={`${HR_BASE}/employees`}>Directory</Link>
        </header>
        <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none", borderRadius: 0 }}>
          <table className="hr-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Department</th>
                <th>Hired</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(recentEmployees.data || []).length ? (
                (recentEmployees.data || []).map((row) => {
                  const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0] : row.hr_departments;
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`${HR_BASE}/employees/${row.id}`}>{row.full_name}</Link>
                      </td>
                      <td>{row.job_title || "—"}</td>
                      <td>{(dept as { name?: string } | null)?.name || "—"}</td>
                      <td>{formatDay(row.hire_date)}</td>
                      <td>
                        <span className={`hr-chip is-${row.status === "active" ? "ok" : row.status === "on_leave" ? "warn" : "danger"}`}>
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5}>
                    <div className="hr-empty">No employees yet. Add the first record.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
