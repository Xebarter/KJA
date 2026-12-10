import type { SupabaseClient } from "@supabase/supabase-js";
import { EMPLOYMENT_TYPES } from "@/lib/vacancy-admin";
import { refreshSite } from "@/lib/site-cache";

const EMPLOYMENT_TO_VACANCY: Record<string, (typeof EMPLOYMENT_TYPES)[number]> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  temporary: "Temporary",
  intern: "Internship",
};

export function vacancyEmploymentLabel(value: string | null | undefined) {
  return EMPLOYMENT_TO_VACANCY[String(value || "full_time")] || "Full-time";
}

function vacancyBodyFromSummary(summary: string, title: string) {
  const clean = summary.trim();
  if (clean) {
    return `<p>${clean.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n+/g, "</p><p>")}</p>`;
  }
  return `<p>${title} — apply through the Kampala Junior Academy careers page.</p>`;
}

function vacancyBody(opening: OpeningVacancySource) {
  const html = (opening.body || "").trim();
  if (html) return html;
  return vacancyBodyFromSummary(opening.summary || "", opening.title);
}

export type OpeningVacancySource = {
  id: string;
  title: string;
  summary?: string | null;
  body?: string | null;
  campus?: string | null;
  employment_type?: string | null;
  openings?: number | null;
  closes_on?: string | null;
  salary?: string | null;
  start_date?: string | null;
  apply_email?: string | null;
  vacancy_id?: string | null;
  department_name?: string | null;
  status?: string | null;
};

/** Create or update the public careers vacancy linked to an HR opening. */
export async function syncOpeningVacancy(
  supabase: SupabaseClient,
  opening: OpeningVacancySource,
  options: { publish: boolean },
) {
  const payload = {
    title: opening.title.trim(),
    summary: (opening.summary || "").trim().slice(0, 220) || null,
    body: vacancyBody(opening),
    location: (opening.campus || "").trim() || null,
    department: (opening.department_name || "").trim() || null,
    employment_type: vacancyEmploymentLabel(opening.employment_type),
    positions: Math.min(99, Math.max(1, Math.round(Number(opening.openings || 1)))),
    salary: (opening.salary || "").trim() || null,
    start_date: opening.start_date || null,
    apply_email: (opening.apply_email || "").trim() || null,
    closes_on: opening.closes_on || null,
    published: options.publish,
  };

  if (opening.vacancy_id) {
    const { data, error } = await supabase.from("vacancies").update(payload).eq("id", opening.vacancy_id).select("id, published").single();
    if (error) return { error: error.message };
    refreshSite();
    return { vacancyId: String(data.id), published: Boolean(data.published) };
  }

  const { data, error } = await supabase.from("vacancies").insert(payload).select("id, published").single();
  if (error) return { error: error.message };
  const vacancyId = String(data.id);
  const { error: linkError } = await supabase
    .from("hr_job_openings")
    .update({ vacancy_id: vacancyId, updated_at: new Date().toISOString() })
    .eq("id", opening.id);
  if (linkError) return { error: linkError.message };
  refreshSite();
  return { vacancyId, published: Boolean(data.published) };
}

export async function setOpeningVacancyPublished(supabase: SupabaseClient, vacancyId: string, published: boolean) {
  const { error } = await supabase.from("vacancies").update({ published }).eq("id", vacancyId);
  if (error) return { error: error.message };
  refreshSite();
  return { ok: true as const };
}

export type InboundApplication = {
  id: string;
  vacancy_id: string | null;
  vacancy_title: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  status: string;
  created_at: string;
  cover_letter?: string | null;
  qualification?: string | null;
  experience?: string | null;
  campus?: string | null;
};

/** Insert an HR candidate from a careers application (idempotent on job_application_id). */
export async function importApplicationAsCandidate(
  supabase: SupabaseClient,
  input: {
    openingId: string;
    application: InboundApplication;
    stage?: string;
  },
) {
  const notes = [
    "Imported from online careers application.",
    input.application.qualification ? `Qualification: ${input.application.qualification}.` : "",
    input.application.experience ? `Experience: ${input.application.experience}.` : "",
    input.application.campus ? `Preferred campus: ${input.application.campus}.` : "",
    input.application.cover_letter ? `Cover letter: ${input.application.cover_letter.slice(0, 400)}` : "",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 800);

  const { data, error } = await supabase
    .from("hr_candidates")
    .upsert(
      {
        opening_id: input.openingId,
        full_name: input.application.full_name,
        email: input.application.email || "",
        phone: input.application.phone || "",
        stage: input.stage || "applied",
        notes,
        job_application_id: input.application.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "job_application_id", ignoreDuplicates: false },
    )
    .select("id")
    .maybeSingle();

  if (error) {
    // Older PostgREST may not support partial unique onConflict; fall back to insert-or-skip.
    if (/no unique|on conflict/i.test(error.message)) {
      const existing = await supabase
        .from("hr_candidates")
        .select("id")
        .eq("job_application_id", input.application.id)
        .maybeSingle();
      if (existing.data?.id) return { candidateId: existing.data.id, existed: true };
      const inserted = await supabase
        .from("hr_candidates")
        .insert({
          opening_id: input.openingId,
          full_name: input.application.full_name,
          email: input.application.email || "",
          phone: input.application.phone || "",
          stage: input.stage || "applied",
          notes,
          job_application_id: input.application.id,
        })
        .select("id")
        .single();
      if (inserted.error) {
        if (inserted.error.code === "23505") {
          const again = await supabase
            .from("hr_candidates")
            .select("id")
            .eq("job_application_id", input.application.id)
            .maybeSingle();
          if (again.data?.id) return { candidateId: again.data.id, existed: true };
        }
        return { error: inserted.error.message };
      }
      return { candidateId: inserted.data.id, existed: false };
    }
    if (error.code === "23505") {
      const existing = await supabase
        .from("hr_candidates")
        .select("id")
        .eq("job_application_id", input.application.id)
        .maybeSingle();
      if (existing.data?.id) return { candidateId: existing.data.id, existed: true };
    }
    return { error: error.message };
  }

  return { candidateId: data?.id || null, existed: false };
}

/** After a public apply, drop the applicant into the linked HR opening pipeline. */
export async function autoImportJobApplicationToHr(
  supabase: SupabaseClient,
  application: {
    id: string;
    vacancy_id: string | null;
    vacancy_title: string | null;
    full_name: string;
    email: string;
    phone: string | null;
    status?: string;
    created_at?: string;
    cover_letter?: string | null;
    qualification?: string | null;
    experience?: string | null;
    campus?: string | null;
  },
) {
  if (!application.vacancy_id) return { imported: false as const, reason: "no-vacancy" as const };
  const { data: opening } = await supabase
    .from("hr_job_openings")
    .select("id, status")
    .eq("vacancy_id", application.vacancy_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!opening?.id) return { imported: false as const, reason: "no-opening" as const };

  const result = await importApplicationAsCandidate(supabase, {
    openingId: opening.id,
    application: {
      id: application.id,
      vacancy_id: application.vacancy_id,
      vacancy_title: application.vacancy_title,
      full_name: application.full_name,
      email: application.email,
      phone: application.phone,
      status: application.status || "new",
      created_at: application.created_at || new Date().toISOString(),
      cover_letter: application.cover_letter,
      qualification: application.qualification,
      experience: application.experience,
      campus: application.campus,
    },
  });
  if ("error" in result && result.error) return { imported: false as const, reason: "error" as const, error: result.error };
  return { imported: true as const, openingId: opening.id, candidateId: result.candidateId, existed: result.existed };
}
