"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ActionForm } from "@/components/hr/ActionForm";
import { saveEmployee } from "@/app/hr/(desk)/actions";
import {
  EMPLOYEE_STATUS_LABELS,
  EMPLOYMENT_LABELS,
  HR_CAMPUSES,
  initialsName,
  money,
  type EmployeeStatus,
  type EmploymentType,
} from "@/lib/hr";
import { HR_BASE } from "@/lib/hr-nav";

export type EmployeeRow = {
  id: string;
  staff_no: string;
  full_name: string;
  email: string;
  phone: string;
  job_title: string;
  employment_type: EmploymentType;
  status: EmployeeStatus;
  campus: string;
  base_salary: number;
  department_id: string | null;
  grade_id: string | null;
  hr_departments?: { name: string } | { name: string }[] | null;
  hr_job_grades?: { name: string } | { name: string }[] | null;
};

export function EmployeesDesk({
  rows,
  departments,
  grades,
  currency,
}: {
  rows: EmployeeRow[];
  departments: { id: string; name: string }[];
  grades: { id: string; name: string }[];
  currency: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (!q) return true;
      const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0]?.name : row.hr_departments?.name;
      const hay = `${row.full_name} ${row.staff_no} ${row.job_title} ${row.email} ${dept || ""} ${row.campus}`.toLowerCase();
      return hay.includes(q);
    });
  }, [query, rows, status]);

  return (
    <>
      <div className="hr-toolbar">
        <label>
          Search
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, staff no, role…" />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All</option>
            {Object.entries(EMPLOYEE_STATUS_LABELS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="hr-btn is-primary" onClick={() => setOpen((v) => !v)}>
          {open ? "Close form" : "Add employee"}
        </button>
      </div>

      {open ? (
        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>New employee</h2>
              <p>Staff number is generated if left blank</p>
            </div>
          </header>
          <div className="hr-panel-body">
            <ActionForm action={saveEmployee}>
              <div className="hr-form-grid">
                <label>
                  Full name
                  <input name="full_name" required />
                </label>
                <label>
                  Staff number
                  <input name="staff_no" placeholder="Auto if blank" />
                </label>
                <label>
                  Job title
                  <input name="job_title" />
                </label>
                <label>
                  Email
                  <input name="email" type="email" />
                </label>
                <label>
                  Phone
                  <input name="phone" />
                </label>
                <label>
                  Campus
                  <select name="campus" defaultValue="Kitante">
                    {HR_CAMPUSES.map((campus) => (
                      <option key={campus} value={campus}>
                        {campus}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Department
                  <select name="department_id" defaultValue="">
                    <option value="">—</option>
                    {departments.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Grade
                  <select name="grade_id" defaultValue="">
                    <option value="">—</option>
                    {grades.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Employment
                  <select name="employment_type" defaultValue="full_time">
                    {Object.entries(EMPLOYMENT_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Status
                  <select name="status" defaultValue="active">
                    {Object.entries(EMPLOYEE_STATUS_LABELS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Hire date
                  <input name="hire_date" type="date" />
                </label>
                <label>
                  Base salary
                  <input name="base_salary" type="number" min="0" step="1" defaultValue="0" />
                </label>
              </div>
              <div className="hr-form-actions">
                <button type="submit" className="hr-btn is-primary">
                  Save employee
                </button>
              </div>
            </ActionForm>
          </div>
        </section>
      ) : null}

      <div className="hr-table-wrap">
        <table className="hr-table">
          <thead>
            <tr>
              <th>Employee</th>
              <th>Role</th>
              <th>Department</th>
              <th>Campus</th>
              <th>Pay</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length ? (
              filtered.map((row) => {
                const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0]?.name : row.hr_departments?.name;
                const href = `${HR_BASE}/employees/${row.id}`;
                return (
                  <tr
                    key={row.id}
                    className="hr-row-link"
                    tabIndex={0}
                    aria-label={`Open ${row.full_name}`}
                    onClick={() => router.push(href)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        router.push(href);
                      }
                    }}
                  >
                    <td>
                      <div className="hr-who">
                        <span className="hr-avatar">{initialsName(row.full_name)}</span>
                        <span>
                          <strong>{row.full_name}</strong>
                          <span>
                            {row.staff_no}
                            {row.email ? ` · ${row.email}` : ""}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td>{row.job_title || "—"}</td>
                    <td>{dept || "—"}</td>
                    <td>{row.campus || "—"}</td>
                    <td className="hr-money">{money(row.base_salary, currency)}</td>
                    <td>
                      <span className={`hr-chip is-${row.status === "active" ? "ok" : row.status === "on_leave" ? "warn" : "danger"}`}>
                        {EMPLOYEE_STATUS_LABELS[row.status]}
                      </span>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={6}>
                  <div className="hr-empty">No employees match this filter.</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
