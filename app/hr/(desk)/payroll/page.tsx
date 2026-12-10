import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import { createPayrollRun } from "@/app/hr/(desk)/actions";
import { aiDraftPayrollNotes } from "@/app/hr/(desk)/ai-actions";
import { PAYROLL_STATUS_LABELS, formatDay, loadHrSettings, money, schemaHint, todayKampala } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Payroll" };

function monthBounds(today: string) {
  const [y, m] = today.split("-").map(Number);
  const start = `${y}-${String(m).padStart(2, "0")}-01`;
  const endDate = new Date(Date.UTC(y, m, 0));
  const end = endDate.toISOString().slice(0, 10);
  return { start, end, label: new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(endDate) };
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
      .select("id, number, period_label, period_start, period_end, status, total_gross, total_deductions, total_net, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
    auth.supabase.from("hr_employees").select("id", { count: "exact", head: true }).in("status", ["active", "on_leave"]),
  ]);

  const hint = schemaHint(runsPack.error?.message);
  const drafts = (runsPack.data || []).filter((row) => row.status === "draft").length;
  const employeeCount = staffCountPack.count ?? 0;

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="Pay"
        icon="fa-money-check-dollar"
        title="Payroll"
        description="Generate runs from active staff, post, and mark paid."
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
          <span>Runs</span>
          <strong>{runsPack.data?.length ?? 0}</strong>
          <em>Recent history</em>
        </div>
        <div className="hr-kpi">
          <span>Drafts</span>
          <strong>{drafts}</strong>
          <em>Need posting</em>
        </div>
        <div className="hr-kpi">
          <span>Currency</span>
          <strong style={{ fontSize: "1.2rem" }}>{settings.currency_label}</strong>
          <em>From settings</em>
        </div>
        <div className="hr-kpi">
          <span>Next number</span>
          <strong style={{ fontSize: "1.1rem" }}>
            {settings.payroll_prefix}-{String(settings.payroll_next).padStart(4, "0")}
          </strong>
          <em>Auto-assigned</em>
        </div>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Payroll runs</h2>
              <p>Open a run to review payslips</p>
            </div>
          </header>
          <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Period</th>
                  <th>Gross</th>
                  <th>Net</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(runsPack.data || []).length ? (
                  (runsPack.data || []).map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`${HR_BASE}/payroll/${row.id}`}>
                          <strong>{row.number}</strong>
                        </Link>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {row.period_label || `${formatDay(row.period_start)} – ${formatDay(row.period_end)}`}
                        </div>
                      </td>
                      <td>
                        {formatDay(row.period_start)} – {formatDay(row.period_end)}
                      </td>
                      <td className="hr-money">{money(Number(row.total_gross || 0), settings.currency_label)}</td>
                      <td className="hr-money">{money(Number(row.total_net || 0), settings.currency_label)}</td>
                      <td>
                        <span className={`hr-chip is-${row.status === "paid" ? "ok" : row.status === "posted" ? "info" : "warn"}`}>
                          {PAYROLL_STATUS_LABELS[row.status as keyof typeof PAYROLL_STATUS_LABELS] || row.status}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5}>
                      <div className="hr-empty">No payroll runs yet.</div>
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
              <h2>New run</h2>
              <p>Builds payslips from base pay + default allowances/deductions</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ActionForm action={createPayrollRun}>
              <label>
                Period label
                <input name="period_label" defaultValue={bounds.label} />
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
              <div className="hr-form-actions">
                <button type="submit" className="hr-btn is-primary">
                  Create draft run
                </button>
              </div>
            </ActionForm>
          </div>
        </section>
      </div>
    </div>
  );
}
