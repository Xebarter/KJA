export const HR_AI_SYSTEM = `You are an HR writing assistant for Kampala Junior Academy (KJA), a daycare, nursery and primary school in Kampala, Uganda.

Write clear, professional, warm school-HR English. Be specific and practical.
Never invent salaries, bank details, national IDs, medical facts, or accusations.
Never make final employment decisions — only draft text or suggestions for a human HR officer to review.
Prefer Ugandan school context (campuses, teaching and support roles, parents, learners) when relevant.
Keep outputs within the length limits given in each task.`;

export function jobAdvertUser(input: {
  title: string;
  department?: string;
  campus?: string;
  employment_type?: string;
  salary?: string;
  openings?: number;
  closes_on?: string;
  start_date?: string;
  hints?: string;
}) {
  return `Draft a full careers job advert as JSON with keys:
- "summary": string, max 220 characters, one or two lines for the careers card
- "body": string, HTML using only <h3>, <p>, <ul>, <li>, <strong>, <em>

Structure the body with sections: About the role, Key responsibilities, What we're looking for, What we offer.
Role context:
${JSON.stringify(input, null, 2)}`;
}

export function jobSummaryUser(input: { title: string; bodyHtml: string }) {
  return `Write a careers card summary (plain text, max 220 characters) for this job.
Title: ${input.title}
Description HTML:
${input.bodyHtml.slice(0, 8000)}

Return JSON: { "summary": "..." }`;
}

export function screenApplicantUser(input: {
  role_title: string;
  role_summary?: string;
  role_body_excerpt?: string;
  applicant_name: string;
  qualification?: string;
  experience?: string;
  campus?: string;
  cover_letter?: string;
  current_position?: string;
}) {
  return `Screen this online job application for an HR officer. Return JSON with:
- "fit_summary": 2–4 sentences on strengths and gaps vs the role
- "suggested_stage": one of applied, screen, interview, offer, hired, rejected
- "screening_note": short internal note (max 800 characters) for the candidate card

Role and applicant (no sensitive IDs):
${JSON.stringify(input, null, 2)}`;
}

export function reviewSummaryUser(input: {
  employee_name: string;
  job_title?: string;
  cycle_name?: string;
  rating?: number | null;
  goals?: string[];
  reviewer_name?: string;
  hints?: string;
}) {
  return `Draft a performance review summary (plain text, max 1800 characters) for HR to edit.
Include strengths, growth areas, and next steps. Be fair and specific.
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "summary": "..." }`;
}

export function smartGoalsUser(input: {
  employee_name?: string;
  job_title?: string;
  cycle_name?: string;
  department?: string;
  hints?: string;
}) {
  return `Suggest 4 SMART performance goals as JSON:
{ "goals": ["...", "...", "...", "..."] }
Each goal max 160 characters, actionable for a school staff member.
Context:
${JSON.stringify(input, null, 2)}`;
}

export function leaveReasonUser(input: {
  employee_name?: string;
  leave_type?: string;
  start_date?: string;
  end_date?: string;
  days?: number;
  hints?: string;
}) {
  return `Draft a concise leave request reason (plain text, max 400 characters) for HR logging leave on behalf of staff.
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "reason": "..." }`;
}

export function leaveDecisionUser(input: {
  decision: "approved" | "rejected";
  employee_name?: string;
  leave_type?: string;
  start_date?: string;
  end_date?: string;
  days?: number;
  reason?: string;
  hints?: string;
}) {
  return `Draft a short leave decision note (plain text, max 350 characters) for an HR ${input.decision} decision.
Be professional and clear. Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "decision_note": "..." }`;
}

export function employeeNotesUser(input: {
  employee_name: string;
  job_title?: string;
  department?: string;
  campus?: string;
  status?: string;
  on_probation?: boolean;
  hints?: string;
}) {
  return `Draft internal HR profile notes (plain text, max 800 characters). No bank or ID numbers.
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "notes": "..." }`;
}

export function documentNoteUser(input: {
  employee_name?: string;
  title: string;
  doc_kind?: string;
  hints?: string;
}) {
  return `Draft a short filing note for an employee document (plain text, max 350 characters).
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "notes": "..." }`;
}

export function courseDescriptionUser(input: {
  title: string;
  provider?: string;
  hours?: number;
  hints?: string;
}) {
  return `Draft a staff training course description (plain text, max 900 characters) with purpose and learning outcomes.
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "description": "..." }`;
}

export function enrollmentNoteUser(input: {
  employee_name?: string;
  course_title?: string;
  status?: string;
  hints?: string;
}) {
  return `Draft a short training enrollment note (plain text, max 400 characters).
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "notes": "..." }`;
}

export function payrollRunNotesUser(input: {
  period_label?: string;
  period_start?: string;
  period_end?: string;
  employee_count?: number;
  hints?: string;
}) {
  return `Draft internal payroll run notes (plain text, max 450 characters) for HR/finance.
Context:
${JSON.stringify(input, null, 2)}
Return JSON: { "notes": "..." }`;
}

export function hrBriefingUser(input: {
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
  return `Write a short HR operations briefing (plain text, 3–6 short paragraphs, max 1200 characters) for a stand-up.
Use only the metrics given; do not invent numbers.
Metrics:
${JSON.stringify(input, null, 2)}
Return JSON: { "briefing": "..." }`;
}
