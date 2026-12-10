import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import { saveCourse, saveEnrollment } from "@/app/hr/(desk)/actions";
import { aiDraftCourseDescription, aiDraftEnrollmentNote } from "@/app/hr/(desk)/ai-actions";
import { ENROLLMENT_STATUS_LABELS, formatDay, schemaHint } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Training" };

export default async function HrTrainingPage() {
  const auth = await requireHr("training");
  if ("error" in auth) return null;

  const [coursesPack, enrollmentsPack, employeesPack] = await Promise.all([
    auth.supabase
      .from("hr_courses")
      .select("id, title, provider, hours, description, active")
      .order("title"),
    auth.supabase
      .from("hr_enrollments")
      .select("id, status, started_on, completed_on, hr_courses(title), hr_employees(full_name)")
      .order("created_at", { ascending: false })
      .limit(80),
    auth.supabase.from("hr_employees").select("id, full_name").neq("status", "terminated").order("full_name"),
  ]);

  const hint = schemaHint(coursesPack.error?.message);
  const activeCourses = (coursesPack.data || []).filter((row) => row.active);

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="Talent"
        icon="fa-chalkboard"
        title="Training"
        description="Course catalogue and staff enrollments."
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
          <span>Courses</span>
          <strong>{coursesPack.data?.length ?? 0}</strong>
          <em>{activeCourses.length} active</em>
        </div>
        <div className="hr-kpi">
          <span>Enrollments</span>
          <strong>{enrollmentsPack.data?.length ?? 0}</strong>
          <em>{(enrollmentsPack.data || []).filter((row) => row.status === "completed").length} completed</em>
        </div>
        <div className="hr-kpi">
          <span>In progress</span>
          <strong>{(enrollmentsPack.data || []).filter((row) => row.status === "in_progress").length}</strong>
          <em>Currently learning</em>
        </div>
        <div className="hr-kpi">
          <span>Hours listed</span>
          <strong>{(coursesPack.data || []).reduce((sum, row) => sum + Number(row.hours || 0), 0)}</strong>
          <em>Across catalogue</em>
        </div>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Catalogue</h2>
              <p>Available programmes</p>
            </div>
          </header>
          <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Course</th>
                  <th>Provider</th>
                  <th>Hours</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(coursesPack.data || []).length ? (
                  (coursesPack.data || []).map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.title}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {row.description || "No description"}
                        </div>
                      </td>
                      <td>{row.provider || "—"}</td>
                      <td>{row.hours}</td>
                      <td>
                        <span className={`hr-chip is-${row.active ? "ok" : "danger"}`}>{row.active ? "Active" : "Inactive"}</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4}>
                      <div className="hr-empty">No courses yet.</div>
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
                <h2>Add course</h2>
                <p>Grow the learning catalogue</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveCourse}>
                <label>
                  Title
                  <input name="title" required />
                </label>
                <div className="hr-form-grid">
                  <label>
                    Provider
                    <input name="provider" />
                  </label>
                  <label>
                    Hours
                    <input name="hours" type="number" min="0" step="0.5" defaultValue="0" />
                  </label>
                </div>
                <AiTextField
                  name="description"
                  label="Description"
                  rows={4}
                  action={aiDraftCourseDescription}
                  contextNames={["title", "provider", "hours"]}
                />
                <label>
                  <span style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                    <input type="checkbox" name="active" value="1" defaultChecked />
                    Active
                  </span>
                </label>
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Save course
                  </button>
                </div>
              </ActionForm>
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Enroll staff</h2>
                <p>Assign a course to an employee</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveEnrollment}>
                <label>
                  Course
                  <select name="course_id" required defaultValue="">
                    <option value="" disabled>
                      Choose…
                    </option>
                    {activeCourses.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title}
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
                  Status
                  <select name="status" defaultValue="enrolled">
                    {Object.entries(ENROLLMENT_STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="hr-form-grid">
                  <label>
                    Started
                    <input type="date" name="started_on" />
                  </label>
                  <label>
                    Completed
                    <input type="date" name="completed_on" />
                  </label>
                </div>
                <AiTextField
                  name="notes"
                  label="Notes"
                  rows={2}
                  action={aiDraftEnrollmentNote}
                  contextNames={["course_id", "employee_id", "status"]}
                  contextMap={{
                    course_id: "course_title",
                    employee_id: "employee_name",
                  }}
                  resolveSelectLabels={["course_id", "employee_id"]}
                />
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Enroll
                  </button>
                </div>
              </ActionForm>
            </div>
          </section>
        </div>
      </div>

      <section className="hr-panel">
        <header className="hr-panel-head">
          <div>
            <h2>Enrollments</h2>
            <p>Recent training assignments</p>
          </div>
        </header>
        <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Course</th>
                <th>Started</th>
                <th>Completed</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(enrollmentsPack.data || []).length ? (
                (enrollmentsPack.data || []).map((row) => {
                  const emp = Array.isArray(row.hr_employees) ? row.hr_employees[0] : row.hr_employees;
                  const course = Array.isArray(row.hr_courses) ? row.hr_courses[0] : row.hr_courses;
                  return (
                    <tr key={row.id}>
                      <td>{(emp as { full_name?: string } | null)?.full_name || "—"}</td>
                      <td>{(course as { title?: string } | null)?.title || "—"}</td>
                      <td>{formatDay(row.started_on)}</td>
                      <td>{formatDay(row.completed_on)}</td>
                      <td>
                        <span className={`hr-chip is-${row.status === "completed" ? "ok" : row.status === "cancelled" ? "danger" : "info"}`}>
                          {ENROLLMENT_STATUS_LABELS[row.status as keyof typeof ENROLLMENT_STATUS_LABELS] || row.status}
                        </span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5}>
                    <div className="hr-empty">No enrollments yet.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
