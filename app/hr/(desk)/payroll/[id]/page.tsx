import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { updatePayrollStatus } from "@/app/hr/(desk)/actions";
import { PAYROLL_STATUS_LABELS, formatDay, loadHrSettings, money, schemaHint } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Payroll run" };

export default async function HrPayrollRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireHr("payroll");
  if ("error" in auth) return null;

  const [{ data: run, error }, slipsPack, settings] = await Promise.all([
    auth.supabase.from("hr_payroll_runs").select("*").eq("id", id).maybeSingle(),
    auth.supabase
      .from("hr_payslips")
      .select("id, base_salary, allowances, deductions, gross, net, hr_employees(full_name, staff_no), hr_payslip_lines(id, kind, label, amount, sort_order)")
      .eq("run_id", id),
    loadHrSettings(auth.supabase),
  ]);

  if (!run) {
    if (schemaHint(error?.message)) {
      return (
        <div className="app-page ofc-page hr-page">
          <div className="hr-notice">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            <div>
              <h2>Database not ready</h2>
              <p>{schemaHint(error?.message)}</p>
            </div>
          </div>
        </div>
      );
    }
    notFound();
  }

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker={run.number}
        icon="fa-money-check-dollar"
        title={run.period_label || "Payroll run"}
        description={`${formatDay(run.period_start)} – ${formatDay(run.period_end)}`}
        actions={
          <Link className="admin-hero-btn" href={`${HR_BASE}/payroll`}>
            All runs
          </Link>
        }
      />

      <div className="hr-kpis">
        <div className="hr-kpi">
          <span>Gross</span>
          <strong className="hr-money">{money(Number(run.total_gross || 0), settings.currency_label)}</strong>
          <em>{slipsPack.data?.length ?? 0} payslips</em>
        </div>
        <div className="hr-kpi">
          <span>Deductions</span>
          <strong className="hr-money">{money(Number(run.total_deductions || 0), settings.currency_label)}</strong>
          <em>Across the run</em>
        </div>
        <div className="hr-kpi">
          <span>Net</span>
          <strong className="hr-money">{money(Number(run.total_net || 0), settings.currency_label)}</strong>
          <em>Payable</em>
        </div>
        <div className="hr-kpi">
          <span>Status</span>
          <strong style={{ fontSize: "1.15rem" }}>
            {PAYROLL_STATUS_LABELS[run.status as keyof typeof PAYROLL_STATUS_LABELS] || run.status}
          </strong>
          <em>
            <span className="hr-inline-actions" style={{ marginTop: "0.35rem" }}>
              {run.status === "draft" ? (
                <ActionForm action={updatePayrollStatus}>
                  <input type="hidden" name="id" value={run.id} />
                  <input type="hidden" name="status" value="posted" />
                  <button type="submit" className="hr-btn is-primary">
                    Post
                  </button>
                </ActionForm>
              ) : null}
              {run.status === "posted" ? (
                <ActionForm action={updatePayrollStatus}>
                  <input type="hidden" name="id" value={run.id} />
                  <input type="hidden" name="status" value="paid" />
                  <button type="submit" className="hr-btn is-primary">
                    Mark paid
                  </button>
                </ActionForm>
              ) : null}
            </span>
          </em>
        </div>
      </div>

      <section className="hr-panel">
        <header className="hr-panel-head">
          <div>
            <h2>Payslips</h2>
            <p>Base pay with default allowances and deductions</p>
          </div>
        </header>
        <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Base</th>
                <th>Allowances</th>
                <th>Deductions</th>
                <th>Net</th>
                <th>Lines</th>
              </tr>
            </thead>
            <tbody>
              {(slipsPack.data || []).map((slip) => {
                const emp = Array.isArray(slip.hr_employees) ? slip.hr_employees[0] : slip.hr_employees;
                const lines = Array.isArray(slip.hr_payslip_lines) ? slip.hr_payslip_lines : [];
                return (
                  <tr key={slip.id}>
                    <td>
                      <strong>{(emp as { full_name?: string } | null)?.full_name || "—"}</strong>
                      <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                        {(emp as { staff_no?: string } | null)?.staff_no || ""}
                      </div>
                    </td>
                    <td className="hr-money">{money(Number(slip.base_salary || 0), settings.currency_label)}</td>
                    <td className="hr-money">{money(Number(slip.allowances || 0), settings.currency_label)}</td>
                    <td className="hr-money">{money(Number(slip.deductions || 0), settings.currency_label)}</td>
                    <td className="hr-money">{money(Number(slip.net || 0), settings.currency_label)}</td>
                    <td>
                      <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                        {lines
                          .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
                          .map((line) => `${line.label} ${money(Number(line.amount || 0), settings.currency_label)}`)
                          .join(" · ") || "—"}
                      </div>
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
