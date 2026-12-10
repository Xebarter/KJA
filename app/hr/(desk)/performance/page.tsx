import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import { GoalSuggestField } from "@/components/hr/GoalSuggestField";
import { saveGoal, savePerformanceCycle, saveReview, toggleGoal } from "@/app/hr/(desk)/actions";
import { aiDraftReviewSummary } from "@/app/hr/(desk)/ai-actions";
import { REVIEW_STATUS_LABELS, formatDay, schemaHint, todayKampala } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Performance" };

export default async function HrPerformancePage() {
  const auth = await requireHr("performance");
  if ("error" in auth) return null;

  const [cyclesPack, reviewsPack, employeesPack, goalsPack] = await Promise.all([
    auth.supabase
      .from("hr_performance_cycles")
      .select("id, name, period_start, period_end, status, notes")
      .order("period_start", { ascending: false }),
    auth.supabase
      .from("hr_reviews")
      .select("id, cycle_id, rating, status, reviewer_name, summary, hr_employees(full_name), hr_performance_cycles(name)")
      .order("updated_at", { ascending: false })
      .limit(80),
    auth.supabase.from("hr_employees").select("id, full_name").neq("status", "terminated").order("full_name"),
    auth.supabase
      .from("hr_goals")
      .select("id, title, done, review_id, hr_reviews(hr_employees(full_name))")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const hint = schemaHint(cyclesPack.error?.message);
  const openCycles = (cyclesPack.data || []).filter((row) => row.status === "open");

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="Talent"
        icon="fa-chart-line"
        title="Performance"
        description="Review cycles, ratings, and goals for the team."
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
          <span>Cycles</span>
          <strong>{cyclesPack.data?.length ?? 0}</strong>
          <em>{openCycles.length} open</em>
        </div>
        <div className="hr-kpi">
          <span>Reviews</span>
          <strong>{reviewsPack.data?.length ?? 0}</strong>
          <em>{(reviewsPack.data || []).filter((row) => row.status === "completed").length} completed</em>
        </div>
        <div className="hr-kpi">
          <span>Goals</span>
          <strong>{goalsPack.data?.length ?? 0}</strong>
          <em>{(goalsPack.data || []).filter((row) => row.done).length} done</em>
        </div>
        <div className="hr-kpi">
          <span>Today</span>
          <strong style={{ fontSize: "1.1rem" }}>{formatDay(todayKampala())}</strong>
          <em>Review calendar</em>
        </div>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Reviews</h2>
              <p>Assigned appraisals</p>
            </div>
          </header>
          <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Cycle</th>
                  <th>Rating</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(reviewsPack.data || []).length ? (
                  (reviewsPack.data || []).map((row) => {
                    const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                    const cycle = Array.isArray(row.hr_performance_cycles)
                      ? row.hr_performance_cycles[0]
                      : row.hr_performance_cycles;
                    return (
                      <tr key={row.id}>
                        <td>
                          <strong>{(emp as { full_name?: string } | null)?.full_name || "—"}</strong>
                          <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                            {row.reviewer_name || "No reviewer"} · {row.summary || "No summary"}
                          </div>
                        </td>
                        <td>{(cycle as { name?: string } | null)?.name || "—"}</td>
                        <td>{row.rating ?? "—"}</td>
                        <td>
                          <span className={`hr-chip is-${row.status === "completed" ? "ok" : row.status === "in_progress" ? "info" : "warn"}`}>
                            {REVIEW_STATUS_LABELS[row.status as keyof typeof REVIEW_STATUS_LABELS] || row.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4}>
                      <div className="hr-empty">No reviews yet.</div>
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
                <h2>New cycle</h2>
                <p>Open a review window</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={savePerformanceCycle}>
                <label>
                  Name
                  <input name="name" required placeholder="e.g. Mid-year 2026" />
                </label>
                <div className="hr-form-grid">
                  <label>
                    Start
                    <input type="date" name="period_start" required defaultValue={todayKampala()} />
                  </label>
                  <label>
                    End
                    <input type="date" name="period_end" required />
                  </label>
                </div>
                <label>
                  Status
                  <select name="status" defaultValue="open">
                    <option value="draft">Draft</option>
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                </label>
                <label>
                  Notes
                  <textarea name="notes" />
                </label>
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Save cycle
                  </button>
                </div>
              </ActionForm>
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Assign review</h2>
                <p>Link an employee to a cycle</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveReview}>
                <label>
                  Cycle
                  <select name="cycle_id" required defaultValue="">
                    <option value="" disabled>
                      Choose…
                    </option>
                    {(cyclesPack.data || []).map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Employee
                  <select name="employee_id" required defaultValue="">
                    <option value="" disabled>
                      Choose…
                    </option>
                    {(employeesPack.data || []).map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.full_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Reviewer
                  <input name="reviewer_name" />
                </label>
                <div className="hr-form-grid">
                  <label>
                    Rating
                    <input name="rating" type="number" min="0" max="5" step="0.5" />
                  </label>
                  <label>
                    Status
                    <select name="status" defaultValue="pending">
                      {Object.entries(REVIEW_STATUS_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <AiTextField
                  name="summary"
                  label="Summary"
                  rows={4}
                  action={aiDraftReviewSummary}
                  contextNames={["employee_id", "cycle_id", "reviewer_name", "rating"]}
                  contextMap={{
                    employee_id: "employee_name",
                    cycle_id: "cycle_name",
                  }}
                  resolveSelectLabels={["employee_id", "cycle_id"]}
                />
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Save review
                  </button>
                </div>
              </ActionForm>
            </div>
          </section>
        </div>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Goals</h2>
              <p>Checklist against reviews</p>
            </div>
          </header>
          <div className="hr-panel-body">
            {(goalsPack.data || []).length ? (
              <ul className="hr-list-compact">
                {(goalsPack.data || []).map((goal) => {
                  const review = Array.isArray(goal.hr_reviews) ? goal.hr_reviews[0] : goal.hr_reviews;
                  const empRaw = review && "hr_employees" in (review as object) ? (review as { hr_employees?: unknown }).hr_employees : null;
                  const emp = Array.isArray(empRaw) ? empRaw[0] : empRaw;
                  return (
                    <li key={goal.id}>
                      <div>
                        <strong style={{ textDecoration: goal.done ? "line-through" : undefined }}>{goal.title}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {(emp as { full_name?: string } | null)?.full_name || "Review"}
                        </div>
                      </div>
                      <ActionForm action={toggleGoal}>
                        <input type="hidden" name="id" value={goal.id} />
                        <input type="hidden" name="done" value={goal.done ? "0" : "1"} />
                        <button type="submit" className={`hr-btn ${goal.done ? "" : "is-primary"}`}>
                          {goal.done ? "Reopen" : "Done"}
                        </button>
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="hr-empty">
                <p>No goals yet.</p>
              </div>
            )}
          </div>
        </section>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Add goal</h2>
              <p>Attach to an existing review</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ActionForm action={saveGoal}>
              <GoalSuggestField
                reviews={(reviewsPack.data || []).map((row) => {
                  const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                  const name = (emp as { full_name?: string } | null)?.full_name || "Employee";
                  return {
                    id: row.id,
                    employeeName: name,
                    label: `${name} · ${REVIEW_STATUS_LABELS[row.status as keyof typeof REVIEW_STATUS_LABELS]}`,
                  };
                })}
              />
              <div className="hr-form-actions">
                <button type="submit" className="hr-btn is-primary">
                  Add goal
                </button>
              </div>
            </ActionForm>
          </div>
        </section>
      </div>
    </div>
  );
}
