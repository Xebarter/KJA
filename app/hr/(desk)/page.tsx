import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { HrBriefingPanel } from "@/components/hr/HrBriefingPanel";
import { initials } from "@/lib/applications";
import {
  EMPLOYEE_STATUS_LABELS,
  LEAVE_STATUS_LABELS,
  formatDay,
  money,
  schemaHint,
  todayKampala,
  type EmployeeStatus,
  type LeaveStatus,
} from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Overview" };

function leaveChipClass(status: string) {
  if (status === "approved") return "ok";
  if (status === "pending") return "warn";
  return "danger";
}

function employeeChipClass(status: string) {
  if (status === "active") return "ok";
  if (status === "on_leave") return "warn";
  return "danger";
}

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
  const headcount = employeesPack.count ?? employees.length;
  const onLeaveCount = onLeave.count ?? 0;
  const pendingLeaveCount = pendingLeave.count ?? 0;
  const draftPayrollCount = draftPayroll.count ?? 0;
  const openRolesCount = openRoles.count ?? 0;
  const leaveRows = recentLeave.data || [];
  const peopleRows = recentEmployees.data || [];

  const briefingMetrics = {
    headcount,
    on_leave: onLeaveCount,
    open_roles: openRolesCount,
    live_vacancies: openRolesCount,
    pending_leave: pendingLeaveCount,
    draft_payroll: draftPayrollCount,
    leave_days_used: 0,
    departments: [] as Array<{ name: string; count: number }>,
    campuses: [] as Array<{ name: string; count: number }>,
  };

  const attention = [
    pendingLeaveCount
      ? {
          href: `${HR_BASE}/leave`,
          icon: "fa-calendar-check",
          label: "Leave waiting",
          value: pendingLeaveCount,
          hint: pendingLeaveCount === 1 ? "1 request to review" : `${pendingLeaveCount} requests to review`,
          tone: "warn" as const,
        }
      : null,
    draftPayrollCount
      ? {
          href: `${HR_BASE}/payroll`,
          icon: "fa-money-check-dollar",
          label: "Draft payroll",
          value: draftPayrollCount,
          hint: draftPayrollCount === 1 ? "1 run still open" : `${draftPayrollCount} runs still open`,
          tone: "info" as const,
        }
      : null,
  ].filter(Boolean) as Array<{
    href: string;
    icon: string;
    label: string;
    value: number;
    hint: string;
    tone: "warn" | "info";
  }>;

  const shortcuts = [
    {
      href: `${HR_BASE}/employees`,
      icon: "fa-id-badge",
      title: "Employees",
      blurb: "Add records, update roles, open profiles",
    },
    {
      href: `${HR_BASE}/leave`,
      icon: "fa-calendar-days",
      title: "Leave",
      blurb: "Approve requests and check balances",
    },
    {
      href: `${HR_BASE}/attendance`,
      icon: "fa-user-check",
      title: "Attendance",
      blurb: "Mark present, late, or absent",
    },
    {
      href: `${HR_BASE}/payroll`,
      icon: "fa-money-check-dollar",
      title: "Payroll",
      blurb: "Build and post monthly runs",
    },
    {
      href: `${HR_BASE}/recruitment`,
      icon: "fa-user-plus",
      title: "Recruitment",
      blurb: "Openings, pipeline, and offers",
    },
    {
      href: `${HR_BASE}/reports`,
      icon: "fa-chart-column",
      title: "Reports",
      blurb: "Headcount, leave, and exports",
    },
  ];

  return (
    <div className="app-page ofc-page hr-page hr-overview">
      <PageHeader
        kicker="Desk"
        icon="fa-people-group"
        title="Overview"
        description={`People operations for today · ${formatDay(today)}`}
        actions={
          <>
            <Link className="admin-hero-btn" href={`${HR_BASE}/leave`}>
              Leave queue
              {pendingLeaveCount ? <em className="hr-overview-badge">{pendingLeaveCount}</em> : null}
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

      {attention.length ? (
        <section className="hr-overview-attention" aria-label="Needs attention">
          {attention.map((item) => (
            <Link key={item.href + item.label} href={item.href} className={`hr-overview-attention-card is-${item.tone}`}>
              <span className="hr-overview-attention-icon" aria-hidden="true">
                <i className={`fa-solid ${item.icon}`} />
              </span>
              <span className="hr-overview-attention-copy">
                <strong>{item.label}</strong>
                <em>{item.hint}</em>
              </span>
              <span className="hr-overview-attention-value">{item.value}</span>
              <i className="fa-solid fa-chevron-right hr-overview-attention-go" aria-hidden="true" />
            </Link>
          ))}
        </section>
      ) : (
        <section className="hr-overview-calm" aria-label="Status">
          <i className="fa-solid fa-circle-check" aria-hidden="true" />
          <div>
            <strong>All clear for now</strong>
            <p>No leave approvals or draft payroll runs waiting.</p>
          </div>
        </section>
      )}

      <div className="hr-kpis hr-overview-kpis">
        <Link href={`${HR_BASE}/employees`} className="hr-kpi hr-kpi-link">
          <span>Headcount</span>
          <strong>{headcount}</strong>
          <em>
            {active} active · as of {formatDay(today)}
          </em>
        </Link>
        <Link href={`${HR_BASE}/leave`} className="hr-kpi hr-kpi-link">
          <span>On leave</span>
          <strong>{onLeaveCount}</strong>
          <em>{pendingLeaveCount ? `${pendingLeaveCount} awaiting approval` : "No approvals waiting"}</em>
        </Link>
        <Link href={`${HR_BASE}/recruitment`} className="hr-kpi hr-kpi-link">
          <span>Open roles</span>
          <strong>{openRolesCount}</strong>
          <em>{openRolesCount ? "Live vacancies on careers" : "No live vacancies"}</em>
        </Link>
        <Link href={`${HR_BASE}/payroll`} className="hr-kpi hr-kpi-link">
          <span>Salary mass</span>
          <strong className="hr-money">{money(payrollMass, currency)}</strong>
          <em>Active + on leave base pay</em>
        </Link>
      </div>

      <div className="hr-overview-main">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Recent leave</h2>
              <p>Latest requests across the team</p>
            </div>
            <Link className="hr-overview-panel-link" href={`${HR_BASE}/leave`}>
              View all
              <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </Link>
          </header>
          <div className="hr-panel-body">
            {leaveRows.length ? (
              <ul className="hr-list-compact hr-overview-list">
                {leaveRows.map((row) => {
                  const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                  const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                  const name = (emp as { full_name?: string } | null)?.full_name || "Employee";
                  const leaveType = (typ as { name?: string } | null)?.name || "Leave";
                  const status = row.status as LeaveStatus;
                  return (
                    <li key={row.id}>
                      <div className="hr-who">
                        <span className="hr-avatar" aria-hidden="true">
                          {initials(name)}
                        </span>
                        <div>
                          <strong>{name}</strong>
                          <span>
                            {leaveType} · {formatDay(row.start_date)} – {formatDay(row.end_date)}
                            {row.days != null ? ` · ${row.days}d` : ""}
                          </span>
                        </div>
                      </div>
                      <span className={`hr-chip is-${leaveChipClass(status)}`}>
                        {LEAVE_STATUS_LABELS[status] || status}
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
              <h2>Shortcuts</h2>
              <p>Jump into everyday workflows</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <div className="hr-overview-shortcuts">
              {shortcuts.map((item) => (
                <Link key={item.href} href={item.href} className="hr-overview-shortcut">
                  <span className="hr-overview-shortcut-icon" aria-hidden="true">
                    <i className={`fa-solid ${item.icon}`} />
                  </span>
                  <span>
                    <strong>{item.title}</strong>
                    <em>{item.blurb}</em>
                  </span>
                </Link>
              ))}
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
          <Link className="hr-overview-panel-link" href={`${HR_BASE}/employees`}>
            Directory
            <i className="fa-solid fa-arrow-right" aria-hidden="true" />
          </Link>
        </header>
        <div className="hr-table-wrap hr-overview-table">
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
              {peopleRows.length ? (
                peopleRows.map((row) => {
                  const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0] : row.hr_departments;
                  const status = row.status as EmployeeStatus;
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link href={`${HR_BASE}/employees/${row.id}`} className="hr-who">
                          <span className="hr-avatar" aria-hidden="true">
                            {initials(row.full_name)}
                          </span>
                          <strong>{row.full_name}</strong>
                        </Link>
                      </td>
                      <td>{row.job_title || "—"}</td>
                      <td>{(dept as { name?: string } | null)?.name || "—"}</td>
                      <td>{formatDay(row.hire_date)}</td>
                      <td>
                        <span className={`hr-chip is-${employeeChipClass(status)}`}>
                          {EMPLOYEE_STATUS_LABELS[status] || status}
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

      <HrBriefingPanel metrics={briefingMetrics} />
    </div>
  );
}
