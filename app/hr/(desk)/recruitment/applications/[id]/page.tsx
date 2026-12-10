import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/PageHeader";
import { ActionForm } from "@/components/hr/ActionForm";
import { ApplicationScreenAssist } from "@/components/hr/ApplicationScreenAssist";
import { importOnlineApplications } from "@/app/hr/(desk)/actions";
import { formatDate, formatDateTime, whatsappLink } from "@/lib/applications";
import {
  fileIcon,
  fileSize,
  jobReference,
  roleTitle,
  stageInfo,
  toJobApplication,
} from "@/lib/job-applications";
import { interviewLabel, signDocuments } from "@/lib/job-applications-server";
import { requireHr } from "@/lib/hr-access";
import { HR_BASE } from "@/lib/hr-nav";
import { plainText } from "@/lib/newsroom";
import "@/app/admin/vacancies.css";

export const metadata = { title: "Job application" };

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="app-detail">
      <dt>{label}</dt>
      <dd>{children || <span className="app-muted">Not given</span>}</dd>
    </div>
  );
}

export default async function HrRecruitmentApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const auth = await requireHr("recruitment");
  if ("error" in auth) return null;

  const { data } = await auth.supabase.from("job_applications").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();

  const app = toJobApplication(data as Record<string, unknown>);
  if (!app.read) {
    await auth.supabase.from("job_applications").update({ read: true }).eq("id", id);
  }

  const [{ data: opening }, documents, { data: candidate }] = await Promise.all([
    app.vacancy_id
      ? auth.supabase
          .from("hr_job_openings")
          .select("id, title, number, summary, body")
          .eq("vacancy_id", app.vacancy_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    signDocuments(auth.supabase, app.documents),
    auth.supabase.from("hr_candidates").select("id, stage").eq("job_application_id", id).maybeSingle(),
  ]);

  const role = roleTitle(app);
  const info = stageInfo(app.status);
  const phone = app.phone.replace(/\s/g, "");
  const whatsapp = whatsappLink(app.phone);
  const interview = interviewLabel(app.interview_at);
  const cv = documents.find((doc) => doc.kind === "cv");
  const inPipeline = Boolean(candidate?.id);

  return (
    <div className="app-page ofc-page hr-page ja-detail">
      <PageHeader
        kicker={jobReference(app.id)}
        icon="fa-file-user"
        title={app.full_name}
        description={`Applied for ${role} · ${formatDateTime(app.created_at)}`}
        actions={
          <Link className="admin-hero-btn" href={`${HR_BASE}/recruitment`}>
            Back to recruitment
          </Link>
        }
      />

      <div className="hr-kpis">
        <div className="hr-kpi">
          <span>Status</span>
          <strong style={{ fontSize: "1.05rem" }}>{info.label}</strong>
          <em>{inPipeline ? `In pipeline · ${candidate?.stage}` : "Not yet in HR pipeline"}</em>
        </div>
        <div className="hr-kpi">
          <span>Documents</span>
          <strong>{documents.length}</strong>
          <em>{cv ? "CV attached" : "No CV found"}</em>
        </div>
        <div className="hr-kpi">
          <span>Contact</span>
          <strong style={{ fontSize: "1rem" }}>{app.email || app.phone || "—"}</strong>
          <em>{app.phone && app.email ? app.phone : "Primary contact"}</em>
        </div>
        <div className="hr-kpi">
          <span>Role</span>
          <strong style={{ fontSize: "1rem" }}>{opening?.title || role}</strong>
          <em>{opening?.number || (app.vacancy_id ? "Linked vacancy" : "General apply")}</em>
        </div>
      </div>

      <div className="hr-inline-actions" style={{ marginBottom: "0.85rem" }}>
        {phone ? (
          <a className="hr-btn is-ghost is-compact" href={`tel:${phone}`}>
            Call
          </a>
        ) : null}
        {whatsapp ? (
          <a className="hr-btn is-ghost is-compact" href={whatsapp} target="_blank" rel="noreferrer">
            WhatsApp
          </a>
        ) : null}
        <a
          className="hr-btn is-soft is-compact"
          href={`mailto:${app.email}?subject=${encodeURIComponent(`Your application for ${role} – Kampala Junior Academy`)}`}
        >
          Email
        </a>
        {!inPipeline && opening?.id ? (
          <ActionForm action={importOnlineApplications}>
            <input type="hidden" name="application_id" value={app.id} />
            <input type="hidden" name="opening_id" value={opening.id} />
            <button type="submit" className="hr-btn is-gold is-compact">
              Import to pipeline
            </button>
          </ActionForm>
        ) : null}
        {app.vacancy_id ? (
          <Link className="hr-btn is-ghost is-compact" href={`/vacancies/${app.vacancy_id}`} target="_blank">
            Public listing
          </Link>
        ) : null}
      </div>

      <div className="hr-split">
        <div style={{ display: "grid", gap: "0.85rem" }}>
          <ApplicationScreenAssist
            roleTitle={opening?.title || role}
            roleSummary={opening?.summary || undefined}
            roleBodyExcerpt={opening?.body ? plainText(opening.body).slice(0, 4000) : undefined}
            applicantName={app.full_name}
            qualification={app.qualification || undefined}
            experience={app.experience || undefined}
            campus={app.campus || undefined}
            coverLetter={app.cover_letter || undefined}
            currentPosition={app.current_position || undefined}
            openingId={opening?.id || null}
            jobApplicationId={app.id}
            email={app.email}
            phone={app.phone}
            inPipeline={inPipeline}
            currentStage={candidate?.stage || null}
          />

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Application</h2>
                <p>Profile and screening details</p>
              </div>
            </header>
            <div className="hr-panel-body">
              <dl className="app-details">
                <Detail label="Role">{role}</Detail>
                <Detail label="Preferred campus">{app.campus || "Any campus"}</Detail>
                <Detail label="Highest qualification">{app.qualification}</Detail>
                <Detail label="Experience">{app.experience}</Detail>
                <Detail label="Current or recent role">{app.current_position}</Detail>
                <Detail label="Available to start">{app.available_from ? formatDate(app.available_from) : null}</Detail>
                <Detail label="Email">
                  <a href={`mailto:${app.email}`}>{app.email}</a>
                </Detail>
                <Detail label="Phone">{app.phone ? <a href={`tel:${phone}`}>{app.phone}</a> : null}</Detail>
                <Detail label="Lives in">{app.location}</Detail>
                <Detail label="Interview">{interview || null}</Detail>
              </dl>
            </div>
          </section>

          <section className="hr-panel">
            <header className="hr-panel-head">
              <div>
                <h2>Why they&apos;re a good fit</h2>
                <p>Cover letter from the careers form</p>
              </div>
            </header>
            <div className="hr-panel-body">
              {app.cover_letter ? (
                <div className="app-message ja-letter">
                  <p>{app.cover_letter}</p>
                </div>
              ) : (
                <div className="hr-empty">
                  <p>No cover note.</p>
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="hr-panel">
          <header className="hr-panel-head">
            <div>
              <h2>Documents</h2>
              <p>CV and supporting files from online apply</p>
            </div>
          </header>
          <div className="hr-panel-body">
            {documents.length ? (
              <ul className="ja-docs">
                {documents.map((doc) => (
                  <li key={doc.path} className={doc.kind === "cv" ? "is-cv" : ""}>
                    <i className={`fa-solid ${fileIcon(doc.type)} ja-doc-icon`} aria-hidden="true" />
                    <span className="ja-doc-text">
                      <strong title={doc.name}>{doc.name}</strong>
                      <small>
                        {doc.kind === "cv" ? "CV" : "Supporting document"} · {fileSize(doc.size)}
                      </small>
                    </span>
                    {doc.view ? (
                      <a className="hr-btn is-ghost is-compact" href={doc.view} target="_blank" rel="noreferrer">
                        Open
                      </a>
                    ) : null}
                    {doc.download ? (
                      <a className="hr-btn is-navy is-compact" href={doc.download}>
                        Download
                      </a>
                    ) : (
                      <span className="hr-muted">Unavailable</span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="hr-empty">
                <p>No documents were attached.</p>
              </div>
            )}
            {cv?.view && cv.type === "application/pdf" ? (
              <details className="ja-preview" open style={{ marginTop: "0.85rem" }}>
                <summary>
                  <i className="fa-solid fa-file-pdf" aria-hidden="true" /> CV preview
                </summary>
                <iframe src={`${cv.view}#view=FitH`} title={`CV of ${app.full_name}`} loading="lazy" />
              </details>
            ) : null}
            {cv?.view && cv.type.startsWith("image/") ? (
              <details className="ja-preview" open style={{ marginTop: "0.85rem" }}>
                <summary>
                  <i className="fa-solid fa-image" aria-hidden="true" /> CV image
                </summary>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={cv.view} alt={`CV of ${app.full_name}`} style={{ maxWidth: "100%", borderRadius: 12 }} />
              </details>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
