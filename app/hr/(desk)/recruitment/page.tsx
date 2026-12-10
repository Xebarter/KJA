import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { RecruitmentDesk } from "@/components/hr/RecruitmentDesk";
import { schemaHint, type CandidateStage, type OpeningStatus } from "@/lib/hr";
import { requireHr } from "@/lib/hr-access";

export const metadata = { title: "Recruitment" };

export default async function HrRecruitmentPage() {
  const auth = await requireHr("recruitment");
  if ("error" in auth) return null;

  const [openingsPack, candidatesPack, departmentsPack, vacanciesPack] = await Promise.all([
    auth.supabase
      .from("hr_job_openings")
      .select(
        "id, number, title, status, openings, campus, closes_on, vacancy_id, summary, body, salary, start_date, apply_email, employment_type, department_id, hr_departments(name)",
      )
      .order("created_at", { ascending: false }),
    auth.supabase
      .from("hr_candidates")
      .select("id, full_name, email, phone, stage, opening_id, notes, job_application_id, hr_job_openings(title, number)")
      .order("updated_at", { ascending: false }),
    auth.supabase.from("hr_departments").select("id, name").eq("active", true).order("sort_order"),
    auth.supabase.from("vacancies").select("id, title, published, closes_on").order("updated_at", { ascending: false }).limit(80),
  ]);

  const hint = schemaHint(openingsPack.error?.message || candidatesPack.error?.message);
  const vacancyMeta = new Map((vacanciesPack.data || []).map((row) => [row.id, row]));

  const openings = (openingsPack.data || []).map((row) => {
    const dept = Array.isArray(row.hr_departments) ? row.hr_departments[0] : row.hr_departments;
    const vacancy = row.vacancy_id ? vacancyMeta.get(row.vacancy_id) : null;
    return {
      id: row.id,
      number: row.number,
      title: row.title,
      status: row.status as OpeningStatus,
      openings: Number(row.openings || 1),
      campus: row.campus || "",
      closes_on: row.closes_on,
      department: (dept as { name?: string } | null)?.name || null,
      department_id: row.department_id || null,
      vacancy_id: row.vacancy_id || null,
      vacancy_published: vacancy ? vacancy.published !== false : false,
      summary: row.summary || "",
      body: row.body || "",
      salary: row.salary || "",
      start_date: row.start_date || null,
      apply_email: row.apply_email || "",
      employment_type: row.employment_type || "full_time",
    };
  });

  const candidates = (candidatesPack.data || []).map((row) => {
    const opening = Array.isArray(row.hr_job_openings) ? row.hr_job_openings[0] : row.hr_job_openings;
    return {
      id: row.id,
      full_name: row.full_name,
      email: row.email || "",
      phone: row.phone || "",
      stage: row.stage as CandidateStage,
      opening_id: row.opening_id,
      notes: row.notes || "",
      opening_title: (opening as { title?: string } | null)?.title || null,
      opening_number: (opening as { number?: string } | null)?.number || null,
      job_application_id: row.job_application_id || null,
    };
  });

  const vacancyIds = openings.map((row) => row.vacancy_id).filter(Boolean) as string[];
  const linkedAppIds = new Set(candidates.map((row) => row.job_application_id).filter(Boolean) as string[]);

  let inbound: {
    id: string;
    vacancy_id: string | null;
    vacancy_title: string | null;
    full_name: string;
    email: string;
    phone: string | null;
    status: string;
    created_at: string;
    opening_id: string | null;
    opening_title: string | null;
    document_count: number;
  }[] = [];

  if (vacancyIds.length) {
    const { data: apps } = await auth.supabase
      .from("job_applications")
      .select("id, vacancy_id, vacancy_title, full_name, email, phone, status, created_at, documents")
      .in("vacancy_id", vacancyIds)
      .order("created_at", { ascending: false })
      .limit(100);
    const openingByVacancy = new Map(
      openings.filter((row) => row.vacancy_id).map((row) => [row.vacancy_id as string, row]),
    );
    inbound = (apps || [])
      .filter((app) => !linkedAppIds.has(app.id))
      .map((app) => {
        const opening = app.vacancy_id ? openingByVacancy.get(app.vacancy_id) : null;
        const docs = Array.isArray(app.documents) ? app.documents : [];
        return {
          id: app.id,
          vacancy_id: app.vacancy_id,
          vacancy_title: app.vacancy_title,
          full_name: app.full_name,
          email: app.email,
          phone: app.phone,
          status: app.status,
          created_at: app.created_at,
          opening_id: opening?.id || null,
          opening_title: opening?.title || null,
          document_count: docs.length,
        };
      });
  }

  const openCount = openings.filter((row) => row.status === "open").length;
  const liveCount = openings.filter((row) => row.vacancy_id && row.vacancy_published).length;
  const interviews = candidates.filter((row) => row.stage === "interview").length;
  const offers = candidates.filter((row) => row.stage === "offer").length;

  return (
    <div className="app-page ofc-page hr-page hr-recruit-page">
      <PageHeader
        kicker="Talent"
        icon="fa-user-plus"
        title="Recruitment"
        description="Write full job adverts, publish to /vacancies, and review online applications with CVs."
        actions={
          <Link className="admin-hero-btn" href="/vacancies" target="_blank" rel="noreferrer">
            View careers page
          </Link>
        }
      />

      {hint ? (
        <div className="hr-notice">
          <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
          <div>
            <h2>Database not ready</h2>
            <p>
              {hint} Also run supabase/0101_hr_careers_bridge.sql and supabase/0109_hr_recruitment_careers.sql for
              careers access.
            </p>
          </div>
        </div>
      ) : null}

      <div className="hr-kpis">
        <div className="hr-kpi">
          <span>Open roles</span>
          <strong>{openCount}</strong>
          <em>{liveCount} live on careers</em>
        </div>
        <div className="hr-kpi">
          <span>Online inbox</span>
          <strong>{inbound.length}</strong>
          <em>Awaiting import / auto-link</em>
        </div>
        <div className="hr-kpi">
          <span>Interviews</span>
          <strong>{interviews}</strong>
          <em>Active interview stage</em>
        </div>
        <div className="hr-kpi">
          <span>Offers</span>
          <strong>{offers}</strong>
          <em>Awaiting decision</em>
        </div>
      </div>

      <RecruitmentDesk
        openings={openings}
        candidates={candidates}
        inbound={inbound}
        departments={departmentsPack.data || []}
        vacancies={(vacanciesPack.data || []).map((row) => ({
          id: row.id,
          title: row.title,
          published: row.published !== false,
        }))}
      />
    </div>
  );
}
