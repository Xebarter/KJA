import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import { LeaveDecisionActions } from "@/components/hr/LeaveDecisionActions";
import { saveLeaveRequest } from "@/app/hr/(desk)/actions";
import { aiDraftLeaveReason } from "@/app/hr/(desk)/ai-actions";
import { LEAVE_STATUS_LABELS, formatDay, schemaHint, todayKampala } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Leave" };

export default async function HrLeavePage() {
  const auth = await requireHr("leave");
  if ("error" in auth) return null;

  const [requestsPack, employeesPack, typesPack, balancesPack] = await Promise.all([
    auth.supabase
      .from("hr_leave_requests")
      .select(
        "id, start_date, end_date, days, reason, status, created_at, hr_employees(full_name, staff_no), hr_leave_types(name)",
      )
      .order("created_at", { ascending: false })
      .limit(100),
    auth.supabase
      .from("hr_employees")
      .select("id, full_name")
      .neq("status", "terminated")
      .order("full_name"),
    auth.supabase.from("hr_leave_types").select("id, name, days_per_year").eq("active", true).order("sort_order"),
    auth.supabase
      .from("hr_leave_balances")
      .select("id, year, entitled, used, hr_employees(full_name), hr_leave_types(name)")
      .order("year", { ascending: false })
      .limit(40),
  ]);

  const hint = schemaHint(requestsPack.error?.message);
  const pending = (requestsPack.data || []).filter((row) => row.status === "pending");

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="People"
        icon="fa-calendar-days"
        title="Leave"
        description="Requests, approvals, and annual balances."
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
          <span>Pending</span>
          <strong>{pending.length}</strong>
          <em>Awaiting decision</em>
        </div>
        <div className="hr-kpi">
          <span>Types</span>
          <strong>{typesPack.data?.length ?? 0}</strong>
          <em>Configured leave types</em>
        </div>
        <div className="hr-kpi">
          <span>Balances</span>
          <strong>{balancesPack.data?.length ?? 0}</strong>
          <em>Tracked entitlements</em>
        </div>
        <div className="hr-kpi">
          <span>Today</span>
          <strong style={{ fontSize: "1.1rem" }}>{formatDay(todayKampala())}</strong>
          <em>Kampala calendar</em>
        </div>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Request queue</h2>
              <p>Approve or reject pending leave</p>
            </div>
          </header>
          <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(requestsPack.data || []).length ? (
                  (requestsPack.data || []).map((row) => {
                    const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                    const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                    return (
                      <tr key={row.id}>
                        <td>
                          <strong>{(emp as { full_name?: string } | null)?.full_name || "—"}</strong>
                          <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                            {row.reason || "No reason given"}
                          </div>
                        </td>
                        <td>{(typ as { name?: string } | null)?.name || "—"}</td>
                        <td>
                          {formatDay(row.start_date)} – {formatDay(row.end_date)}
                          <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                            {row.days} day{Number(row.days) === 1 ? "" : "s"}
                          </div>
                        </td>
                        <td>
                          <span className={`hr-chip is-${row.status === "approved" ? "ok" : row.status === "pending" ? "warn" : "danger"}`}>
                            {LEAVE_STATUS_LABELS[row.status as keyof typeof LEAVE_STATUS_LABELS] || row.status}
                          </span>
                        </td>
                        <td>
                          {row.status === "pending" ? (
                            <LeaveDecisionActions
                              id={row.id}
                              employeeName={(emp as { full_name?: string } | null)?.full_name || ""}
                              leaveType={(typ as { name?: string } | null)?.name || ""}
                              startDate={row.start_date}
                              endDate={row.end_date}
                              days={Number(row.days || 0)}
                              reason={row.reason || ""}
                            />
                          ) : (
                            <span className="hr-muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5}>
                      <div className="hr-empty">No leave requests yet.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div style={{ display: "grid", gap: "0.85rem" }}>
          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>New request</h2>
                <p>Log leave for an employee</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveLeaveRequest}>
                <label>
                  Employee
                  <select name="employee_id" required defaultValue="">
                    <option value="" disabled>
                      Choose…
                    </option>
                    {(employeesPack.data || []).map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Leave type
                  <select name="leave_type_id" required defaultValue="">
                    <option value="" disabled>
                      Choose…
                    </option>
                    {(typesPack.data || []).map((typ) => (
                      <option key={typ.id} value={typ.id}>
                        {typ.name} ({typ.days_per_year}/yr)
                      </option>
                    ))}
                  </select>
                </label>
                <div className="hr-form-grid">
                  <label>
                    Start
                    <input type="date" name="start_date" required defaultValue={todayKampala()} />
                  </label>
                  <label>
                    End
                    <input type="date" name="end_date" required defaultValue={todayKampala()} />
                  </label>
                </div>
                <AiTextField
                  name="reason"
                  label="Reason"
                  rows={3}
                  action={aiDraftLeaveReason}
                  contextNames={["employee_id", "leave_type_id", "start_date", "end_date"]}
                  contextMap={{
                    employee_id: "employee_name",
                    leave_type_id: "leave_type",
                  }}
                  resolveSelectLabels={["employee_id", "leave_type_id"]}
                />
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Submit request
                  </button>
                </div>
              </ActionForm>
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Balances</h2>
                <p>Used vs entitled by year</p>
              </div>
            </header>
            <div className="hr-panel-body">
              {(balancesPack.data || []).length ? (
                <ul className="hr-list-compact">
                  {(balancesPack.data || []).map((row) => {
                    const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                    const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                    return (
                      <li key={row.id}>
                        <div>
                          <strong>{(emp as { full_name?: string } | null)?.full_name || "—"}</strong>
                          <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                            {(typ as { name?: string } | null)?.name || "Leave"} · {row.year}
                          </div>
                        </div>
                        <span className="hr-chip is-info">
                          {row.used}/{row.entitled}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="hr-empty">
                  <p>Balances appear after approvals.</p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
