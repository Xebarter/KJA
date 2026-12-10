import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { AiTextField } from "@/components/hr/AiTextField";
import {
  deleteEmployeeBeneficiary,
  deleteEmployeeNextOfKin,
  deleteEmployeeReferee,
  saveEmployee,
  saveEmployeeBeneficiary,
  saveEmployeeDocument,
  saveEmployeeNextOfKin,
  saveEmployeeReferee,
} from "@/app/hr/(desk)/actions";
import { aiDraftDocumentNote, aiDraftEmployeeNotes } from "@/app/hr/(desk)/ai-actions";
import {
  EMPLOYEE_STATUS_LABELS,
  EMPLOYMENT_LABELS,
  HR_CAMPUSES,
  formatDay,
  loadHrSettings,
  money,
  schemaHint,
} from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";

export const metadata = { title: "Employee" };

export default async function HrEmployeeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auth = await requireHr("employees");
  if ("error" in auth) return null;

  const [
    { data: employee, error },
    departmentsPack,
    gradesPack,
    docsPack,
    leavePack,
    supervisorsPack,
    refereesPack,
    nextOfKinPack,
    beneficiariesPack,
    settings,
  ] = await Promise.all([
    auth.supabase.from("hr_employees").select("*").eq("id", id).maybeSingle(),
    auth.supabase.from("hr_departments").select("id, name").eq("active", true).order("sort_order"),
    auth.supabase.from("hr_job_grades").select("id, name").eq("active", true).order("sort_order"),
    auth.supabase
      .from("hr_employee_documents")
      .select("id, title, doc_kind, storage_path, notes, created_at")
      .eq("employee_id", id)
      .order("created_at", { ascending: false }),
    auth.supabase
      .from("hr_leave_requests")
      .select("id, start_date, end_date, days, status, hr_leave_types(name)")
      .eq("employee_id", id)
      .order("start_date", { ascending: false })
      .limit(8),
    auth.supabase
      .from("hr_employees")
      .select("id, full_name, staff_no, job_title")
      .neq("id", id)
      .eq("status", "active")
      .order("full_name"),
    auth.supabase
      .from("hr_employee_referees")
      .select("id, full_name, position, phone, email")
      .eq("employee_id", id)
      .order("sort_order")
      .order("created_at"),
    auth.supabase
      .from("hr_employee_next_of_kin")
      .select("id, full_name, phone, email, residence, occupation")
      .eq("employee_id", id)
      .order("sort_order")
      .order("created_at"),
    auth.supabase
      .from("hr_employee_beneficiaries")
      .select("id, full_name, phone, email")
      .eq("employee_id", id)
      .order("sort_order")
      .order("created_at"),
    loadHrSettings(auth.supabase),
  ]);

  if (!employee) {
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

  const onProbation = Boolean(employee.on_probation);
  const supervisorOptions = [...(supervisorsPack.data || [])];
  if (
    employee.supervisor_id &&
    !supervisorOptions.some((row) => row.id === employee.supervisor_id)
  ) {
    const { data: currentSupervisor } = await auth.supabase
      .from("hr_employees")
      .select("id, full_name, staff_no, job_title")
      .eq("id", employee.supervisor_id)
      .maybeSingle();
    if (currentSupervisor) supervisorOptions.unshift(currentSupervisor);
  }
  const referees = refereesPack.data || [];
  const nextOfKin = nextOfKinPack.data || [];
  const beneficiaries = beneficiariesPack.data || [];
  const supervisor = supervisorOptions.find((row) => row.id === employee.supervisor_id);

  return (
    <div className="app-page ofc-page hr-page">
      <PageHeader
        kicker={employee.staff_no}
        icon="fa-id-badge"
        title={employee.full_name}
        description={`${employee.job_title || "Staff"} · ${employee.campus}`}
        actions={
          <Link className="admin-hero-btn" href={`${HR_BASE}/employees`}>
            Back to directory
          </Link>
        }
      />

      <div className="hr-kpis">
        <div className="hr-kpi">
          <span>Status</span>
          <strong style={{ fontSize: "1.2rem" }}>{EMPLOYEE_STATUS_LABELS[employee.status as keyof typeof EMPLOYEE_STATUS_LABELS]}</strong>
          <em>{EMPLOYMENT_LABELS[employee.employment_type as keyof typeof EMPLOYMENT_LABELS]}</em>
        </div>
        <div className="hr-kpi">
          <span>Base salary</span>
          <strong className="hr-money">{money(Number(employee.base_salary || 0), settings.currency_label)}</strong>
          <em>Hired {formatDay(employee.hire_date)}</em>
        </div>
        <div className="hr-kpi">
          <span>Contact</span>
          <strong style={{ fontSize: "1rem" }}>{employee.email || employee.phone || "—"}</strong>
          <em>{employee.phone && employee.email ? employee.phone : "Primary contact"}</em>
        </div>
        <div className="hr-kpi">
          <span>{onProbation ? "Probation" : "Documents"}</span>
          <strong>
            {onProbation
              ? employee.probation_end_date
                ? formatDay(employee.probation_end_date)
                : `${Number(employee.probation_months || 0)} mo`
              : docsPack.data?.length ?? 0}
          </strong>
          <em>
            {onProbation
              ? Number(employee.probation_months || 0) > 0
                ? `${Number(employee.probation_months)} month${Number(employee.probation_months) === 1 ? "" : "s"}`
                : "On probation"
              : "On file"}
          </em>
        </div>
      </div>

      <div className="hr-split">
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Profile</h2>
              <p>Update contract and personal details</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ActionForm action={saveEmployee}>
              <input type="hidden" name="id" value={employee.id} />
              <div className="hr-form-grid">
                <label>
                  Full name
                  <input name="full_name" defaultValue={employee.full_name} required />
                </label>
                <label>
                  Preferred name
                  <input name="preferred_name" defaultValue={employee.preferred_name || ""} />
                </label>
                <label>
                  Staff number
                  <input name="staff_no" defaultValue={employee.staff_no} required />
                </label>
                <label>
                  Job title
                  <input name="job_title" defaultValue={employee.job_title || ""} />
                </label>
                <label>
                  Email
                  <input name="email" type="email" defaultValue={employee.email || ""} />
                </label>
                <label>
                  Phone
                  <input name="phone" defaultValue={employee.phone || ""} />
                </label>
                <label>
                  Department
                  <select name="department_id" defaultValue={employee.department_id || ""}>
                    <option value="">—</option>
                    {(departmentsPack.data || []).map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Grade
                  <select name="grade_id" defaultValue={employee.grade_id || ""}>
                    <option value="">—</option>
                    {(gradesPack.data || []).map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Employment
                  <select name="employment_type" defaultValue={employee.employment_type || "full_time"}>
                    {Object.entries(EMPLOYMENT_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Status
                  <select name="status" defaultValue={employee.status || "active"}>
                    {Object.entries(EMPLOYEE_STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Campus
                  <select name="campus" defaultValue={employee.campus || "Kitante"}>
                    {HR_CAMPUSES.map((campus) => (
                      <option key={campus} value={campus}>
                        {campus}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Immediate supervisor
                  <select name="supervisor_id" defaultValue={employee.supervisor_id || ""}>
                    <option value="">—</option>
                    {supervisorOptions.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.full_name}
                        {row.job_title ? ` · ${row.job_title}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Base salary
                  <input name="base_salary" type="number" min="0" step="1" defaultValue={Number(employee.base_salary || 0)} />
                </label>
                <label>
                  Hire date
                  <input name="hire_date" type="date" defaultValue={employee.hire_date || ""} />
                </label>
                <label>
                  End date
                  <input name="end_date" type="date" defaultValue={employee.end_date || ""} />
                </label>
                <label>
                  <span style={{ display: "flex", gap: "0.45rem", alignItems: "center" }}>
                    <input type="checkbox" name="on_probation" value="1" defaultChecked={onProbation} />
                    On probation
                  </span>
                </label>
                <label>
                  Probation length (months)
                  <input
                    name="probation_months"
                    type="number"
                    min="0"
                    step="1"
                    defaultValue={Number(employee.probation_months || 0)}
                  />
                </label>
                <label>
                  Probation end date
                  <input name="probation_end_date" type="date" defaultValue={employee.probation_end_date || ""} />
                </label>
                <label>
                  Date of birth
                  <input name="date_of_birth" type="date" defaultValue={employee.date_of_birth || ""} />
                </label>
                <label>
                  Gender
                  <input name="gender" defaultValue={employee.gender || ""} />
                </label>
                <label>
                  National ID
                  <input name="national_id" defaultValue={employee.national_id || ""} />
                </label>
                <label>
                  Bank name
                  <input name="bank_name" defaultValue={employee.bank_name || ""} />
                </label>
                <label>
                  Bank account
                  <input name="bank_account" defaultValue={employee.bank_account || ""} />
                </label>
                <label>
                  Emergency contact
                  <input name="emergency_contact" defaultValue={employee.emergency_contact || ""} />
                </label>
                <label>
                  Emergency phone
                  <input name="emergency_phone" defaultValue={employee.emergency_phone || ""} />
                </label>
              </div>
              <label>
                Address
                <textarea name="address" defaultValue={employee.address || ""} />
              </label>
              <AiTextField
                name="notes"
                label="Notes"
                rows={3}
                defaultValue={employee.notes || ""}
                action={aiDraftEmployeeNotes}
                fields={{
                  employee_name: employee.full_name,
                  job_title: employee.job_title || "",
                  campus: employee.campus || "",
                  status: employee.status || "",
                  on_probation: Boolean(employee.on_probation),
                }}
                contextNames={["job_title", "campus", "status", "on_probation"]}
              />
              {supervisor ? (
                <p className="hr-muted" style={{ fontSize: "0.85rem", marginTop: "0.35rem" }}>
                  Reports to {supervisor.full_name}
                  {supervisor.staff_no ? ` (${supervisor.staff_no})` : ""}
                </p>
              ) : null}
              <div className="hr-form-actions">
                <button type="submit" className="hr-btn is-primary">
                  Save changes
                </button>
              </div>
            </ActionForm>
          </div>
        </section>

        <div style={{ display: "grid", gap: "0.85rem" }}>
          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Referees</h2>
                <p>Professional references on file</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveEmployeeReferee}>
                <input type="hidden" name="employee_id" value={employee.id} />
                <div className="hr-form-grid">
                  <label>
                    Name
                    <input name="full_name" required />
                  </label>
                  <label>
                    Position
                    <input name="position" />
                  </label>
                  <label>
                    Phone
                    <input name="phone" />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" />
                  </label>
                </div>
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Add referee
                  </button>
                </div>
              </ActionForm>
              {referees.length ? (
                <ul className="hr-list-compact" style={{ marginTop: "0.85rem" }}>
                  {referees.map((row) => (
                    <li key={row.id}>
                      <div>
                        <strong>{row.full_name}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {[row.position, row.phone, row.email].filter(Boolean).join(" · ") || "No contact details"}
                        </div>
                      </div>
                      <ActionForm action={deleteEmployeeReferee}>
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="employee_id" value={employee.id} />
                        <button type="submit" className="hr-btn is-ghost is-compact is-danger">
                          Remove
                        </button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="hr-empty" style={{ marginTop: "0.85rem" }}>
                  <p>No referees recorded.</p>
                </div>
              )}
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Next of kin</h2>
                <p>Family contacts for emergencies</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveEmployeeNextOfKin}>
                <input type="hidden" name="employee_id" value={employee.id} />
                <div className="hr-form-grid">
                  <label>
                    Name
                    <input name="full_name" required />
                  </label>
                  <label>
                    Phone
                    <input name="phone" />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" />
                  </label>
                  <label>
                    Residence
                    <input name="residence" />
                  </label>
                  <label>
                    Occupation
                    <input name="occupation" />
                  </label>
                </div>
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Add next of kin
                  </button>
                </div>
              </ActionForm>
              {nextOfKin.length ? (
                <ul className="hr-list-compact" style={{ marginTop: "0.85rem" }}>
                  {nextOfKin.map((row) => (
                    <li key={row.id}>
                      <div>
                        <strong>{row.full_name}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {[row.phone, row.email, row.residence, row.occupation].filter(Boolean).join(" · ") ||
                            "No contact details"}
                        </div>
                      </div>
                      <ActionForm action={deleteEmployeeNextOfKin}>
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="employee_id" value={employee.id} />
                        <button type="submit" className="hr-btn is-ghost is-compact is-danger">
                          Remove
                        </button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="hr-empty" style={{ marginTop: "0.85rem" }}>
                  <p>No next of kin recorded.</p>
                </div>
              )}
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Beneficiaries</h2>
                <p>In case of employee demise</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveEmployeeBeneficiary}>
                <input type="hidden" name="employee_id" value={employee.id} />
                <div className="hr-form-grid">
                  <label>
                    Name
                    <input name="full_name" required />
                  </label>
                  <label>
                    Phone
                    <input name="phone" />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" />
                  </label>
                </div>
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Add beneficiary
                  </button>
                </div>
              </ActionForm>
              {beneficiaries.length ? (
                <ul className="hr-list-compact" style={{ marginTop: "0.85rem" }}>
                  {beneficiaries.map((row) => (
                    <li key={row.id}>
                      <div>
                        <strong>{row.full_name}</strong>
                        <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                          {[row.phone, row.email].filter(Boolean).join(" · ") || "No contact details"}
                        </div>
                      </div>
                      <ActionForm action={deleteEmployeeBeneficiary}>
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="employee_id" value={employee.id} />
                        <button type="submit" className="hr-btn is-ghost is-compact is-danger">
                          Remove
                        </button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="hr-empty" style={{ marginTop: "0.85rem" }}>
                  <p>No beneficiaries recorded.</p>
                </div>
              )}
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Documents</h2>
                <p>Contracts, IDs, and certificates</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <ActionForm action={saveEmployeeDocument}>
                <input type="hidden" name="employee_id" value={employee.id} />
                <div className="hr-form-grid">
                  <label>
                    Title
                    <input name="title" required />
                  </label>
                  <label>
                    Kind
                    <input name="doc_kind" placeholder="contract, id, cert…" defaultValue="other" />
                  </label>
                </div>
                <label>
                  Path / reference
                  <input name="storage_path" placeholder="Optional file path or URL" />
                </label>
                <AiTextField
                  name="notes"
                  label="Notes"
                  rows={2}
                  action={aiDraftDocumentNote}
                  fields={{ employee_name: employee.full_name }}
                  contextNames={["title", "doc_kind"]}
                />
                <div className="hr-form-actions">
                  <button type="submit" className="hr-btn is-primary">
                    Add document
                  </button>
                </div>
              </ActionForm>
              <ul className="hr-list-compact" style={{ marginTop: "0.85rem" }}>
                {(docsPack.data || []).map((doc) => (
                  <li key={doc.id}>
                    <div>
                      <strong>{doc.title}</strong>
                      <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                        {doc.doc_kind} · {formatDay(doc.created_at)}
                      </div>
                    </div>
                    <span className="hr-chip">{doc.storage_path ? "Linked" : "Note"}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Leave history</h2>
                <p>Recent requests for this person</p>
              </div>
            </header>
            <div className="hr-panel-body">
              {(leavePack.data || []).length ? (
                <ul className="hr-list-compact">
                  {(leavePack.data || []).map((row) => {
                    const typ = Array.isArray(row.hr_leave_types) ? row.hr_leave_types[0] : row.hr_leave_types;
                    return (
                      <li key={row.id}>
                        <div>
                          <strong>{(typ as { name?: string } | null)?.name || "Leave"}</strong>
                          <div className="hr-muted" style={{ fontSize: "0.8rem" }}>
                            {formatDay(row.start_date)} – {formatDay(row.end_date)} · {row.days}d
                          </div>
                        </div>
                        <span className={`hr-chip is-${row.status === "approved" ? "ok" : row.status === "pending" ? "warn" : "danger"}`}>
                          {row.status}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="hr-empty">
                  <p>No leave recorded.</p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
