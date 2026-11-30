import type { SupabaseClient } from "@supabase/supabase-js";
import { ACADEMICS_BASE } from "@/lib/academics-nav";
import { operationalCampus } from "@/lib/campuses";
import { forget, remember } from "@/lib/remember";
import { normalizeSubjectKind, type SubjectKind } from "@/lib/subject-kind";
import { subjectFits as subjectFitsClass } from "@/lib/subject-bands";
import { SCHOOL_CLASSES, className } from "@/lib/students";
import { logSystem } from "@/lib/system-logs";

export { ACADEMICS_BASE, ACADEMICS_ROLES, academicsNav, academicsSchemaScript, isAcademicsRole } from "@/lib/academics-nav";
export type { AcademicsBadge, AcademicsNavItem } from "@/lib/academics-nav";
export type { SubjectKind } from "@/lib/subject-kind";
export { isAcademicSubject, isCocurricularSubject, normalizeSubjectKind, subjectKindLabel } from "@/lib/subject-kind";

const TZ = "Africa/Kampala";

/** True when the error means an academics SQL script hasn't been run yet. */
export function missingAcademicsSchema(message: string | null | undefined) {
  return Boolean(message && /teaching_staff|subjects|grade_bands|division_bands|class_teachers|attendance|assessments|report_cards|report_lines|report_line_parts|overall_aggregate|timetable_slots|schemes|scheme_lessons|learner_interventions|academic_dates|academic_activity|academic_reminders|grade_rules|attendance_closures|developmental_domains|developmental_skills|developmental_assessments|skill_ratings|report_skill_lines|progress_scales|nursery_divisions|nursery_class_comments|does not exist|schema cache/i.test(message));
}
export async function logAcademics(
  supabase: SupabaseClient,
  actorId: string,
  entry: { kind: "marks" | "scheme" | "report" | "calendar" | "intervention" | "reminder" | "timetable" | "setup"; body: string },
) {
  const body = entry.body.slice(0, 2000);
  await supabase.from("academic_activity").insert({
    actor_id: actorId,
    kind: entry.kind,
    body,
  });
  await logSystem(supabase, actorId, { source: "academics", kind: entry.kind, body });
}

export function kampalaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(now);
}

export function kampalaLong(now = new Date()) {
  return now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TZ });
}

export type TermRow = {
  id: string;
  year: number;
  term: number;
  label: string;
  starts_on: string | null;
  ends_on: string | null;
  is_current: boolean;
};

export type SubjectRow = {
  id: string;
  code: string;
  name: string;
  section: "nursery" | "primary" | "both";
  kind: SubjectKind;
  sort_order: number;
  applies_from: number | null;
  applies_to: number | null;
  active: boolean;
  /** Skills taught for co-curricular subjects (marks workbook + report activities). */
  default_skills: string[];
};

export type {
  BandRow,
  BandSection,
  DivisionBand,
  DivisionTrack,
  GradeBandSection,
} from "@/lib/grading-scale";
export {
  DEFAULT_DIVISION_BANDS,
  DEFAULT_SUBJECT_BANDS,
  bandMidpoint,
  bandsForSection,
  divisionFor,
  divisionTrack,
  divisionTrackForClass,
  effectiveBandSection,
  gradeBandSection,
  gradeBandSectionsToLoad,
  gradeFor,
  isBandSection,
  isGradeBandSection,
  mapDivisionBand,
  subjectAggregate,
} from "@/lib/grading-scale";
import type { BandRow, GradeBandSection } from "@/lib/grading-scale";
import { DEFAULT_SUBJECT_BANDS, effectiveBandSection, gradeBandSection, isBandSection } from "@/lib/grading-scale";

export type StaffRow = {
  id: string;
  full_name: string;
  initials: string | null;
  title: string | null;
  campus: string | null;
  email: string | null;
  phone: string | null;
  profile_id: string | null;
  photo_path: string | null;
  signature_path: string | null;
  active: boolean;
};

export type PupilRow = {
  id: string;
  full_name: string;
  student_number: string;
  sex: "M" | "F" | null;
  class_code: string | null;
  class_name: string | null;
  section: string | null;
  class_order: number | null;
  stream: string | null;
  campus: string | null;
  status: string;
};

export const ASSESSMENT_KINDS = [
  { value: "bot", label: "Beginning of term", weight: 20 },
  { value: "midterm", label: "Midterm", weight: 30 },
  { value: "endterm", label: "End of term", weight: 70 },
  { value: "test", label: "Class test", weight: 10 },
] as const;

export type AssessmentKind = (typeof ASSESSMENT_KINDS)[number]["value"];

export const ATTENDANCE_STATUSES = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]["value"];

export const CONDUCT = ["Excellent", "Good", "Fair", "Needs support"] as const;
export const BEHAVIOR_CONDUCT = ["Excellent", "Good", "Fair", "Needs Help"] as const;
export const BEHAVIOR_RATINGS = [
  { code: "A", conduct: "Excellent" },
  { code: "B", conduct: "Good" },
  { code: "C", conduct: "Fair" },
  { code: "D", conduct: "Needs Help" },
] as const satisfies readonly { code: string; conduct: (typeof BEHAVIOR_CONDUCT)[number] }[];

export type BehaviorRatingCode = (typeof BEHAVIOR_RATINGS)[number]["code"];

export function conductForBehaviorRating(code: string) {
  return BEHAVIOR_RATINGS.find((rating) => rating.code === code.toUpperCase())?.conduct ?? null;
}

export function behaviorRatingForConduct(conduct: string | null | undefined): BehaviorRatingCode | null {
  if (conduct === "Needs support") return "D";
  return BEHAVIOR_RATINGS.find((rating) => rating.conduct === conduct)?.code ?? null;
}

export const WEEKDAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
] as const;

export const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export const DATE_KINDS = [
  { value: "exam", label: "Examination" },
  { value: "deadline", label: "Deadline" },
  { value: "meeting", label: "Meeting" },
  { value: "reporting", label: "Reporting" },
] as const;

export const INTERVENTION_REASONS = [
  { value: "decline", label: "Academic decline" },
  { value: "absence", label: "Repeated absence" },
  { value: "other", label: "Other" },
] as const;

export function weekdayLabel(value: number) {
  return WEEKDAYS.find((day) => day.value === value)?.label ?? "Day";
}

export function dateKindLabel(value: string) {
  return DATE_KINDS.find((kind) => kind.value === value)?.label ?? value;
}

export function reasonLabel(value: string) {
  return INTERVENTION_REASONS.find((reason) => reason.value === value)?.label ?? value;
}

export function kindLabel(kind: string) {
  return ASSESSMENT_KINDS.find((entry) => entry.value === kind)?.label ?? kind;
}

/** Submitted or approved. Marks cannot change until the office unlocks the markbook. */
export function markbookClosed(status: string | null | undefined) {
  return status === "submitted" || status === "approved";
}

export function kindWeight(kind: string) {
  return ASSESSMENT_KINDS.find((entry) => entry.value === kind)?.weight ?? 1;
}

export function streamOf(value: string | null | undefined) {
  return (value || "").trim();
}

/** Query value for a stream. "-" stands for pupils with no stream. */
export function streamQuery(stream: string) {
  return stream || "-";
}

export function streamFromQuery(value: string | undefined) {
  if (value === undefined) return null;
  if (value === "-" || value === "") return "";
  return value.slice(0, 20);
}

/** URL query for campus (operational site name). */
export function campusQuery(campus: string) {
  return encodeURIComponent(campus.trim());
}

export function campusFromQuery(value: string | undefined) {
  if (value === undefined) return null;
  return decodeURIComponent(value).trim().slice(0, 80);
}

export function classSection(code: string | null | undefined): "nursery" | "primary" {
  return SCHOOL_CLASSES.find((entry) => entry.code === code)?.section === "nursery" ? "nursery" : "primary";
}

export function classOrder(code: string | null | undefined) {
  return SCHOOL_CLASSES.find((entry) => entry.code === code)?.order ?? null;
}

export function classLabel(code: string | null | undefined, stream?: string | null, campus?: string | null) {
  const name = className(code);
  const extra = streamOf(stream);
  const base = extra ? `${name} ${extra}` : name;
  const site = (campus || "").trim();
  return site ? `${base} · ${site}` : base;
}

/** Composite key for one campus + class + stream teaching group. */
export function classGroupKey(campus: string | null | undefined, code: string | null | undefined, stream?: string | null) {
  return `${(campus || "").trim()}|${code || ""}|${streamOf(stream)}`;
}

export function subjectFits(subject: SubjectRow, code: string | null | undefined) {
  return subjectFitsClass(subject, code);
}

export function num(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Nearest whole number for a mark printed or stored on a report card. */
export function roundReportMark(value: unknown) {
  const parsed = num(value);
  return parsed === null ? null : Math.round(parsed);
}

export type ScaleBand = { label: string; min: number; max: number };

/** The scale printed on a report card when a class has not frozen its own rules. */
export const DEFAULT_GRADE_SCALE: Record<"nursery" | "primary" | GradeBandSection, ScaleBand[]> = {
  nursery: DEFAULT_SUBJECT_BANDS.nursery.map(({ label, min, max }) => ({ label, min, max })),
  lower: DEFAULT_SUBJECT_BANDS.lower.map(({ label, min, max }) => ({ label, min, max })),
  upper: DEFAULT_SUBJECT_BANDS.upper.map(({ label, min, max }) => ({ label, min, max })),
  primary: DEFAULT_SUBJECT_BANDS.upper.map(({ label, min, max }) => ({ label, min, max })),
};

/** Frozen rules win, then the live bands, then the school default for that class section. */
export function scaleBands(
  section: "nursery" | "primary" | GradeBandSection | string | null | undefined,
  rules?: unknown,
  live?: { label: string; min_score: number; max_score: number; sort_order?: number; section?: string }[] | null,
): ScaleBand[] {
  const frozen = parseScale(rules);
  if (frozen.length) return frozen;
  const wanted =
    section === "nursery" || section === "lower" || section === "upper" || section === "primary"
      ? section
      : gradeBandSection(typeof section === "string" ? section : null);
  const typed = (live || []).map((band) => ({
    ...band,
    section: isBandSection(String(band.section || wanted)) ? String(band.section || wanted) : "primary",
  })) as BandRow[];
  const effective = effectiveBandSection(typed, wanted);
  const rows = typed.filter((band) => band.section === effective);
  if (rows.length) {
    return [...rows]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || b.max_score - a.max_score)
      .map((band) => ({ label: band.label, min: Number(band.min_score), max: Number(band.max_score) }));
  }
  if (wanted === "nursery") return DEFAULT_GRADE_SCALE.nursery;
  if (wanted === "lower") return DEFAULT_GRADE_SCALE.lower;
  if (wanted === "upper") return DEFAULT_GRADE_SCALE.upper;
  return DEFAULT_GRADE_SCALE.primary;
}

function parseScale(rules: unknown): ScaleBand[] {
  if (!Array.isArray(rules)) return [];
  const bands: { label: string; min: number; max: number; sort: number }[] = [];
  for (const entry of rules) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const label = typeof row.label === "string" ? row.label.trim() : "";
    const min = num(row.min_score);
    const max = num(row.max_score);
    if (!label || min === null || max === null) continue;
    bands.push({ label, min, max, sort: num(row.sort_order) ?? bands.length });
  }
  return bands.sort((a, b) => a.sort - b.sort).map(({ label, min, max }) => ({ label, min, max }));
}

const SET_ORDER: Record<string, number> = { bot: 1, midterm: 2, test: 3, endterm: 4 };

export type PlannedSet = { key: string; label: string; report_header?: string | null; share: number; weight: number; sort: number };

export type ReportPart = { key: string; label: string; report_header?: string | null; share: number; score: number | null; sort: number };

export type ReportSet = { key: string; label: string; report_header?: string | null; share: number; sort: number };

/** Stable identity for one named sitting, such as "Midterm examinations". */
export function assessmentSetKey(kind: string, name: string) {
  return `${kind}|${name.trim().toLowerCase()}`;
}

/** Turn set weights into shares of 100. 30 and 70 stay 30 and 70. */
export function sharesOf(weights: number[]) {
  const usable = weights.map((value) => (value > 0 ? value : 0));
  const total = usable.reduce((sum, value) => sum + value, 0);
  if (!total) return usable.map(() => 0);
  const tenths = usable.map((value) => (value > 0 ? Math.round((value / total) * 1000) : 0));
  const drift = 1000 - tenths.reduce((sum, value) => sum + value, 0);
  for (let index = tenths.length - 1; index >= 0; index -= 1) {
    if (tenths[index] > 0 || index === 0) {
      tenths[index] += drift;
      break;
    }
  }
  return tenths.map((value) => value / 10);
}

export function formatShare(share: number) {
  const rounded = Math.round(share * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

/** The sets on a class, in report-card order, with each share of the subject total. */
export function planAssessmentSets(papers: { name: string; kind: string; weight: number; report_header?: string | null }[]): PlannedSet[] {
  const groups = new Map<string, PlannedSet>();
  for (const paper of papers) {
    const key = assessmentSetKey(paper.kind, paper.name);
    const header = paper.report_header?.trim() || null;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { key, label: paper.name, report_header: header, share: 0, weight: paper.weight, sort: SET_ORDER[paper.kind] ?? 9 });
    } else {
      if (paper.weight > existing.weight) existing.weight = paper.weight;
      if (!existing.report_header && header) existing.report_header = header;
    }
  }
  const list = [...groups.values()].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
  const shares = sharesOf(list.map((set) => set.weight));
  return list.map((set, index) => ({ ...set, share: shares[index] ?? 0 }));
}

export function setsFromParts(parts: ReportPart[]): ReportSet[] {
  const sets = new Map<string, ReportSet>();
  for (const part of parts) {
    const header = part.report_header?.trim() || null;
    const existing = sets.get(part.key);
    if (!existing) {
      sets.set(part.key, { key: part.key, label: part.label, report_header: header, share: part.share, sort: part.sort });
    } else if (!existing.report_header && header) {
      existing.report_header = header;
    }
  }
  return [...sets.values()].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label));
}

/** Weighted average of marked papers, as a percentage. Missed papers are left out. */
export function weightedPercent(rows: { score: number | null; max: number; weight: number; missed: boolean }[]) {
  let weighted = 0;
  let weights = 0;
  for (const row of rows) {
    if (row.missed || row.score === null || row.max <= 0 || row.weight <= 0) continue;
    weighted += (row.score / row.max) * row.weight;
    weights += row.weight;
  }
  if (!weights) return null;
  return Math.round((weighted / weights) * 1000) / 10;
}

/** Competition rank, highest value first. Equal values share a place. */
export function ranks(items: { id: string; value: number }[]) {
  const sorted = [...items].sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const map = new Map<string, number>();
  let last = Number.POSITIVE_INFINITY;
  let rank = 0;
  sorted.forEach((item, index) => {
    if (item.value !== last) {
      rank = index + 1;
      last = item.value;
    }
    map.set(item.id, rank);
  });
  return map;
}

export function mapSubject(row: Record<string, unknown>): SubjectRow {
  const kind: SubjectKind = normalizeSubjectKind(typeof row.kind === "string" ? row.kind : null);
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    section: row.section === "nursery" || row.section === "both" ? row.section : "primary",
    kind,
    sort_order: num(row.sort_order) ?? 0,
    applies_from: num(row.applies_from),
    applies_to: num(row.applies_to),
    active: Boolean(row.active),
    default_skills: skillLabelsFrom(row.default_skills),
  };
}

function skillLabelsFrom(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const label = typeof item === "string"
      ? item.trim().replace(/\s+/g, " ").slice(0, 40)
      : item && typeof item === "object" && typeof (item as { label?: unknown }).label === "string"
        ? String((item as { label: string }).label).trim().replace(/\s+/g, " ").slice(0, 40)
        : "";
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
    if (out.length >= 8) break;
  }
  return out;
}

export function mapBand(row: Record<string, unknown>): BandRow {
  const section = String(row.section || "");
  return {
    id: String(row.id),
    section: isBandSection(section) ? section : "primary",
    label: String(row.label),
    min_score: num(row.min_score) ?? 0,
    max_score: num(row.max_score) ?? 0,
    points: num(row.points) ?? 0,
    sort_order: num(row.sort_order) ?? 0,
  };
}

export function mapStaff(row: Record<string, unknown>): StaffRow {
  return {
    id: String(row.id),
    full_name: String(row.full_name),
    initials: (row.initials as string | null) ?? null,
    title: (row.title as string | null) ?? null,
    campus: (row.campus as string | null) ?? null,
    email: (row.email as string | null) ?? null,
    phone: (row.phone as string | null) ?? null,
    profile_id: (row.profile_id as string | null) ?? null,
    photo_path: (row.photo_path as string | null) ?? null,
    signature_path: (row.signature_path as string | null) ?? null,
    active: Boolean(row.active),
  };
}

export function mapTerm(row: Record<string, unknown>): TermRow {
  return {
    id: String(row.id),
    year: num(row.year) ?? 0,
    term: num(row.term) ?? 0,
    label: String(row.label),
    starts_on: (row.starts_on as string | null) ?? null,
    ends_on: (row.ends_on as string | null) ?? null,
    is_current: Boolean(row.is_current),
  };
}

/** The term marked current. A successful read is reused across the next page clicks. */
export async function loadCurrentTerm(supabase: SupabaseClient): Promise<{ term: TermRow | null; error: string | null }> {
  try {
    const term = await remember("academics-term", 45_000, async () => {
      const { data, error } = await supabase.from("fee_terms").select("id, year, term, label, starts_on, ends_on, is_current").eq("is_current", true).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? mapTerm(data as Record<string, unknown>) : null;
    });
    // A null result must not stick for the full TTL - desktop cache can be briefly empty
    // right after login; a short miss window lets the next refresh see the real term.
    if (!term) forget("academics-term");
    return { term, error: null };
  } catch (error) {
    return { term: null, error: error instanceof Error ? error.message : "Could not load the term." };
  }
}

export type ClassGroup<T> = {
  code: string;
  name: string;
  section: "nursery" | "primary";
  order: number;
  stream: string;
  campus: string;
  pupils: T[];
};

export function groupPupils<T extends { class_code: string | null; stream: string | null; campus?: string | null }>(pupils: T[]) {
  const groups: ClassGroup<T>[] = [];
  for (const entry of SCHOOL_CLASSES) {
    const mine = pupils.filter((pupil) => pupil.class_code === entry.code);
    const campuses = [...new Set(mine.map((pupil) => operationalCampus(pupil.campus)))].sort((a, b) => a.localeCompare(b));
    for (const campus of campuses) {
      const atCampus = mine.filter((pupil) => operationalCampus(pupil.campus) === campus);
      const streams = [...new Set(atCampus.map((pupil) => streamOf(pupil.stream)))].sort((a, b) => a.localeCompare(b));
      for (const stream of streams) {
        const rows = atCampus.filter((pupil) => streamOf(pupil.stream) === stream);
        if (rows.length) {
          groups.push({
            code: entry.code,
            name: entry.name,
            section: entry.section === "nursery" ? "nursery" : "primary",
            order: entry.order,
            stream,
            campus,
            pupils: rows,
          });
        }
      }
    }
  }
  return groups;
}
