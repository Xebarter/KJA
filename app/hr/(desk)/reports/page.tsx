import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { HrBriefingPanel } from "@/components/hr/HrBriefingPanel";
import { EMPLOYEE_STATUS_LABELS, formatDay, loadHrSettings, money, schemaHint } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Reports" };

export default async function HrReportsPage() {
  const auth = await requireHr("reports");
  if ("error" in auth) return null;

  const [employeesPack, leavePack, payrollPack, openingsPack, settings] = await Promise.all([
    auth.supabase
      .from("hr_employees")
      .select("id, full_name, staff_no, status, campus, base_salary, job_title, hr_departments(name)")
      .order("full_name"),
    auth.supabase
      .from("hr_leave_requests")
      .select("id, days, status, start_date, end_date, hr_leave_types(name), hr_employees(full_name)")
      .order("start_date", { ascending: false })
      .limit(200),
    auth.supabase
      .from("hr_payroll_runs")
      .select("id, number, period_label, status, total_gross, total_net, period_start, period_end")
      .order("period_start", { ascending: false })
      .limit(24),
    auth.supabase.from("hr_job_openings").select("id, status, vacancy_id"),
    loadHrSettings(auth.supabase),
  ]);

  const hint = schemaHint(employeesPack.error?.message);
  const employees = employeesPack.data || [];

  const byCampus = new Map<string, number>();
  const byDept = new Map<string, number>();
  const byStatus = new Map<string, number>();
  for (const row of employees) {
    byCampus.set(row.campus || "—", (byCampus.get(row.campus || "—") || 0) + 1);
    const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0]?.name : (row.hr_departments as { name?: string } | null)?.name;
    byDept.set(dept || "Unassigned", (byDept.get(dept || "Unassigned") || 0) + 1);
    byStatus.set(row.status, (byStatus.get(row.status) || 0) + 1);
  }

  const leaveApproved = (leavePack.data || []).filter((row) => row.status === "approved");
  const leaveDays = leaveApproved.reduce((sum, row) => sum + Number(row.days || 0), 0);
  const pendingLeave = (leavePack.data || []).filter((row) => row.status === "pending").length;
  const draftPayroll = (payrollPack.data || []).filter((row) => row.status === "draft").length;
  const openRoles = (openingsPack.data || []).filter((row) => row.status === "open").length;
  const liveVacancies = (openingsPack.data || []).filter((row) => row.vacancy_id).length;

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="Insights"
        icon="fa-chart-column"
        title="Reports"
        description="Headcount, leave usage, and payroll summaries with CSV export."
        actions={
          <>
            <a className="admin-hero-btn" href={`${HR_BASE}/reports/export?kind=employees`}>
              Export employees
            </a>
            <a className="admin-hero-btn is-primary" href={`${HR_BASE}/reports/export?kind=leave`}>
              Export leave
            </a>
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

      <div className="hr-kpis">
        <div className="hr-kpi">
          <span>Headcount</span>
          <strong>{employees.length}</strong>
          <em>{byStatus.get("active") || 0} active</em>
        </div>
        <div className="hr-kpi">
          <span>Leave days used</span>
          <strong>{leaveDays}</strong>
          <em>{leaveApproved.length} approved requests</em>
        </div>
        <div className="hr-kpi">
          <span>Payroll runs</span>
          <strong>{payrollPack.data?.length ?? 0}</strong>
          <em>Recent periods</em>
        </div>
        <div className="hr-kpi">
          <span>Campuses</span>
          <strong>{byCampus.size}</strong>
          <em>With staff on record</em>
        </div>
      </div>

      <HrBriefingPanel
        metrics={{
          headcount: employees.length,
          on_leave: byStatus.get("on_leave") || 0,
          open_roles: openRoles,
          live_vacancies: liveVacancies,
          pending_leave: pendingLeave,
          draft_payroll: draftPayroll,
          leave_days_used: leaveDays,
          departments: [...byDept.entries()].map(([name, count]) => ({ name, count })),
          campuses: [...byCampus.entries()].map(([name, count]) => ({ name, count })),
        }}
      />

      <div className="hr-grid">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>By department</h2>
              <p>Current directory distribution</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ul className="hr-list-compact">
              {[...byDept.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([name, count]) => (
                  <li key={name}>
                    <strong>{name}</strong>
                    <span className="hr-chip is-info">{count}</span>
                  </li>
                ))}
            </ul>
          </div>
        </section>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>By campus & status</h2>
              <p>Where people sit and their state</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ul className="hr-list-compact">
              {[...byCampus.entries()].map(([name, count]) => (
                <li key={name}>
                  <strong>{name}</strong>
                  <span className="hr-chip">{count}</span>
                </li>
              ))}
              {[...byStatus.entries()].map(([status, count]) => (
                <li key={status}>
                  <strong>{EMPLOYEE_STATUS_LABELS[status as keyof typeof EMPLOYEE_STATUS_LABELS] || status}</strong>
                  <span className={`hr-chip is-${status === "active" ? "ok" : status === "on_leave" ? "warn" : "danger"}`}>{count}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      <section className="hr-panel">
        <header className="hr-panel-head">
          <div>
            <h2>Payroll summary</h2>
            <p>Recent runs</p>
          </div>
          <a href={`${HR_BASE}/reports/export?kind=payroll`}>Export CSV</a>
        </header>
        <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
          <table className="hr-table">
            <thead>
              <tr>
                <th>Run</th>
                <th>Period</th>
                <th>Gross</th>
                <th>Net</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(payrollPack.data || []).length ? (
                (payrollPack.data || []).map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`${HR_BASE}/payroll/${row.id}`}>{row.number}</Link>
                    </td>
                    <td>
                      {row.period_label || `${formatDay(row.period_start)} – ${formatDay(row.period_end)}`}
                    </td>
                    <td className="hr-money">{money(Number(row.total_gross || 0), settings.currency_label)}</td>
                    <td className="hr-money">{money(Number(row.total_net || 0), settings.currency_label)}</td>
                    <td>
                      <span className="hr-chip">{row.status}</span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5}>
                    <div className="hr-empty">No payroll data yet.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="hr-panel">
        <header className="hr-panel-head">
          <div>
            <h2>Leave usage</h2>
            <p>Latest leave activity</p>
          </div>
        </header>
        <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Type</th>
                <th>Dates</th>
                <th>Days</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(leavePack.data || []).slice(0, 20).map((row) => {
                const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                return (
                  <tr key={row.id}>
                    <td>{(emp as { full_name?: string } | null)?.full_name || "—"}</td>
                    <td>{(typ as { name?: string } | null)?.name || "—"}</td>
                    <td>
                      {formatDay(row.start_date)} – {formatDay(row.end_date)}
                    </td>
                    <td>{row.days}</td>
                    <td>
                      <span className="hr-chip">{row.status}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
