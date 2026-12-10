import type { SupabaseClient } from "@supabase/supabase-js";
import { CAMPUS_OPTIONS, type CampusId } from "@/lib/campuses";

export type HrSettings = {
  currency_label: string;
  employee_prefix: string;
  employee_next: number;
  payroll_prefix: string;
  payroll_next: number;
  opening_prefix: string;
  opening_next: number;
};

export type EmploymentType = "full_time" | "part_time" | "contract" | "temporary" | "intern";
export type EmployeeStatus = "active" | "on_leave" | "terminated";
export type AttendanceStatus = "present" | "absent" | "late" | "half_day";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";
export type PayrollStatus = "draft" | "posted" | "paid";
export type OpeningStatus = "draft" | "open" | "filled" | "closed";
export type CandidateStage = "applied" | "screen" | "interview" | "offer" | "hired" | "rejected";
export type ReviewStatus = "pending" | "in_progress" | "completed";
export type EnrollmentStatus = "enrolled" | "in_progress" | "completed" | "cancelled";

export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  full_time: "Full time",
  part_time: "Part time",
  contract: "Contract",
  temporary: "Temporary",
  intern: "Intern",
};

export const EMPLOYEE_STATUS_LABELS: Record<EmployeeStatus, string> = {
  active: "Active",
  on_leave: "On leave",
  terminated: "Terminated",
};

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  absent: "Absent",
  late: "Late",
  half_day: "Half day",
};

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export const PAYROLL_STATUS_LABELS: Record<PayrollStatus, string> = {
  draft: "Draft",
  posted: "Posted",
  paid: "Paid",
};

export const OPENING_STATUS_LABELS: Record<OpeningStatus, string> = {
  draft: "Draft",
  open: "Open",
  filled: "Filled",
  closed: "Closed",
};

export const CANDIDATE_STAGE_LABELS: Record<CandidateStage, string> = {
  applied: "Applied",
  screen: "Screen",
  interview: "Interview",
  offer: "Offer",
  hired: "Hired",
  rejected: "Rejected",
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: "Pending",
  in_progress: "In progress",
  completed: "Completed",
};

export const ENROLLMENT_STATUS_LABELS: Record<EnrollmentStatus, string> = {
  enrolled: "Enrolled",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const HR_CAMPUSES = CAMPUS_OPTIONS;

export function todayKampala() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function money(amount: number, currency = "UGX") {
  return new Intl.NumberFormat("en-UG", {
    style: "currency",
    currency: currency === "UGX" ? "UGX" : currency,
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function schemaHint(message: string | null | undefined) {
  if (!message) return null;
  if (/hr_|relation .* does not exist|schema cache/i.test(message)) {
    return "Run supabase/0100_hr.sql, supabase/0101_hr_careers_bridge.sql, and supabase/0109_hr_recruitment_careers.sql on the database before using the HR desk.";
  }
  return null;
}

export function leaveDays(start: string, end: string) {
  const a = new Date(`${start}T12:00:00+03:00`);
  const b = new Date(`${end}T12:00:00+03:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1;
}

export function formatDay(iso: string | null | undefined) {
  const stamp = String(iso || "").slice(0, 10);
  if (!stamp) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${stamp}T12:00:00+03:00`));
}

export function initialsName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

export async function loadHrSettings(supabase: SupabaseClient): Promise<HrSettings> {
  const { data } = await supabase.from("hr_settings").select("*").eq("id", 1).maybeSingle();
  return {
    currency_label: data?.currency_label || "UGX",
    employee_prefix: data?.employee_prefix || "EMP",
    employee_next: Number(data?.employee_next || 1),
    payroll_prefix: data?.payroll_prefix || "PAY",
    payroll_next: Number(data?.payroll_next || 1),
    opening_prefix: data?.opening_prefix || "JOB",
    opening_next: Number(data?.opening_next || 1),
  };
}

export async function nextHrNumber(
  supabase: SupabaseClient,
  kind: "employee" | "payroll" | "opening",
): Promise<string> {
  const settings = await loadHrSettings(supabase);
  const map = {
    employee: { prefix: settings.employee_prefix, next: settings.employee_next, col: "employee_next" },
    payroll: { prefix: settings.payroll_prefix, next: settings.payroll_next, col: "payroll_next" },
    opening: { prefix: settings.opening_prefix, next: settings.opening_next, col: "opening_next" },
  } as const;
  const cfg = map[kind];
  const number = `${cfg.prefix}-${String(cfg.next).padStart(4, "0")}`;
  await supabase
    .from("hr_settings")
    .update({ [cfg.col]: cfg.next + 1, updated_at: new Date().toISOString() })
    .eq("id", 1);
  return number;
}

export function campusOrDefault(value: string | null | undefined): CampusId {
  const trimmed = (value || "").trim();
  return (HR_CAMPUSES as readonly string[]).includes(trimmed) ? (trimmed as CampusId) : "Kitante";
}
