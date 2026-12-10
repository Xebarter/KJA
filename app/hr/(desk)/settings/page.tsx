import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import {
  saveAllowanceType,
  saveDeductionType,
  saveDepartment,
  saveGrade,
  saveHrSettings,
  saveLeaveType,
} from "@/app/hr/(desk)/actions";
import { loadHrSettings, schemaHint } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Settings" };

export default async function HrSettingsPage() {
  const auth = await requireHr("settings");
  if ("error" in auth) return null;

  const settings = await loadHrSettings(auth.supabase);
  const [departments, grades, leaveTypes, allowances, deductions] = await Promise.all([
    auth.supabase.from("hr_departments").select("id, name, sort_order, active").order("sort_order").order("name"),
    auth.supabase.from("hr_job_grades").select("id, name, level_no, sort_order, active").order("sort_order").order("name"),
    auth.supabase
      .from("hr_leave_types")
      .select("id, name, days_per_year, paid, sort_order, active")
      .order("sort_order")
      .order("name"),
    auth.supabase
      .from("hr_allowance_types")
      .select("id, name, default_amount, sort_order, active")
      .order("sort_order")
      .order("name"),
    auth.supabase
      .from("hr_deduction_types")
      .select("id, name, default_amount, sort_order, active")
      .order("sort_order")
      .order("name"),
  ]);

  const hint = schemaHint(departments.error?.message);
  const depts = departments.data || [];
  const gradeRows = grades.data || [];
  const leaveRows = leaveTypes.data || [];
  const allowanceRows = allowances.data || [];
  const deductionRows = deductions.data || [];

  return (
    <div className="app-page ofc-page hr-page hr-settings-page">
      <PageHeader
        kicker="Setup"
        icon="fa-gear"
        title="Settings"
        description="Prefixes, departments, grades, leave types, and pay components."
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

      <div className="hr-settings-shell">
        <div className="hr-settings-stack">
          <section className="hr-settings-card is-mint">
            <header className="hr-settings-card-head">
              <div>
                <h2>Document numbers</h2>
                <p>Currency and next sequences for employees, payroll, and openings</p>
              </div>
              <div className="hr-settings-pills" aria-label="Next document numbers">
                <span>
                  {settings.employee_prefix}-{String(settings.employee_next).padStart(4, "0")}
                </span>
                <span>
                  {settings.payroll_prefix}-{String(settings.payroll_next).padStart(4, "0")}
                </span>
                <span>
                  {settings.opening_prefix}-{String(settings.opening_next).padStart(4, "0")}
                </span>
              </div>
            </header>

            <ActionForm action={saveHrSettings} className="hr-form hr-settings-form">
              <div className="hr-settings-grid is-tight">
                <label>
                  Currency
                  <input name="currency_label" defaultValue={settings.currency_label} required maxLength={8} />
                </label>
                <label>
                  Employee prefix
                  <input name="employee_prefix" defaultValue={settings.employee_prefix} required maxLength={12} />
                </label>
              </div>

              <details className="hr-settings-fold">
                <summary>
                  <span>Advanced sequences</span>
                  <small>Next numbers · openings</small>
                </summary>
                <div className="hr-settings-grid is-3 is-tight">
                  <label>
                    Employee next
                    <input name="employee_next" type="number" min="1" defaultValue={settings.employee_next} />
                  </label>
                  <label>
                    Payroll prefix
                    <input name="payroll_prefix" defaultValue={settings.payroll_prefix} required maxLength={12} />
                  </label>
                  <label>
                    Payroll next
                    <input name="payroll_next" type="number" min="1" defaultValue={settings.payroll_next} />
                  </label>
                  <label>
                    Opening prefix
                    <input name="opening_prefix" defaultValue={settings.opening_prefix} required maxLength={12} />
                  </label>
                  <label>
                    Opening next
                    <input name="opening_next" type="number" min="1" defaultValue={settings.opening_next} />
                  </label>
                </div>
              </details>

              <div className="hr-settings-actions">
                <button className="hr-btn is-gold is-compact" type="submit">
                  Save defaults
                </button>
              </div>
            </ActionForm>
          </section>

          <section className="hr-settings-card is-sky">
            <header className="hr-settings-card-head">
              <div>
                <h2>Departments</h2>
                <p>
                  {depts.filter((row) => row.active).length} active
                  {depts.some((row) => !row.active) ? ` · ${depts.filter((row) => !row.active).length} inactive` : ""}
                </p>
              </div>
            </header>

            <ActionForm action={saveDepartment} className="hr-form hr-settings-add is-tight">
              <div className="hr-settings-add-grid">
                <input name="name" required placeholder="Add department…" autoComplete="off" aria-label="New department" />
                <input name="sort_order" type="number" defaultValue={(depts.length + 1) * 10} aria-label="Sort order" />
                <input type="hidden" name="active" value="1" />
                <button className="hr-btn is-soft is-compact" type="submit">
                  Add
                </button>
              </div>
            </ActionForm>

            {!depts.length ? (
              <p className="hr-settings-empty">No departments yet. Add Academics, Finance, Operations…</p>
            ) : (
              <ul className="hr-settings-list">
                {depts.map((row) => (
                  <li key={row.id}>
                    <details className={`hr-settings-item${row.active ? "" : " is-inactive"}`}>
                      <summary>
                        <span className="hr-settings-item-title">
                          <strong>{row.name}</strong>
                          <em>
                            Sort {row.sort_order}
                            {!row.active ? " · inactive" : ""}
                          </em>
                        </span>
                        <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                      </summary>
                      <ActionForm action={saveDepartment} className="hr-form hr-settings-item-form">
                        <input type="hidden" name="id" value={row.id} />
                        <label>
                          Name
                          <input name="name" required defaultValue={row.name} />
                        </label>
                        <label>
                          Sort
                          <input name="sort_order" type="number" defaultValue={row.sort_order} />
                        </label>
                        <label>
                          Active
                          <select name="active" defaultValue={row.active ? "1" : "0"}>
                            <option value="1">Yes</option>
                            <option value="0">No</option>
                          </select>
                        </label>
                        <button className="hr-btn is-soft is-compact" type="submit">
                          Save
                        </button>
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hr-settings-card is-sand">
            <header className="hr-settings-card-head">
              <div>
                <h2>Job grades</h2>
                <p>
                  {gradeRows.filter((row) => row.active).length} active
                  {gradeRows.some((row) => !row.active) ? ` · ${gradeRows.filter((row) => !row.active).length} inactive` : ""}
                </p>
              </div>
            </header>

            <ActionForm action={saveGrade} className="hr-form hr-settings-add is-tight">
              <div className="hr-settings-add-grid is-wide">
                <input name="name" required placeholder="Add grade…" autoComplete="off" aria-label="New grade" />
                <input name="level_no" type="number" min="1" defaultValue={gradeRows.length + 1} aria-label="Level" />
                <input name="sort_order" type="number" defaultValue={(gradeRows.length + 1) * 10} aria-label="Sort order" />
                <input type="hidden" name="active" value="1" />
                <button className="hr-btn is-soft is-compact" type="submit">
                  Add
                </button>
              </div>
            </ActionForm>

            {!gradeRows.length ? (
              <p className="hr-settings-empty">No grades yet. Add Grade 1, Grade 2…</p>
            ) : (
              <ul className="hr-settings-list">
                {gradeRows.map((row) => (
                  <li key={row.id}>
                    <details className={`hr-settings-item${row.active ? "" : " is-inactive"}`}>
                      <summary>
                        <span className="hr-settings-item-title">
                          <strong>{row.name}</strong>
                          <em>
                            Level {row.level_no} · sort {row.sort_order}
                            {!row.active ? " · inactive" : ""}
                          </em>
                        </span>
                        <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                      </summary>
                      <ActionForm action={saveGrade} className="hr-form hr-settings-item-form">
                        <input type="hidden" name="id" value={row.id} />
                        <label>
                          Name
                          <input name="name" required defaultValue={row.name} />
                        </label>
                        <label>
                          Level
                          <input name="level_no" type="number" min="1" defaultValue={row.level_no} />
                        </label>
                        <label>
                          Active
                          <select name="active" defaultValue={row.active ? "1" : "0"}>
                            <option value="1">Yes</option>
                            <option value="0">No</option>
                          </select>
                        </label>
                        <button className="hr-btn is-soft is-compact" type="submit">
                          Save
                        </button>
                        <input type="hidden" name="sort_order" value={row.sort_order} />
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="hr-settings-stack">
          <section className="hr-settings-card is-sand">
            <header className="hr-settings-card-head">
              <div>
                <h2>Leave types</h2>
                <p>
                  {leaveRows.filter((row) => row.active).length} active
                  {leaveRows.some((row) => !row.active) ? ` · ${leaveRows.filter((row) => !row.active).length} inactive` : ""}
                </p>
              </div>
            </header>

            <ActionForm action={saveLeaveType} className="hr-form hr-settings-add is-tight">
              <div className="hr-settings-add-grid is-wide">
                <input name="name" required placeholder="Add leave type…" autoComplete="off" aria-label="New leave type" />
                <input name="days_per_year" type="number" min="0" step="0.5" defaultValue="0" aria-label="Days per year" />
                <input name="sort_order" type="number" defaultValue={(leaveRows.length + 1) * 10} aria-label="Sort order" />
                <input type="hidden" name="paid" value="1" />
                <input type="hidden" name="active" value="1" />
                <button className="hr-btn is-soft is-compact" type="submit">
                  Add
                </button>
              </div>
            </ActionForm>

            {!leaveRows.length ? (
              <p className="hr-settings-empty">No leave types yet. Add Annual, Sick, Unpaid…</p>
            ) : (
              <ul className="hr-settings-list">
                {leaveRows.map((row) => (
                  <li key={row.id}>
                    <details className={`hr-settings-item${row.active ? "" : " is-inactive"}`}>
                      <summary>
                        <span className="hr-settings-item-title">
                          <strong>{row.name}</strong>
                          <em>
                            {row.days_per_year}d / year · {row.paid ? "paid" : "unpaid"}
                            {!row.active ? " · inactive" : ""}
                          </em>
                        </span>
                        <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                      </summary>
                      <ActionForm action={saveLeaveType} className="hr-form hr-settings-item-form is-leave">
                        <input type="hidden" name="id" value={row.id} />
                        <label>
                          Name
                          <input name="name" required defaultValue={row.name} />
                        </label>
                        <label>
                          Days
                          <input name="days_per_year" type="number" min="0" step="0.5" defaultValue={row.days_per_year} />
                        </label>
                        <label>
                          Paid
                          <select name="paid" defaultValue={row.paid ? "1" : "0"}>
                            <option value="1">Yes</option>
                            <option value="0">No</option>
                          </select>
                        </label>
                        <label>
                          Active
                          <select name="active" defaultValue={row.active ? "1" : "0"}>
                            <option value="1">Yes</option>
                            <option value="0">No</option>
                          </select>
                        </label>
                        <button className="hr-btn is-soft is-compact" type="submit">
                          Save
                        </button>
                        <input type="hidden" name="sort_order" value={row.sort_order} />
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hr-settings-card is-mint">
            <header className="hr-settings-card-head">
              <div>
                <h2>Allowances</h2>
                <p>Default earning lines on new payroll runs</p>
              </div>
            </header>

            <ActionForm action={saveAllowanceType} className="hr-form hr-settings-add is-tight">
              <div className="hr-settings-add-grid">
                <input name="name" required placeholder="Add allowance…" autoComplete="off" aria-label="New allowance" />
                <input name="default_amount" type="number" min="0" step="1" defaultValue="0" aria-label="Default amount" />
                <input type="hidden" name="sort_order" value={(allowanceRows.length + 1) * 10} />
                <input type="hidden" name="active" value="1" />
                <button className="hr-btn is-soft is-compact" type="submit">
                  Add
                </button>
              </div>
            </ActionForm>

            {!allowanceRows.length ? (
              <p className="hr-settings-empty">No allowances yet. Add Transport, Housing…</p>
            ) : (
              <ul className="hr-settings-list">
                {allowanceRows.map((row) => (
                  <li key={row.id}>
                    <details className={`hr-settings-item${row.active ? "" : " is-inactive"}`}>
                      <summary>
                        <span className="hr-settings-item-title">
                          <strong>{row.name}</strong>
                          <em>
                            Default {row.default_amount}
                            {!row.active ? " · inactive" : ""}
                          </em>
                        </span>
                        <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                      </summary>
                      <ActionForm action={saveAllowanceType} className="hr-form hr-settings-item-form is-pay">
                        <input type="hidden" name="id" value={row.id} />
                        <label>
                          Name
                          <input name="name" required defaultValue={row.name} />
                        </label>
                        <label>
                          Amount
                          <input name="default_amount" type="number" min="0" step="1" defaultValue={row.default_amount} />
                        </label>
                        <label>
                          Active
                          <select name="active" defaultValue={row.active ? "1" : "0"}>
                            <option value="1">Yes</option>
                            <option value="0">No</option>
                          </select>
                        </label>
                        <button className="hr-btn is-soft is-compact" type="submit">
                          Save
                        </button>
                        <input type="hidden" name="sort_order" value={row.sort_order} />
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hr-settings-card is-rose">
            <header className="hr-settings-card-head">
              <div>
                <h2>Deductions</h2>
                <p>Default deduction lines on new payroll runs</p>
              </div>
            </header>

            <ActionForm action={saveDeductionType} className="hr-form hr-settings-add is-tight">
              <div className="hr-settings-add-grid">
                <input name="name" required placeholder="Add deduction…" autoComplete="off" aria-label="New deduction" />
                <input name="default_amount" type="number" min="0" step="1" defaultValue="0" aria-label="Default amount" />
                <input type="hidden" name="sort_order" value={(deductionRows.length + 1) * 10} />
                <input type="hidden" name="active" value="1" />
                <button className="hr-btn is-soft is-compact" type="submit">
                  Add
                </button>
              </div>
            </ActionForm>

            {!deductionRows.length ? (
              <p className="hr-settings-empty">No deductions yet. Add PAYE, NSSF…</p>
            ) : (
              <ul className="hr-settings-list">
                {deductionRows.map((row) => (
                  <li key={row.id}>
                    <details className={`hr-settings-item${row.active ? "" : " is-inactive"}`}>
                      <summary>
                        <span className="hr-settings-item-title">
                          <strong>{row.name}</strong>
                          <em>
                            Default {row.default_amount}
                            {!row.active ? " · inactive" : ""}
                          </em>
                        </span>
                        <i className="fa-solid fa-chevron-down" aria-hidden="true" />
                      </summary>
                      <ActionForm action={saveDeductionType} className="hr-form hr-settings-item-form is-pay">
                        <input type="hidden" name="id" value={row.id} />
                        <label>
                          Name
                          <input name="name" required defaultValue={row.name} />
                        </label>
                        <label>
                          Amount
                          <input name="default_amount" type="number" min="0" step="1" defaultValue={row.default_amount} />
                        </label>
                        <label>
                          Active
                          <select name="active" defaultValue={row.active ? "1" : "0"}>
                            <option value="1">Yes</option>
                            <option value="0">No</option>
                          </select>
                        </label>
                        <button className="hr-btn is-soft is-compact" type="submit">
                          Save
                        </button>
                        <input type="hidden" name="sort_order" value={row.sort_order} />
                      </ActionForm>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
