import { clipText, hrAiChat, parseJsonObject, sanitizeHrHtml } from "./client";
import {
  HR_AI_SYSTEM,
  courseDescriptionUser,
  documentNoteUser,
  employeeNotesUser,
  enrollmentNoteUser,
  hrBriefingUser,
  jobAdvertUser,
  jobSummaryUser,
  leaveDecisionUser,
  leaveReasonUser,
  payrollRunNotesUser,
  reviewSummaryUser,
  screenApplicantUser,
  smartGoalsUser,
} from "./prompts";

export type HrAiTextResult = { text: string } | { error: string; offline?: boolean };

async function textFromJson(user: string, key: string, max: number): Promise<HrAiTextResult> {
  const result = await hrAiChat({ system: HR_AI_SYSTEM, user, json: true });
  if (!result.ok) return { error: result.error, offline: result.offline };
  const parsed = parseJsonObject<Record<string, unknown>>(result.content);
  const value = parsed?.[key];
  if (typeof value !== "string" || !value.trim()) {
    const fallback = result.content.trim();
    if (fallback && !fallback.startsWith("{")) return { text: clipText(fallback, max) };
    return { error: "AI did not return usable text." };
  }
  return { text: clipText(value, max) };
}

export async function draftJobAdvert(input: {
  title: string;
  department?: string;
  campus?: string;
  employment_type?: string;
  salary?: string;
  openings?: number;
  closes_on?: string;
  start_date?: string;
  hints?: string;
}): Promise<{ summary: string; body: string } | { error: string; offline?: boolean }> {
  if (input.title.trim().length < 2) return { error: "Enter a job title first." };
  const result = await hrAiChat({
    system: HR_AI_SYSTEM,
    user: jobAdvertUser(input),
    json: true,
    temperature: 0.6,
  });
  if (!result.ok) return { error: result.error, offline: result.offline };
  const parsed = parseJsonObject<{ summary?: string; body?: string }>(result.content);
  const summary = clipText(String(parsed?.summary || ""), 220);
  const body = sanitizeHrHtml(String(parsed?.body || ""), 50_000);
  if (!body.trim()) return { error: "AI did not return a job description." };
  return { summary: summary || clipText(input.title, 220), body };
}

export async function draftJobSummary(input: { title: string; bodyHtml: string }) {
  if (!input.bodyHtml.trim()) return { error: "Add a job description first." };
  return textFromJson(jobSummaryUser(input), "summary", 220);
}

export async function screenApplicant(input: {
  role_title: string;
  role_summary?: string;
  role_body_excerpt?: string;
  applicant_name: string;
  qualification?: string;
  experience?: string;
  campus?: string;
  cover_letter?: string;
  current_position?: string;
}): Promise<
  | { fit_summary: string; suggested_stage: string; screening_note: string }
  | { error: string; offline?: boolean }
> {
  if (!input.applicant_name.trim()) return { error: "Missing applicant." };
  const result = await hrAiChat({
    system: HR_AI_SYSTEM,
    user: screenApplicantUser({
      ...input,
      cover_letter: (input.cover_letter || "").slice(0, 2500),
      role_body_excerpt: (input.role_body_excerpt || "").slice(0, 4000),
    }),
    json: true,
  });
  if (!result.ok) return { error: result.error, offline: result.offline };
  const parsed = parseJsonObject<{
    fit_summary?: string;
    suggested_stage?: string;
    screening_note?: string;
  }>(result.content);
  const stages = new Set(["applied", "screen", "interview", "offer", "hired", "rejected"]);
  const stage = String(parsed?.suggested_stage || "screen").toLowerCase();
  return {
    fit_summary: clipText(String(parsed?.fit_summary || ""), 800),
    suggested_stage: stages.has(stage) ? stage : "screen",
    screening_note: clipText(String(parsed?.screening_note || parsed?.fit_summary || ""), 800),
  };
}

export async function draftReviewSummary(input: {
  employee_name: string;
  job_title?: string;
  cycle_name?: string;
  rating?: number | null;
  goals?: string[];
  reviewer_name?: string;
  hints?: string;
}) {
  if (!input.employee_name.trim()) return { error: "Choose an employee first." };
  return textFromJson(reviewSummaryUser(input), "summary", 1800);
}

export async function suggestSmartGoals(input: {
  employee_name?: string;
  job_title?: string;
  cycle_name?: string;
  department?: string;
  hints?: string;
}): Promise<{ goals: string[] } | { error: string; offline?: boolean }> {
  const result = await hrAiChat({
    system: HR_AI_SYSTEM,
    user: smartGoalsUser(input),
    json: true,
  });
  if (!result.ok) return { error: result.error, offline: result.offline };
  const parsed = parseJsonObject<{ goals?: unknown }>(result.content);
  const goals = Array.isArray(parsed?.goals)
    ? parsed!.goals
        .filter((item): item is string => typeof item === "string")
        .map((item) => clipText(item, 160))
        .filter(Boolean)
        .slice(0, 5)
    : [];
  if (!goals.length) return { error: "AI did not return goals." };
  return { goals };
}

export async function draftLeaveReason(input: {
  employee_name?: string;
  leave_type?: string;
  start_date?: string;
  end_date?: string;
  days?: number;
  hints?: string;
}) {
  return textFromJson(leaveReasonUser(input), "reason", 400);
}

export async function draftLeaveDecision(input: {
  decision: "approved" | "rejected";
  employee_name?: string;
  leave_type?: string;
  start_date?: string;
  end_date?: string;
  days?: number;
  reason?: string;
  hints?: string;
}) {
  return textFromJson(leaveDecisionUser(input), "decision_note", 350);
}

export async function draftEmployeeNotes(input: {
  employee_name: string;
  job_title?: string;
  department?: string;
  campus?: string;
  status?: string;
  on_probation?: boolean;
  hints?: string;
}) {
  if (!input.employee_name.trim()) return { error: "Missing employee name." };
  return textFromJson(employeeNotesUser(input), "notes", 800);
}

export async function draftDocumentNote(input: {
  employee_name?: string;
  title: string;
  doc_kind?: string;
  hints?: string;
}) {
  if (!input.title.trim()) return { error: "Enter a document title first." };
  return textFromJson(documentNoteUser(input), "notes", 350);
}

export async function draftCourseDescription(input: {
  title: string;
  provider?: string;
  hours?: number;
  hints?: string;
}) {
  if (!input.title.trim()) return { error: "Enter a course title first." };
  return textFromJson(courseDescriptionUser(input), "description", 900);
}

export async function draftEnrollmentNote(input: {
  employee_name?: string;
  course_title?: string;
  status?: string;
  hints?: string;
}) {
  return textFromJson(enrollmentNoteUser(input), "notes", 400);
}

export async function draftPayrollRunNotes(input: {
  period_label?: string;
  period_start?: string;
  period_end?: string;
  employee_count?: number;
  hints?: string;
}) {
  return textFromJson(payrollRunNotesUser(input), "notes", 450);
}

export async function draftHrBriefing(input: {
  headcount?: number;
  on_leave?: number;
  open_roles?: number;
  live_vacancies?: number;
  pending_leave?: number;
  draft_payroll?: number;
  departments?: Array<{ name: string; count: number }>;
  campuses?: Array<{ name: string; count: number }>;
  leave_days_used?: number;
}) {
  return textFromJson(hrBriefingUser(input), "briefing", 1200);
}
