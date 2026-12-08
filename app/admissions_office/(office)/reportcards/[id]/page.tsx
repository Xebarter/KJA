import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/PageHeader";
import { PrintReportCardButton } from "@/components/academics/PrintReportCardButton";
import {
  formatScore,
  ordinal,
  ReportSheet,
  reportPortraitFromBytes,
} from "@/components/academics/ReportSheet";
import { LoadErrorNotice, OfficeNotice } from "@/components/office/ui";
import { classLabel, classSection, streamQuery } from "@/lib/academics";
import { OFFICE_BASE, requireOffice } from "@/lib/office";
import { loadReportCardPhotos, loadReportCardsByIds } from "@/lib/report-cards-pdf";
import { isUuid } from "@/lib/students";
import { serviceClient } from "@/lib/supabase/service";
import { supabaseConfigured } from "@/lib/supabase/server";

export const metadata = { title: "Report card" };
export const dynamic = "force-dynamic";

type Mate = {
  id: string;
  student_id: string;
  students: { full_name?: string | null } | { full_name?: string | null }[] | null;
};

function statusLabel(status: string) {
  if (status === "published") return "Published";
  if (status === "approved") return "Approved";
  return "Draft";
}

function mateName(row: Mate) {
  const student = Array.isArray(row.students) ? row.students[0] : row.students;
  return student?.full_name || "Pupil";
}

export default async function AdmissionsReportCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  if (!supabaseConfigured()) {
    return (
      <OfficeNotice title="Report card" heading="Connect Supabase">
        <p>
          Add your Supabase keys to <code>.env.local</code>.
        </p>
      </OfficeNotice>
    );
  }

  const auth = await requireOffice("reportcards");
  if ("error" in auth) {
    return (
      <OfficeNotice title="Report card" icon="fa-lock" heading="Not available">
        <p>{auth.error}</p>
      </OfficeNotice>
    );
  }

  const db = serviceClient() ?? auth.supabase;

  // One packed load for the sheet, then mates + photo in parallel — avoid a second full card fetch.
  let sheet: Awaited<ReturnType<typeof loadReportCardsByIds>>[number];
  let mates: Mate[];
  let photos: Map<string, Uint8Array>;
  try {
    const cards = await loadReportCardsByIds(db, { cardIds: [id] });
    const loaded = cards[0];
    if (!loaded) notFound();
    if (auth.campuses.length && loaded.campus && !auth.campuses.includes(loaded.campus as (typeof auth.campuses)[number])) {
      return (
        <OfficeNotice title="Report card" icon="fa-lock" heading="Not available">
          <p>You can only open report cards for an assigned campus.</p>
        </OfficeNotice>
      );
    }
    sheet = loaded;
    const termId = String(sheet.term_id || "");
    const [matesQuery, photoMap] = await Promise.all([
      sheet.class_code && termId
        ? db
            .from("report_cards")
            .select("id, student_id, students(full_name)")
            .eq("term_id", termId)
            .eq("class_code", sheet.class_code)
            .eq("stream", sheet.stream || "")
        : Promise.resolve({ data: [] as Mate[], error: null }),
      loadReportCardPhotos([sheet]),
    ]);
    if (matesQuery.error) {
      return <LoadErrorNotice title="Report card" message={matesQuery.error.message} fallbackHeading="Could not open this report card" />;
    }
    mates = (matesQuery.data || []) as Mate[];
    photos = photoMap;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Couldn't open this report card.";
    return <LoadErrorNotice title="Report card" message={message} fallbackHeading="Could not open this report card" />;
  }

  const nursery = classSection(sheet.class_code) === "nursery";
  const portrait = reportPortraitFromBytes(photos.get(id), sheet.pupil_name);
  const ordered = mates
    .map((row) => ({ id: String(row.id), name: mateName(row) }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
  const index = ordered.findIndex((row) => row.id === id);
  const previous = index > 0 ? ordered[index - 1] : null;
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null;
  const place = classLabel(sheet.class_code, sheet.stream);
  const backParams = new URLSearchParams({
    class: String(sheet.class_code || ""),
    stream: streamQuery(sheet.stream || ""),
    term: String(sheet.term_id || ""),
  });
  if (sheet.campus) backParams.set("classCampus", String(sheet.campus));
  const back = `${OFFICE_BASE}/reportcards?${backParams.toString()}`;
  const present = sheet.days_present ?? 0;
  const openedDays = sheet.days_opened ?? 0;
  const attendance = openedDays ? `${Math.round((present / openedDays) * 100)}%` : "-";
  const termLabel = sheet.term_label || "Term";
  const pdfHref = `${OFFICE_BASE}/reportcards/${id}/pdf`;

  return (
    <div className="app-page ofc-page rpt-page rpt-detail rpt-preview-page">
      <PageHeader
        kicker="Admissions"
        icon="fa-file-lines"
        title={sheet.pupil_name}
        description={
          <>
            {termLabel} · {place}
            {sheet.student_number ? <> · {sheet.student_number}</> : null}
            {ordered.length > 1 && index >= 0 ? (
              <>
                {" "}
                · <strong>{index + 1}</strong> of {ordered.length}
              </>
            ) : null}
            {" · "}
            <strong>{statusLabel(sheet.status)}</strong>
          </>
        }
        actions={
          <>
            <Link className="admin-hero-btn" href={back} prefetch>
              <i className="fa-solid fa-arrow-left" aria-hidden="true" /> Back to class
            </Link>
            {previous ? (
              <Link
                className="admin-hero-btn"
                href={`${OFFICE_BASE}/reportcards/${previous.id}`}
                prefetch
                aria-label={`Previous report, ${previous.name}`}
                title={previous.name}
              >
                <i className="fa-solid fa-chevron-left" aria-hidden="true" /> Previous
              </Link>
            ) : null}
            {next ? (
              <Link
                className="admin-hero-btn"
                href={`${OFFICE_BASE}/reportcards/${next.id}`}
                prefetch
                aria-label={`Next report, ${next.name}`}
                title={next.name}
              >
                Next <i className="fa-solid fa-chevron-right" aria-hidden="true" />
              </Link>
            ) : null}
            <PrintReportCardButton
              href={pdfHref}
              label="Print / PDF"
              pupilName={sheet.pupil_name}
              subtitle={[place, termLabel].filter(Boolean).join(" · ")}
            />
          </>
        }
      />
      <section className="rpt-strip" aria-label={`${sheet.pupil_name} summary`}>
        <div className={nursery ? "is-word" : sheet.overall_score !== null && sheet.overall_score >= 75 ? "is-ok" : ""}>
          <span className="rpt-stat-icon" aria-hidden="true">
            <i className="fa-solid fa-chart-simple" />
          </span>
          <span className="rpt-stat-copy">
            <span>{nursery ? "Overall" : "Average"}</span>
            <strong>{formatScore(sheet.overall_score, nursery)}</strong>
            <small>{sheet.lines.length ? `${sheet.lines.length} subjects` : place}</small>
          </span>
        </div>
        <div>
          <span className="rpt-stat-icon" aria-hidden="true">
            <i className="fa-solid fa-ranking-star" />
          </span>
          <span className="rpt-stat-copy">
            <span>Position</span>
            <strong>{sheet.overall_position ? ordinal(sheet.overall_position) : "-"}</strong>
            <small>{place}</small>
          </span>
        </div>
        {nursery ? (
          <div className={openedDays && present / openedDays >= 0.9 ? "is-ok" : openedDays && present / openedDays < 0.75 ? "is-warn" : ""}>
            <span className="rpt-stat-icon" aria-hidden="true">
              <i className="fa-solid fa-calendar-check" />
            </span>
            <span className="rpt-stat-copy">
              <span>Attendance</span>
              <strong>{attendance}</strong>
              <small>{openedDays ? `${present} of ${openedDays} days` : "Not recorded"}</small>
            </span>
          </div>
        ) : null}
        <div className={`is-word${sheet.conduct === "Excellent" ? " is-ok" : sheet.conduct === "Needs support" ? " is-warn" : ""}`}>
          <span className="rpt-stat-icon" aria-hidden="true">
            <i className="fa-solid fa-award" />
          </span>
          <span className="rpt-stat-copy">
            <span>Conduct</span>
            <strong>{sheet.conduct || "Not set"}</strong>
            <small>{sheet.conduct ? "This term" : "Set by academics"}</small>
          </span>
        </div>
      </section>
      <ReportSheet card={sheet} nursery={nursery} portrait={portrait} />
    </div>
  );
}
