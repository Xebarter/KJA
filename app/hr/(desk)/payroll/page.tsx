import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import { createPayrollRun } from "@/app/hr/(desk)/actions";
import { aiDraftPayrollNotes } from "@/app/hr/(desk)/ai-actions";
import {
  PAYROLL_STATUS_LABELS,
  formatDay,
  loadHrSettings,
  money,
  schemaHint,
  todayKampala,
  type PayrollStatus,
} from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Payroll" };

function monthBounds(today: string) {
  const [y, m] = today.split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const endDate = new Date(Date.UTC(y, m, 0));
  const end = endDate.toISOString().slice(0, 10);
  return {
    start,
    end,
    label: new Intl.DateTimeFormat("en-GB", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(endDate),
  };
}

function payrollChipClass(status: string) {
  if (status === "paid") return "ok";
  if (status === "posted") return "info";
  return "warn";
}

export default async function HrPayrollPage() {
  const auth = await requireHr("payroll");
  if ("error" in auth) return null;
  const today = todayKampala();
  const bounds = monthBounds(today);
  const settings = await loadHrSettings(auth.supabase);

  const [runsPack, staffCountPack] = await Promise.all([
    auth.supabase
      .from("hr_payroll_runs")
      .select(
        "id, number, period_label, period_start, period_end, status, total_gross, total_deductions, total_net, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(50),
    auth.supabase
      .from("hr_employees")
      .select("id", { count: "exact", head: true })
      .in("status", ["active", "on_leave"]),
  ]);

  const hint = schemaHint(runsPack.error?.message);
  const runs = runsPack.data || [];
  const drafts = runs.filter((row) => row.status === "draft");
  const posted = runs.filter((row) => row.status === "posted");
  const paid = runs.filter((row) => row.status === "paid");
  const employeeCount = staffCountPack.count ?? 0;
  const nextNumber = `${settings.payroll_prefix}-${String(settings.payroll_next).padStart(4, "0")}`;
  const latestDraft = drafts[0] || null;

  return (
    <div className="app-page ofc-page hr-page hr-payroll">
      <PageHeader
        kicker="Pay"
        icon="fa-money-check-dollar"
        title="Payroll"
        description={`Build runs from active staff, review payslips, then post and mark paid · ${formatDay(today)}`}
        actions={
          <>
            {latestDraft ? (
              <Link className="admin-hero-btn" href={`${HR_BASE}/payroll/${latestDraft.id}`}>
                Open draft
                <em className="hr-overview-badge">{drafts.length}</em>
              </Link>
            ) : null}
            <a className="admin-hero-btn is-primary" href="#hr-payroll-new">
              New run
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

      {drafts.length || posted.length ? (
        <section className="hr-overview-attention" aria-label="Needs attention">
          {drafts.length ? (
            <Link
              href={latestDraft ? `${HR_BASE}/payroll/${latestDraft.id}` : "#hr-payroll-runs"}
              className="hr-overview-attention-card is-warn"
            >
              <span className="hr-overview-attention-icon" aria-hidden="true">
                <i className="fa-solid fa-file-pen" />
              </span>
              <span className="hr-overview-attention-copy">
                <strong>Draft runs</strong>
                <em>{drafts.length === 1 ? "1 run ready to review and post" : `${drafts.length} runs ready to review and post`}</em>
              </span>
              <span className="hr-overview-attention-value">{drafts.length}</span>
              <i className="fa-solid fa-chevron-right hr-overview-attention-go" aria-hidden="true" />
            </Link>
          ) : null}
          {posted.length ? (
            <Link href="#hr-payroll-runs" className="hr-overview-attention-card is-info">
              <span className="hr-overview-attention-icon" aria-hidden="true">
                <i className="fa-solid fa-stamp" />
              </span>
              <span className="hr-overview-attention-copy">
                <strong>Posted, unpaid</strong>
                <em>{posted.length === 1 ? "1 run waiting to be marked paid" : `${posted.length} runs waiting to be marked paid`}</em>
              </span>
              <span className="hr-overview-attention-value">{posted.length}</span>
              <i className="fa-solid fa-chevron-right hr-overview-attention-go" aria-hidden="true" />
            </Link>
          ) : null}
        </section>
      ) : (
        <section className="hr-overview-calm" aria-label="Status">
          <i className="fa-solid fa-circle-check" aria-hidden="true" />
          <div>
            <strong>No open payroll work</strong>
            <p>No draft or posted runs waiting. Start a new period when ready.</p>
          </div>
        </section>
      )}

      <div className="hr-kpis hr-payroll-kpis">
        <a href="#hr-payroll-runs" className="hr-kpi hr-kpi-link">
          <span>Runs</span>
          <strong>{runs.length}</strong>
          <em>Recent history</em>
        </a>
        <a href="#hr-payroll-runs" className="hr-kpi hr-kpi-link">
          <span>Drafts</span>
          <strong>{drafts.length}</strong>
          <em>{drafts.length ? "Need review & posting" : "None open"}</em>
        </a>
        <div className="hr-kpi">
          <span>Staff in scope</span>
          <strong>{employeeCount}</strong>
          <em>Active + on leave</em>
        </div>
        <div className="hr-kpi">
          <span>Next number</span>
          <strong className="hr-payroll-next">{nextNumber}</strong>
          <em>{settings.currency_label} · auto-assigned</em>
        </div>
      </div>

      <div className="hr-payroll-layout">
        <section id="hr-payroll-runs" className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Payroll runs</h2>
              <p>Open a run to review payslips and advance status</p>
            </div>
            <div className="hr-payroll-status-pills" aria-label="Run counts">
              <span className="is-warn">{drafts.length} draft</span>
              <span className="is-info">{posted.length} posted</span>
              <span className="is-ok">{paid.length} paid</span>
            </div>
          </header>
          <div className="hr-table-wrap hr-payroll-table">
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Period</th>
                  <th>Gross</th>
                  <th>Net</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {runs.length ? (
                  runs.map((row) => {
                    const status = row.status as PayrollStatus;
                    const period =
                      row.period_label || `${formatDay(row.period_start)} – ${formatDay(row.period_end)}`;
                    return (
                      <tr key={row.id} className={status === "draft" ? "is-draft" : undefined}>
                        <td>
                          <Link href={`${HR_BASE}/payroll/${row.id}`} className="hr-payroll-run-link">
                            <strong>{row.number}</strong>
                            <span>{period}</span>
                          </Link>
                        </td>
                        <td>
                          {formatDay(row.period_start)} – {formatDay(row.period_end)}
                        </td>
                        <td className="hr-money">
                          {money(Number(row.total_gross || 0), settings.currency_label)}
                        </td>
                        <td className="hr-money">
                          {money(Number(row.total_net || 0), settings.currency_label)}
                        </td>
                        <td>
                          <span className={`hr-chip is-${payrollChipClass(status)}`}>
                            {PAYROLL_STATUS_LABELS[status] || status}
                          </span>
                        </td>
                        <td>
                          <Link
                            href={`${HR_BASE}/payroll/${row.id}`}
                            className="hr-btn is-ghost is-compact"
                          >
                            Open
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className="hr-empty">
                        <i className="fa-solid fa-money-check-dollar" aria-hidden="true" />
                        <p>No payroll runs yet. Create the first draft for this period.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section id="hr-payroll-new" className="hr-panel hr-payroll-compose">
          <header className="hr-panel-head">
            <div>
              <h2>New run</h2>
              <p>
                Builds payslips for {employeeCount || "all"} staff from base pay plus default
                allowances and deductions
              </p>
            </div>
            <span className="hr-payroll-compose-badge">{nextNumber}</span>
          </header>
          <div className="hr-panel-body">
            <ActionForm action={createPayrollRun} className="hr-form hr-payroll-form">
              <label>
                Period label
                <input name="period_label" defaultValue={bounds.label} placeholder="e.g. March 2026" />
              </label>
              <div className="hr-form-grid">
                <label>
                  Start
                  <input type="date" name="period_start" required defaultValue={bounds.start} />
                </label>
                <label>
                  End
                  <input type="date" name="period_end" required defaultValue={bounds.end} />
                </label>
              </div>
              <AiTextField
                name="notes"
                label="Notes"
                rows={3}
                action={aiDraftPayrollNotes}
                fields={{ employee_count: employeeCount }}
                contextNames={["period_label", "period_start", "period_end"]}
              />
              <div className="hr-payroll-compose-foot">
                <p className="hr-ai-hint">Creates a draft — review payslips before posting.</p>
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Create draft run
                  </button>
                </div>
              </div>
            </ActionForm>
          </div>
        </section>
      </div>
    </div>
  );
}
