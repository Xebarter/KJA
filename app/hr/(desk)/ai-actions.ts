"use server";

import {
  draftCourseDescription,
  draftDocumentNote,
  draftEmployeeNotes,
  draftEnrollmentNote,
  draftHrBriefing,
  draftJobAdvert,
  draftJobSummary,
  draftLeaveDecision,
  draftLeaveReason,
  draftPayrollRunNotes,
  draftReviewSummary,
  screenApplicant,
  suggestSmartGoals,
} from "@/lib/hr-ai";
import { requireHr } from "@/lib/hr-access";

function text(form: FormData, key: string, max = 500) {
  return String(form.get(key) || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function longText(form: FormData, key: string, max = 8000) {
  return String(form.get(key) || "").trim().slice(0, max);
}

function num(form: FormData, key: string) {
  const value = Number(String(form.get(key) || "").replace(/,/g, ""));
  return Number.isFinite(value) ? value : NaN;
}

function bool(form: FormData, key: string) {
  const value = String(form.get(key) || "");
  return value === "1" || value === "true" || value === "on";
}

export async function aiDraftJobAdvert(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const openings = num(formData, "openings");
  const result = await draftJobAdvert({
    title: text(formData, "title", 160),
    department: text(formData, "department", 80),
    campus: text(formData, "campus", 40),
    employment_type: text(formData, "employment_type", 40),
    salary: text(formData, "salary", 120),
    openings: Number.isFinite(openings) ? openings : undefined,
    closes_on: text(formData, "closes_on", 20),
    start_date: text(formData, "start_date", 20),
    hints: longText(formData, "hints", 800),
  });
  if ("error" in result) return result;
  return { ok: "Job advert drafted.", summary: result.summary, body: result.body };
}

export async function aiDraftJobSummary(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const result = await draftJobSummary({
    title: text(formData, "title", 160),
    bodyHtml: longText(formData, "body", 50_000),
  });
  if ("error" in result) return result;
  return { ok: "Summary drafted.", text: result.text, summary: result.text };
}

export async function aiScreenApplicant(formData: FormData) {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return { error: auth.error };
  const result = await screenApplicant({
    role_title: text(formData, "role_title", 160),
    role_summary: text(formData, "role_summary", 220),
    role_body_excerpt: longText(formData, "role_body_excerpt", 4000),
    applicant_name: text(formData, "applicant_name", 120),
    qualification: text(formData, "qualification", 120),
    experience: text(formData, "experience", 80),
    campus: text(formData, "campus", 40),
    cover_letter: longText(formData, "cover_letter", 2500),
    current_position: text(formData, "current_position", 120),
  });
  if ("error" in result) return result;
  return {
    ok: "Screening draft ready.",
    fit_summary: result.fit_summary,
    suggested_stage: result.suggested_stage,
    screening_note: result.screening_note,
    text: result.screening_note,
  };
}

export async function aiDraftReviewSummary(formData: FormData) {
  const auth = await requireHr("performance");
  if ("error" in auth) return { error: auth.error };
  const rating = num(formData, "rating");
  const goalsRaw = longText(formData, "goals", 2000);
  const result = await draftReviewSummary({
    employee_name: text(formData, "employee_name", 120),
    job_title: text(formData, "job_title", 120),
    cycle_name: text(formData, "cycle_name", 120),
    rating: Number.isFinite(rating) ? rating : null,
    goals: goalsRaw
      ? goalsRaw
          .split(/\n|·|\|/)
          .map((part) => part.trim())
          .filter(Boolean)
          .slice(0, 8)
      : [],
    reviewer_name: text(formData, "reviewer_name", 120),
    hints: longText(formData, "hints", 500),
  });
  if ("error" in result) return result;
  return { ok: "Review summary drafted.", text: result.text };
}

export async function aiSuggestGoals(formData: FormData) {
  const auth = await requireHr("performance");
  if ("error" in auth) return { error: auth.error };
  const result = await suggestSmartGoals({
    employee_name: text(formData, "employee_name", 120),
    job_title: text(formData, "job_title", 120),
    cycle_name: text(formData, "cycle_name", 120),
    department: text(formData, "department", 80),
    hints: longText(formData, "hints", 500),
  });
  if ("error" in result) return result;
  return {
    ok: "Goal ideas ready.",
    goals: result.goals,
    text: result.goals[0] || "",
  };
}

export async function aiDraftLeaveReason(formData: FormData) {
  const auth = await requireHr("leave");
  if ("error" in auth) return { error: auth.error };
  const days = num(formData, "days");
  const result = await draftLeaveReason({
    employee_name: text(formData, "employee_name", 120),
    leave_type: text(formData, "leave_type", 80),
    start_date: text(formData, "start_date", 20),
    end_date: text(formData, "end_date", 20),
    days: Number.isFinite(days) ? days : undefined,
    hints: longText(formData, "hints", 400),
  });
  if ("error" in result) return result;
  return { ok: "Leave reason drafted.", text: result.text };
}

export async function aiDraftLeaveDecision(formData: FormData) {
  const auth = await requireHr("leave");
  if ("error" in auth) return { error: auth.error };
  const decision = text(formData, "decision", 20);
  if (decision !== "approved" && decision !== "rejected") {
    return { error: "Choose approve or reject first." };
  }
  const days = num(formData, "days");
  const result = await draftLeaveDecision({
    decision,
    employee_name: text(formData, "employee_name", 120),
    leave_type: text(formData, "leave_type", 80),
    start_date: text(formData, "start_date", 20),
    end_date: text(formData, "end_date", 20),
    days: Number.isFinite(days) ? days : undefined,
    reason: longText(formData, "reason", 400),
    hints: longText(formData, "hints", 400),
  });
  if ("error" in result) return result;
  return { ok: "Decision note drafted.", text: result.text };
}

export async function aiDraftEmployeeNotes(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const result = await draftEmployeeNotes({
    employee_name: text(formData, "employee_name", 120),
    job_title: text(formData, "job_title", 120),
    department: text(formData, "department", 80),
    campus: text(formData, "campus", 40),
    status: text(formData, "status", 20),
    on_probation: bool(formData, "on_probation"),
    hints: longText(formData, "hints", 500),
  });
  if ("error" in result) return result;
  return { ok: "Profile notes drafted.", text: result.text };
}

export async function aiDraftDocumentNote(formData: FormData) {
  const auth = await requireHr("employees");
  if ("error" in auth) return { error: auth.error };
  const result = await draftDocumentNote({
    employee_name: text(formData, "employee_name", 120),
    title: text(formData, "title", 120),
    doc_kind: text(formData, "doc_kind", 40),
    hints: longText(formData, "hints", 300),
  });
  if ("error" in result) return result;
  return { ok: "Document note drafted.", text: result.text };
}

export async function aiDraftCourseDescription(formData: FormData) {
  const auth = await requireHr("training");
  if ("error" in auth) return { error: auth.error };
  const hours = num(formData, "hours");
  const result = await draftCourseDescription({
    title: text(formData, "title", 160),
    provider: text(formData, "provider", 120),
    hours: Number.isFinite(hours) ? hours : undefined,
    hints: longText(formData, "hints", 400),
  });
  if ("error" in result) return result;
  return { ok: "Course description drafted.", text: result.text };
}

export async function aiDraftEnrollmentNote(formData: FormData) {
  const auth = await requireHr("training");
  if ("error" in auth) return { error: auth.error };
  const result = await draftEnrollmentNote({
    employee_name: text(formData, "employee_name", 120),
    course_title: text(formData, "course_title", 160),
    status: text(formData, "status", 20),
    hints: longText(formData, "hints", 300),
  });
  if ("error" in result) return result;
  return { ok: "Enrollment note drafted.", text: result.text };
}

export async function aiDraftPayrollNotes(formData: FormData) {
  const auth = await requireHr("payroll");
  if ("error" in auth) return { error: auth.error };
  const employee_count = num(formData, "employee_count");
  const result = await draftPayrollRunNotes({
    period_label: text(formData, "period_label", 80),
    period_start: text(formData, "period_start", 20),
    period_end: text(formData, "period_end", 20),
    employee_count: Number.isFinite(employee_count) ? employee_count : undefined,
    hints: longText(formData, "hints", 400),
  });
  if ("error" in result) return result;
  return { ok: "Payroll notes drafted.", text: result.text };
}

export async function aiDraftHrBriefing(formData: FormData) {
  const auth = await requireHr();
  if ("error" in auth) return { error: auth.error };
  let departments: Array<{ name: string; count: number }> = [];
  let campuses: Array<{ name: string; count: number }> = [];
  try {
    departments = JSON.parse(longText(formData, "departments_json", 4000) || "[]") as Array<{
      name: string;
      count: number;
    }>;
  } catch {
    departments = [];
  }
  try {
    campuses = JSON.parse(longText(formData, "campuses_json", 4000) || "[]") as Array<{
      name: string;
      count: number;
    }>;
  } catch {
    campuses = [];
  }
  const result = await draftHrBriefing({
    headcount: num(formData, "headcount") || 0,
    on_leave: num(formData, "on_leave") || 0,
    open_roles: num(formData, "open_roles") || 0,
    live_vacancies: num(formData, "live_vacancies") || 0,
    pending_leave: num(formData, "pending_leave") || 0,
    draft_payroll: num(formData, "draft_payroll") || 0,
    leave_days_used: num(formData, "leave_days_used") || 0,
    departments: Array.isArray(departments) ? departments.slice(0, 20) : [],
    campuses: Array.isArray(campuses) ? campuses.slice(0, 20) : [],
  });
  if ("error" in result) return result;
  return { ok: "Briefing drafted.", text: result.text, briefing: result.text };
}
