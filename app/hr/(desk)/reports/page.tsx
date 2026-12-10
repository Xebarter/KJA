import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { HrBriefingPanel } from "@/components/hr/HrBriefingPanel";
import { initials } from "@/lib/applications";
import {
  EMPLOYEE_STATUS_LABELS,
  LEAVE_STATUS_LABELS,
  PAYROLL_STATUS_LABELS,
  formatDay,
  loadHrSettings,
  money,
  schemaHint,
  type EmployeeStatus,
  type LeaveStatus,
  type PayrollStatus,
} from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Reports" };

function share(count: number, total: number) {
  if (!total) return 0;
  return Math.round((count / total) * 100);
}

function leaveChipClass(status: string) {
  if (status === "approved") return "ok";
  if (status === "pending") return "warn";
  return "danger";
}

function payrollChipClass(status: string) {
  if (status === "paid") return "ok";
  if (status === "posted") return "info";
  return "warn";
}

function DistributionList({
  rows,
  total,
  tone = "info",
}: {
  rows: Array<[string, number]>;
  total: number;
  tone?: "info" | "ok" | "warn" | "danger";
}) {
  if (!rows.length) {
    return (
      <div className="hr-empty">
        <p>No data yet.</p>
      </div>
    );
  }

  return (
    <ul className="hr-report-bars">
      {rows.map(([name, count]) => {
        const pct = share(count, total);
        return (
          <li key={name}>
            <div className="hr-report-bar-head">
              <strong>{name}</strong>
              <span>
                {count}
                <em>{pct}%</em>
              </span>
            </div>
            <div className="hr-report-bar-track" aria-hidden="true">
              <span className={`hr-report-bar-fill is-${tone}`} style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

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
  const leaveRows = leavePack.data || [];
  const payrollRows = payrollPack.data || [];

  const byCampus = new Map<string, number>();
  const byDept = new Map<string, number>();
  const byStatus = new Map<string, number>();
  for (const row of employees) {
    byCampus.set(row.campus || "—", (byCampus.get(row.campus || "—") || 0) + 1);
    const dept = Array.isArray(row.hr_departments)
      ? row.hr_departments[0]?.name
      : (row.hr_departments as { name?: string } | null)?.name;
    byDept.set(dept || "Unassigned", (byDept.get(dept || "Unassigned") || 0) + 1);
    byStatus.set(row.status, (byStatus.get(row.status) || 0) + 1);
  }

  const leaveApproved = leaveRows.filter((row) => row.status === "approved");
  const leaveDays = leaveApproved.reduce((sum, row) => sum + Number(row.days || 0), 0);
  const pendingLeave = leaveRows.filter((row) => row.status === "pending").length;
  const draftPayroll = payrollRows.filter((row) => row.status === "draft").length;
  const openRoles = (openingsPack.data || []).filter((row) => row.status === "open").length;
  const liveVacancies = (openingsPack.data || []).filter((row) => row.vacancy_id).length;
  const activeCount = byStatus.get("active") || 0;
  const headcount = employees.length;

  const deptRows = [...byDept.entries()].sort((a, b) => b[1] - a[1]);
  const campusRows = [...byCampus.entries()].sort((a, b) => b[1] - a[1]);
  const statusRows = [...byStatus.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => [
      EMPLOYEE_STATUS_LABELS[status as EmployeeStatus] || status,
      count,
    ] as [string, number]);

  const exports = [
    {
      href: `${HR_BASE}/reports/export?kind=employees`,
      icon: "fa-id-badge",
      title: "Employees",
      blurb: "Directory CSV with roles and status",
    },
    {
      href: `${HR_BASE}/reports/export?kind=leave`,
      icon: "fa-calendar-days",
      title: "Leave",
      blurb: "Requests, dates, and decisions",
    },
    {
      href: `${HR_BASE}/reports/export?kind=payroll`,
      icon: "fa-money-check-dollar",
      title: "Payroll",
      blurb: "Run totals for recent periods",
    },
  ];

  return (
    <div className="app-page ofc-page hr-page hr-reports">
      <PageHeader
        kicker="Insights"
        icon="fa-chart-column"
        title="Reports"
        description="Headcount mix, leave usage, and payroll summaries — ready to scan or export."
        actions={
          <>
            <a className="admin-hero-btn" href={`${HR_BASE}/reports/export?kind=employees`}>
              <i className="fa-solid fa-download" aria-hidden="true" />
              Employees CSV
            </a>
            <a className="admin-hero-btn is-primary" href={`${HR_BASE}/reports/export?kind=leave`}>
              <i className="fa-solid fa-download" aria-hidden="true" />
              Leave CSV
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

      <section className="hr-report-exports" aria-label="Exports">
        {exports.map((item) => (
          <a key={item.href} href={item.href} className="hr-report-export">
            <span className="hr-report-export-icon" aria-hidden="true">
              <i className={`fa-solid ${item.icon}`} />
            </span>
            <span className="hr-report-export-copy">
              <strong>{item.title}</strong>
              <em>{item.blurb}</em>
            </span>
            <span className="hr-report-export-action">
              Download
              <i className="fa-solid fa-arrow-down" aria-hidden="true" />
            </span>
          </a>
        ))}
      </section>

      <div className="hr-kpis hr-reports-kpis">
        <Link href={`${HR_BASE}/employees`} className="hr-kpi hr-kpi-link">
          <span>Headcount</span>
          <strong>{headcount}</strong>
          <em>{activeCount} active on record</em>
        </Link>
        <Link href={`${HR_BASE}/leave`} className="hr-kpi hr-kpi-link">
          <span>Leave days used</span>
          <strong>{leaveDays}</strong>
          <em>
            {leaveApproved.length} approved
            {pendingLeave ? ` · ${pendingLeave} pending` : ""}
          </em>
        </Link>
        <Link href={`${HR_BASE}/payroll`} className="hr-kpi hr-kpi-link">
          <span>Payroll runs</span>
          <strong>{payrollRows.length}</strong>
          <em>{draftPayroll ? `${draftPayroll} still draft` : "Recent periods"}</em>
        </Link>
        <div className="hr-kpi">
          <span>Campuses</span>
          <strong>{byCampus.size}</strong>
          <em>With staff on record</em>
        </div>
      </div>

      <div className="hr-reports-dist">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>By department</h2>
              <p>Where people sit in the directory</p>
            </div>
            <span className="hr-report-count">{headcount} people</span>
          </header>
          <div className="hr-panel-body">
            <DistributionList rows={deptRows} total={headcount} />
          </div>
        </section>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>By campus</h2>
              <p>Staff distribution across sites</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <DistributionList rows={campusRows} total={headcount} tone="ok" />
          </div>
        </section>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>By status</h2>
              <p>Active, leave, and terminated</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <DistributionList rows={statusRows} total={headcount} tone="warn" />
          </div>
        </section>
      </div>

      <section className="hr-panel">
        <header className="hr-panel-head">
          <div>
            <h2>Payroll summary</h2>
            <p>Recent runs and totals</p>
          </div>
          <div className="hr-reports-head-actions">
            <Link className="hr-overview-panel-link" href={`${HR_BASE}/payroll`}>
              Open payroll
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
            <a className="hr-overview-panel-link" href={`${HR_BASE}/reports/export?kind=payroll`}>
              Export CSV
              <i className="fa-solid fa-download" aria-hidden="true" />
            </a>
          </div>
        </header>
        <div className="hr-table-wrap hr-reports-table">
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
              {payrollRows.length ? (
                payrollRows.map((row) => {
                  const status = row.status as PayrollStatus;
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`${HR_BASE}/payroll/${row.id}`} className="hr-report-run">
                          {row.number}
                        </Link>
                      </td>
                      <td>
                        {row.period_label || `${formatDay(row.period_start)} – ${formatDay(row.period_end)}`}
                      </td>
                      <td className="hr-money">{money(Number(row.total_gross || 0), settings.currency_label)}</td>
                      <td className="hr-money">{money(Number(row.total_net || 0), settings.currency_label)}</td>
                      <td>
                        <span className={`hr-chip is-${payrollChipClass(status)}`}>
                          {PAYROLL_STATUS_LABELS[status] || status}
                        </span>
                      </td>
                    </tr>
                  );
                })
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
            <p>Latest leave activity across the team</p>
          </div>
          <div className="hr-reports-head-actions">
            <Link className="hr-overview-panel-link" href={`${HR_BASE}/leave`}>
              Open leave
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
            <a className="hr-overview-panel-link" href={`${HR_BASE}/reports/export?kind=leave`}>
              Export CSV
              <i className="fa-solid fa-download" aria-hidden="true" />
            </a>
          </div>
        </header>
        <div className="hr-table-wrap hr-reports-table">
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
              {leaveRows.length ? (
                leaveRows.slice(0, 20).map((row) => {
                  const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                  const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                  const name = (emp as { full_name?: string } | null)?.full_name || "—";
                  const status = row.status as LeaveStatus;
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className="hr-who">
                          <span className="hr-avatar" aria-hidden="true">
                            {initials(name === "—" ? "?" : name)}
                          </span>
                          <strong>{name}</strong>
                        </div>
                      </td>
                      <td>{(typ as { name?: string } | null)?.name || "—"}</td>
                      <td>
                        {formatDay(row.start_date)} – {formatDay(row.end_date)}
                      </td>
                      <td className="hr-money">{row.days}</td>
                      <td>
                        <span className={`hr-chip is-${leaveChipClass(status)}`}>
                          {LEAVE_STATUS_LABELS[status] || status}
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5}>
                    <div className="hr-empty">No leave activity yet.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <HrBriefingPanel
        metrics={{
          headcount,
          on_leave: byStatus.get("on_leave") || 0,
          open_roles: openRoles,
          live_vacancies: liveVacancies,
          pending_leave: pendingLeave,
          draft_payroll: draftPayroll,
          leave_days_used: leaveDays,
          departments: deptRows.map(([name, count]) => ({ name, count })),
          campuses: campusRows.map(([name, count]) => ({ name, count })),
        }}
      />
    </div>
  );
}
