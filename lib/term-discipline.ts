import type { SupabaseClient } from "@supabase/supabase-js";
import { streamOf } from "@/lib/academics";
import { operationalCampus } from "@/lib/campuses";
import { normalizeClubsList } from "@/lib/report-clubs";

export type TermDiscipline = {
  conduct: string | null;
  clubs: string | null;
};

export type TermDisciplineUpsert = {
  student_id: string;
  term_id: string;
  campus?: string | null;
  class_code?: string | null;
  stream?: string | null;
  /** Undefined leaves the stored value unchanged. Null clears it. */
  conduct?: string | null;
  clubs?: string | null;
  updated_by?: string | null;
};

export function disciplineSchemaMissing(message: string) {
  return /primary_term_discipline|schema cache|does not exist|42703/i.test(message);
}

/** Conduct and clubs saved from a marks workbook, keyed by student. */
export async function loadTermDisciplineMap(
  supabase: SupabaseClient,
  termId: string,
  studentIds: string[],
): Promise<Map<string, TermDiscipline>> {
  const map = new Map<string, TermDiscipline>();
  if (!studentIds.length) return map;
  for (let index = 0; index < studentIds.length; index += 80) {
    const slice = studentIds.slice(index, index + 80);
    const { data, error } = await supabase
      .from("primary_term_discipline")
      .select("student_id, conduct, clubs")
      .eq("term_id", termId)
      .in("student_id", slice);
    if (error) throw new Error(error.message);
    for (const row of data || []) {
      map.set(String(row.student_id), {
        conduct: typeof row.conduct === "string" && row.conduct.trim() ? row.conduct.trim() : null,
        clubs: normalizeClubsList(row.clubs as string | null),
      });
    }
  }
  return map;
}

export async function upsertTermDiscipline(supabase: SupabaseClient, entries: TermDisciplineUpsert[]) {
  if (!entries.length) return;
  const termId = entries[0].term_id;
  const existing = await loadTermDisciplineMap(supabase, termId, entries.map((entry) => entry.student_id));
  const now = new Date().toISOString();
  const payload = entries.map((entry) => {
    const prior = existing.get(entry.student_id);
    return {
      student_id: entry.student_id,
      term_id: entry.term_id,
      campus: operationalCampus(entry.campus),
      class_code: entry.class_code ?? null,
      stream: streamOf(entry.stream),
      conduct: entry.conduct !== undefined ? entry.conduct : prior?.conduct ?? null,
      clubs: entry.clubs !== undefined ? entry.clubs : prior?.clubs ?? null,
      updated_at: now,
      updated_by: entry.updated_by ?? null,
    };
  });
  for (let index = 0; index < payload.length; index += 40) {
    const slice = payload.slice(index, index + 40);
    const { error } = await supabase.from("primary_term_discipline").upsert(slice, { onConflict: "student_id,term_id" });
    if (error) throw new Error(error.message);
  }
}

/** Fields to set on a new or still-empty report card. An existing value on the card is left as it is. */
export function disciplineForNewCard(
  prior: { conduct?: string | null; clubs?: string | null } | undefined,
  stored: TermDiscipline | undefined,
) {
  const patch: { conduct?: string; clubs?: string } = {};
  if (!prior?.conduct && stored?.conduct) patch.conduct = stored.conduct;
  if (!prior?.clubs && stored?.clubs) patch.clubs = stored.clubs;
  return patch;
}
