import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReportSitting } from "@/lib/academics-reports";
import { operationalCampus } from "@/lib/campuses";
import { normaliseReportTitle } from "@/lib/report-title";

export type ReportDefaultSet = {
  key: string;
  share: number;
};

export type ReportGenerationDefault = {
  campus: string;
  reportTitle: string;
  sets: ReportDefaultSet[];
};

export function reportGenerationDefaultsSchemaMissing(message: string) {
  return /report_generation_defaults|42P01|schema cache|does not exist/i.test(message);
}

export function roundShare(value: number) {
  return Math.round(value * 10) / 10;
}

export function parseDefaultSets(raw: unknown): ReportDefaultSet[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReportDefaultSet[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const key = typeof (entry as { key?: unknown }).key === "string" ? (entry as { key: string }).key.trim() : "";
    const share = Number((entry as { share?: unknown }).share);
    if (!key || seen.has(key) || !Number.isFinite(share) || share < 0 || share > 100) continue;
    seen.add(key);
    out.push({ key, share: roundShare(share) });
  }
  return out;
}

/** Load saved per-campus report generation defaults for a term. Returns empty when unmigrated. */
export async function loadTermReportDefaults(
  supabase: SupabaseClient,
  termId: string,
): Promise<Record<string, ReportGenerationDefault>> {
  const { data, error } = await supabase
    .from("report_generation_defaults")
    .select("campus, report_title, sets")
    .eq("term_id", termId);
  if (error) {
    if (reportGenerationDefaultsSchemaMissing(error.message)) return {};
    throw new Error(error.message);
  }
  const out: Record<string, ReportGenerationDefault> = {};
  for (const row of (data || []) as { campus?: string | null; report_title?: string | null; sets?: unknown }[]) {
    const campus = operationalCampus(row.campus);
    const sets = parseDefaultSets(row.sets);
    if (!sets.length) continue;
    out[campus] = {
      campus,
      reportTitle: normaliseReportTitle(row.report_title),
      sets,
    };
  }
  return out;
}

export type AppliedDefaultState = {
  picked: Set<string>;
  order: string[];
  shares: Record<string, string>;
  applied: boolean;
};

/**
 * Apply a saved campus default to a class's available assessment sittings.
 * Matches sittings by stable key (`kind|lowercase_name`). If at least one saved
 * sitting exists on the class, matched sittings are selected in saved order with
 * their saved shares and any extra sittings stay unchecked at the end.
 */
export function applyDefaultToSittings(
  sittings: ReportSitting[],
  savedDefault: ReportGenerationDefault | null | undefined,
): AppliedDefaultState {
  const fallback: AppliedDefaultState = {
    picked: new Set(sittings.map((row) => row.key)),
    order: sittings.map((row) => row.key),
    shares: Object.fromEntries(sittings.map((row) => [row.key, String(row.share)])),
    applied: false,
  };
  if (!savedDefault || !savedDefault.sets.length || !sittings.length) {
    return fallback;
  }

  const availableKeys = new Set(sittings.map((row) => row.key));
  const matched = savedDefault.sets.filter((entry) => availableKeys.has(entry.key));
  if (!matched.length) {
    return fallback;
  }

  const matchedByKey = new Map(matched.map((entry) => [entry.key, entry.share]));
  const picked = new Set(matched.map((entry) => entry.key));
  const unmatchedKeys = sittings
    .filter((row) => !matchedByKey.has(row.key))
    .map((row) => row.key);
  const order = [...matched.map((entry) => entry.key), ...unmatchedKeys];
  const shares: Record<string, string> = {};
  for (const row of sittings) {
    const savedShare = matchedByKey.get(row.key);
    shares[row.key] = savedShare !== undefined ? String(savedShare) : String(row.share);
  }

  return { picked, order, shares, applied: true };
}

/** Check whether the current dialog selection matches the saved default (on the sittings present). */
export function matchesSavedDefault(
  current: { title: string; chosen: { key: string; share: number }[] },
  sittings: ReportSitting[],
  savedDefault: ReportGenerationDefault | null | undefined,
): boolean {
  if (!savedDefault || !savedDefault.sets.length) return false;
  if (normaliseReportTitle(current.title) !== normaliseReportTitle(savedDefault.reportTitle)) {
    return false;
  }
  const availableKeys = new Set(sittings.map((row) => row.key));
  const expected = savedDefault.sets.filter((entry) => availableKeys.has(entry.key));
  if (!expected.length || expected.length !== current.chosen.length) return false;
  return expected.every(
    (entry, index) =>
      current.chosen[index]?.key === entry.key &&
      Math.abs((current.chosen[index]?.share ?? Number.NaN) - entry.share) <= 0.05,
  );
}
