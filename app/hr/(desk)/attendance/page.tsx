import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { markAllPresent, saveAttendance } from "@/app/hr/(desk)/actions";
import { ATTENDANCE_LABELS, formatDay, schemaHint, todayKampala } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Attendance" };

export default async function HrAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const auth = await requireHr("attendance");
  if ("error" in auth) return null;
  const sp = await searchParams;
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(sp.date || "") ? String(sp.date) : todayKampala();

  const [employeesPack, attendancePack] = await Promise.all([
    auth.supabase
      .from("hr_employees")
      .select("id, full_name, staff_no, job_title, status")
      .neq("status", "terminated")
      .order("full_name"),
    auth.supabase
      .from("hr_attendance")
      .select("id, employee_id, status, notes, work_date")
      .eq("work_date", workDate),
  ]);

  const hint = schemaHint(employeesPack.error?.message || attendancePack.error?.message);
  const byEmployee = new Map((attendancePack.data || []).map((row) => [row.employee_id, row]));
  const employees = employeesPack.data || [];
  const present = [...byEmployee.values()].filter((row) => row.status === "present" || row.status === "late" || row.status === "half_day").length;

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker="People"
        icon="fa-user-check"
        title="Attendance"
        description={`Staff register for ${formatDay(workDate)}.`}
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
          <span>Roster</span>
          <strong>{employees.length}</strong>
          <em>Active / on leave</em>
        </div>
        <div className="hr-kpi">
          <span>Marked present</span>
          <strong>{present}</strong>
          <em>Including late & half day</em>
        </div>
        <div className="hr-kpi">
          <span>Absent</span>
          <strong>{[...byEmployee.values()].filter((row) => row.status === "absent").length}</strong>
          <em>For {formatDay(workDate)}</em>
        </div>
        <div className="hr-kpi">
          <span>Unmarked</span>
          <strong>{Math.max(0, employees.length - byEmployee.size)}</strong>
          <em>Still open</em>
        </div>
      </div>

      <div className="hr-toolbar">
        <form method="get" style={{ display: "contents" }}>
          <label>
            Date
            <input type="date" name="date" defaultValue={workDate} />
          </label>
          <button type="submit" className="hr-btn">
            Load day
          </button>
        </form>
        <ActionForm action={markAllPresent} className="hr-form" >
          <input type="hidden" name="work_date" value={workDate} />
          <button type="submit" className="hr-btn is-primary">
            Mark all present
          </button>
        </ActionForm>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Day register</h2>
              <p>Click save on each row after changing status</p>
            </div>
          </header>
          <div className="hr-table-wrap" style={{ border: "none", boxShadow: "none" }}>
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Status</th>
                  <th>Notes</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {employees.map((emp) => {
                  const row = byEmployee.get(emp.id);
                  return (
                    <tr key={emp.id}>
                      <td>
                        <strong>{emp.full_name}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {emp.staff_no}
                          {emp.job_title ? ` · ${emp.job_title}` : ""}
                        </div>
                      </td>
                      <td colSpan={3}>
                        <ActionForm action={saveAttendance}>
                          <input type="hidden" name="employee_id" value={emp.id} />
                          <input type="hidden" name="work_date" value={workDate} />
                          <div className="hr-inline-actions" style={{ alignItems: "center" }}>
                            <select name="status" defaultValue={row?.status || "present"}>
                              {Object.entries(ATTENDANCE_LABELS).map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <input name="notes" defaultValue={row?.notes || ""} placeholder="Note" style={{ minWidth: "8rem", flex: 1 }} />
                            <button type="submit" className="hr-btn">
                              Save
                            </button>
                          </div>
                        </ActionForm>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Single entry</h2>
              <p>Quick mark for one person</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ActionForm action={saveAttendance}>
              <label>
                Employee
                <select name="employee_id" required defaultValue="">
                  <option value="" disabled>
                    Choose…
                  </option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Date
                <input type="date" name="work_date" defaultValue={workDate} required />
              </label>
              <label>
                Status
                <select name="status" defaultValue="present">
                  {Object.entries(ATTENDANCE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Notes
                <textarea name="notes" />
              </label>
              <div className="hr-form-actions">
                <button type="submit" className="hr-btn is-primary">
                  Save attendance
                </button>
              </div>
            </ActionForm>
          </div>
        </section>
      </div>
    </div>
  );
}
