import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import { GoalSuggestField } from "@/components/hr/GoalSuggestField";
import { saveGoal, savePerformanceCycle, saveReview, toggleGoal } from "@/app/hr/(desk)/actions";
import { aiDraftReviewSummary } from "@/app/hr/(desk)/ai-actions";
import { initials } from "@/lib/applications";
import {
  REVIEW_STATUS_LABELS,
  formatDay,
  schemaHint,
  todayKampala,
  type ReviewStatus,
} from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Performance" };

const CYCLE_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  open: "Open",
  closed: "Closed",
};

function reviewChipClass(status: string) {
  if (status === "completed") return "ok";
  if (status === "in_progress") return "info";
  return "warn";
}

function cycleChipClass(status: string) {
  if (status === "open") return "ok";
  if (status === "draft") return "warn";
  return "danger";
}

function ratingLabel(rating: number | null | undefined) {
  if (rating == null || Number.isNaN(Number(rating))) return "Not rated";
  return `${Number(rating).toFixed(Number(rating) % 1 ? 1 : 0)} / 5`;
}

export default async function HrPerformancePage({
  searchParams,
}: {
  searchParams?: Promise<{ review?: string }>;
}) {
  const auth = await requireHr("performance");
  if ("error" in auth) return null;
  const params = (await searchParams) || {};
  const selectedId = params.review || "";
  const today = todayKampala();

  const [cyclesPack, reviewsPack, employeesPack, goalsPack] = await Promise.all([
    auth.supabase
      .from("hr_performance_cycles")
      .select("id, name, period_start, period_end, status, notes")
      .order("period_start", { ascending: false }),
    auth.supabase
      .from("hr_reviews")
      .select(
        "id, cycle_id, employee_id, rating, status, reviewer_name, summary, updated_at, hr_employees(full_name, job_title), hr_performance_cycles(name, period_start, period_end, status)",
      )
      .order("updated_at", { ascending: false })
      .limit(120),
    auth.supabase
      .from("hr_employees")
      .select("id, full_name, job_title")
      .neq("status", "terminated")
      .order("full_name"),
    auth.supabase
      .from("hr_goals")
      .select("id, title, done, review_id, sort_order, hr_reviews(hr_employees(full_name))")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(80),
  ]);

  const hint = schemaHint(cyclesPack.error?.message);
  const cycles = cyclesPack.data || [];
  const reviews = reviewsPack.data || [];
  const employees = employeesPack.data || [];
  const goals = goalsPack.data || [];
  const openCycles = cycles.filter((row) => row.status === "open");
  const pending = reviews.filter((row) => row.status === "pending");
  const inProgress = reviews.filter((row) => row.status === "in_progress");
  const completed = reviews.filter((row) => row.status === "completed");
  const openCount = pending.length + inProgress.length;

  const selected = reviews.find((row) => row.id === selectedId) || null;
  const selectedGoals = selected ? goals.filter((goal) => goal.review_id === selected.id) : [];
  const selectedEmp = selected
    ? Array.isArray(selected.hr_employees)
      ? selected.hr_employees[0]
      : selected.hr_employees
    : null;
  const selectedCycle = selected
    ? Array.isArray(selected.hr_performance_cycles)
      ? selected.hr_performance_cycles[0]
      : selected.hr_performance_cycles
    : null;
  const selectedName = (selectedEmp as { full_name?: string } | null)?.full_name || "Employee";
  const selectedTitle = (selectedEmp as { job_title?: string } | null)?.job_title || "";
  const selectedCycleName = (selectedCycle as { name?: string } | null)?.name || "Cycle";

  const reviewOptions = reviews.map((row) => {
    const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
    const cycle = Array.isArray(row.hr_performance_cycles)
      ? row.hr_performance_cycles[0]
      : row.hr_performance_cycles;
    const name = (emp as { full_name?: string } | null)?.full_name || "Employee";
    const cycleName = (cycle as { name?: string } | null)?.name || "Cycle";
    return {
      id: row.id,
      employeeName: name,
      label: `${name} · ${cycleName} · ${REVIEW_STATUS_LABELS[row.status as ReviewStatus] || row.status}`,
    };
  });

  const queue = [...pending, ...inProgress];
  const recentCompleted = completed.slice(0, 6);

  return (
    <div className={`app-page ofc-page hr-page hr-performance${selected ? " is-conducting" : ""}`}>
      <PageHeader
        kicker="Talent"
        icon="fa-chart-line"
        title="Performance"
        description={`Run appraisals by cycle — pick a person, score, summarise, set goals · ${formatDay(today)}`}
        actions={
          selected ? (
            <Link className="admin-hero-btn" href={`${HR_BASE}/performance`}>
              Back to queue
            </Link>
          ) : (
            <>
              <a className="admin-hero-btn" href="#hr-perf-setup">
                Cycles
              </a>
              <a className="admin-hero-btn is-primary" href="#hr-perf-workspace">
                Start appraisal
              </a>
            </>
          )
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

      <div className="hr-kpis hr-performance-kpis">
        <div className="hr-kpi">
          <span>Open now</span>
          <strong>{openCount}</strong>
          <em>
            {pending.length} pending · {inProgress.length} in progress
          </em>
        </div>
        <div className="hr-kpi">
          <span>Completed</span>
          <strong>{completed.length}</strong>
          <em>This desk history</em>
        </div>
        <div className="hr-kpi">
          <span>Open cycles</span>
          <strong>{openCycles.length}</strong>
          <em>{cycles.length} total</em>
        </div>
        <div className="hr-kpi">
          <span>Staff</span>
          <strong>{employees.length}</strong>
          <em>Ready to appraise</em>
        </div>
      </div>

      <div id="hr-perf-workspace" className="hr-performance-workspace">
        <aside className="hr-panel hr-performance-rail" aria-label="Appraisal queue">
          <header className="hr-panel-head">
            <div>
              <h2>Queue</h2>
              <p>Tap a person to continue</p>
            </div>
            {openCount ? <span className="hr-report-count">{openCount} open</span> : null}
          </header>
          <div className="hr-panel-body">
            {queue.length ? (
              <ul className="hr-performance-rail-list">
                {queue.map((row) => {
                  const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                  const cycle = Array.isArray(row.hr_performance_cycles)
                    ? row.hr_performance_cycles[0]
                    : row.hr_performance_cycles;
                  const name = (emp as { full_name?: string } | null)?.full_name || "Employee";
                  const title = (emp as { job_title?: string } | null)?.job_title || "";
                  const cycleName = (cycle as { name?: string } | null)?.name || "Cycle";
                  const status = row.status as ReviewStatus;
                  const active = row.id === selectedId;
                  return (
                    <li key={row.id}>
                      <Link
                        href={`${HR_BASE}/performance?review=${row.id}`}
                        className={`hr-performance-rail-item${active ? " is-active" : ""}`}
                      >
                        <span className="hr-avatar" aria-hidden="true">
                          {initials(name)}
                        </span>
                        <span className="hr-performance-rail-copy">
                          <strong>{name}</strong>
                          <em>
                            {cycleName}
                            {title ? ` · ${title}` : ""}
                          </em>
                        </span>
                        <span className={`hr-chip is-${reviewChipClass(status)}`}>
                          {status === "pending" ? "Start" : "Active"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="hr-performance-rail-empty">
                <p>Queue is clear. Start an appraisal on the right.</p>
              </div>
            )}

            {recentCompleted.length ? (
              <div className="hr-performance-rail-done">
                <h3>Completed</h3>
                <ul>
                  {recentCompleted.map((row) => {
                    const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                    const name = (emp as { full_name?: string } | null)?.full_name || "Employee";
                    const active = row.id === selectedId;
                    return (
                      <li key={row.id}>
                        <Link
                          href={`${HR_BASE}/performance?review=${row.id}`}
                          className={active ? "is-active" : undefined}
                        >
                          <span>{name}</span>
                          <em>{ratingLabel(row.rating as number | null)}</em>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        </aside>

        <section className="hr-panel hr-performance-stage" aria-label="Appraisal workspace">
          {selected ? (
            <>
              <header className="hr-panel-head hr-performance-stage-head">
                <div className="hr-performance-conduct-who">
                  <span className="hr-avatar is-lg" aria-hidden="true">
                    {initials(selectedName)}
                  </span>
                  <div>
                    <h2>{selectedName}</h2>
                    <p>
                      {selectedCycleName}
                      {selectedTitle ? ` · ${selectedTitle}` : ""}
                      {(selectedCycle as { period_start?: string } | null)?.period_start
                        ? ` · ${formatDay((selectedCycle as { period_start: string }).period_start)} – ${formatDay((selectedCycle as { period_end: string }).period_end)}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="hr-performance-stage-meta">
                  <span className={`hr-chip is-${reviewChipClass(selected.status)}`}>
                    {REVIEW_STATUS_LABELS[selected.status as ReviewStatus] || selected.status}
                  </span>
                  <Link href={`${HR_BASE}/performance`} className="hr-overview-panel-link">
                    Close
                  </Link>
                </div>
              </header>

              <div className="hr-panel-body hr-performance-stage-body">
                <ActionForm action={saveReview} className="hr-form hr-performance-form">
                  <input type="hidden" name="id" value={selected.id} />
                  <input type="hidden" name="cycle_id" value={selected.cycle_id} />
                  <input type="hidden" name="employee_id" value={selected.employee_id} />

                  <div className="hr-performance-score-row">
                    <label>
                      Reviewer
                      <input
                        name="reviewer_name"
                        defaultValue={selected.reviewer_name || ""}
                        placeholder="Who is conducting this appraisal?"
                      />
                    </label>
                    <label>
                      Rating
                      <input
                        name="rating"
                        type="number"
                        min="0"
                        max="5"
                        step="0.5"
                        defaultValue={selected.rating ?? ""}
                        placeholder="0–5"
                      />
                    </label>
                    <label>
                      Status
                      <select
                        name="status"
                        defaultValue={selected.status === "pending" ? "in_progress" : selected.status}
                      >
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
                    label="Appraisal summary"
                    rows={7}
                    defaultValue={selected.summary || ""}
                    placeholder="Strengths, development areas, and agreed next steps…"
                    action={aiDraftReviewSummary}
                    fields={{
                      employee_name: selectedName,
                      cycle_name: selectedCycleName,
                      reviewer_name: selected.reviewer_name || "",
                      rating: selected.rating ?? "",
                    }}
                    contextNames={["reviewer_name", "rating", "status"]}
                  />

                  <div className="hr-performance-conduct-foot">
                    <p className="hr-ai-hint">Use In progress while drafting. Set Completed when finished.</p>
                    <div className="hr-form-actions">
                      <button type="submit" className="hr-btn is-primary">
                        Save appraisal
                      </button>
                    </div>
                  </div>
                </ActionForm>

                <div className="hr-performance-goals-block">
                  <div className="hr-performance-goals-head">
                    <div>
                      <h3>Goals</h3>
                      <p>Commitments from this appraisal</p>
                    </div>
                    <span className="hr-report-count">
                      {selectedGoals.filter((g) => g.done).length}/{selectedGoals.length} done
                    </span>
                  </div>

                  {selectedGoals.length ? (
                    <ul className="hr-performance-goals">
                      {selectedGoals.map((goal) => (
                        <li key={goal.id} className={goal.done ? "is-done" : undefined}>
                          <strong>{goal.title}</strong>
                          <ActionForm action={toggleGoal} className="hr-inline-actions">
                            <input type="hidden" name="id" value={goal.id} />
                            <input type="hidden" name="review_id" value={selected.id} />
                            <input type="hidden" name="done" value={goal.done ? "0" : "1"} />
                            <button
                              type="submit"
                              className={`hr-btn is-compact ${goal.done ? "is-ghost" : "is-primary"}`}
                            >
                              {goal.done ? "Reopen" : "Done"}
                            </button>
                          </ActionForm>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="hr-performance-goals-empty">No goals yet — add the first one below.</p>
                  )}

                  <ActionForm action={saveGoal} className="hr-form hr-performance-goal-add">
                    <GoalSuggestField
                      reviews={reviewOptions}
                      defaultReviewId={selected.id}
                      hideReviewSelect
                    />
                    <div className="hr-form-actions">
                      <button type="submit" className="hr-btn is-soft is-compact">
                        Add goal
                      </button>
                    </div>
                  </ActionForm>
                </div>
              </div>
            </>
          ) : (
            <>
              <header className="hr-panel-head">
                <div>
                  <h2>Start appraisal</h2>
                  <p>Assign someone to a cycle, then open them from the queue to score</p>
                </div>
              </header>
              <div className="hr-panel-body">
                {openCycles.length ? (
                  <ActionForm action={saveReview} className="hr-form hr-performance-start-form">
                    <div className="hr-performance-start-grid">
                      <label>
                        Cycle
                        <select name="cycle_id" required defaultValue={openCycles[0]?.id || ""}>
                          {openCycles.map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.name}
                            </option>
                          ))}
                          {cycles
                            .filter((row) => row.status !== "open")
                            .map((row) => (
                              <option key={row.id} value={row.id}>
                                {row.name} ({CYCLE_STATUS_LABELS[row.status] || row.status})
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
                          {employees.map((row) => (
                            <option key={row.id} value={row.id}>
                              {row.full_name}
                              {row.job_title ? ` · ${row.job_title}` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Reviewer
                        <input name="reviewer_name" placeholder="Who will conduct this?" />
                      </label>
                    </div>
                    <input type="hidden" name="status" value="pending" />
                    <div className="hr-performance-start-foot">
                      <p className="hr-ai-hint">Creates a pending appraisal and opens it for scoring.</p>
                      <button type="submit" className="hr-btn is-primary">
                        Start appraisal
                      </button>
                    </div>
                  </ActionForm>
                ) : (
                  <div className="hr-performance-need-cycle">
                    <div>
                      <strong>Open a cycle first</strong>
                      <p>Appraisals need an open review window before you can assign staff.</p>
                    </div>
                    <a className="hr-btn is-soft" href="#hr-perf-setup">
                      Set up cycle
                    </a>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <section id="hr-perf-setup" className="hr-panel hr-performance-setup">
        <header className="hr-panel-head">
          <div>
            <h2>Cycles</h2>
            <p>Review windows for the team</p>
          </div>
          <span className="hr-report-count">{openCycles.length} open</span>
        </header>
        <div className="hr-panel-body hr-performance-setup-body">
          <div className="hr-performance-setup-list">
            {cycles.length ? (
              <ul className="hr-performance-cycle-list">
                {cycles.map((row) => {
                  const linked = reviews.filter((review) => review.cycle_id === row.id);
                  const done = linked.filter((review) => review.status === "completed").length;
                  return (
                    <li key={row.id}>
                      <div>
                        <strong>{row.name}</strong>
                        <em>
                          {formatDay(row.period_start)} – {formatDay(row.period_end)}
                          {linked.length
                            ? ` · ${done}/${linked.length} done`
                            : " · No appraisals yet"}
                        </em>
                      </div>
                      <span className={`hr-chip is-${cycleChipClass(row.status)}`}>
                        {CYCLE_STATUS_LABELS[row.status] || row.status}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="hr-performance-goals-empty">No cycles yet — create the first below.</p>
            )}
          </div>

          <details className="hr-performance-setup-new" id="hr-perf-new-cycle">
            <summary>
              <span>New cycle</span>
              <i className="fa-solid fa-plus" aria-hidden="true" />
            </summary>
            <ActionForm action={savePerformanceCycle} className="hr-form">
              <label>
                Name
                <input name="name" required placeholder="e.g. Mid-year 2026" />
              </label>
              <div className="hr-form-grid">
                <label>
                  Start
                  <input type="date" name="period_start" required defaultValue={today} />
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
                <textarea name="notes" placeholder="Optional guidance for reviewers" rows={2} />
              </label>
              <div className="hr-form-actions">
                <button type="submit" className="hr-btn is-primary">
                  Save cycle
                </button>
              </div>
            </ActionForm>
          </details>
        </div>
      </section>
    </div>
  );
}
