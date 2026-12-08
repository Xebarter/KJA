import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { StudentFinder, StudentTable, type RegisterRow } from "@/components/office/StudentRegister";
import { Empty, LoadErrorNotice, OfficeNotice, Pager } from "@/components/office/ui";
import { requireOffice } from "@/lib/office";
import { studentPhotoUrl } from "@/lib/student-photos";
import {
  OFFICE,
  STREAMS,
  className,
  exactCount,
  isFormerStatus,
  loadFormerStatusCounts,
  parseStudentFilters,
  studentFilterHref,
  studentStatusInfo,
  studentsQuery,
  type StudentFilters,
} from "@/lib/students";
import { createClient, supabaseConfigured } from "@/lib/supabase/server";

export const metadata = { title: "Archived students" };
export const dynamic = "force-dynamic";

const BASE = `${OFFICE}/students/archived`;
const COLUMNS = "id, student_number, full_name, preferred_name, sex, age, date_of_birth, class_code, stream, house, campus, status, left_on, left_reason, staff_child, medical_notes, needs_review, family_id, family_code, father_name, father_phone, mother_name, mother_phone, siblings, photo_path";
/** Live search skips the per-row siblings subquery — the slowest column in student_directory. */
const SEARCH_COLUMNS = COLUMNS.replace(", siblings", "");

type Tile = {
  key: string;
  label: string;
  icon: string;
  tone: string;
  count: number;
  note: string;
  on: boolean;
  href: string;
};

export default async function ArchivedStudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  if (!supabase || !supabaseConfigured()) {
    return (
      <OfficeNotice title="Archived students" heading="Connect Supabase">
        <p>
          Add your Supabase keys to <code>.env.local</code>.
        </p>
      </OfficeNotice>
    );
  }
  const auth = await requireOffice();
  if ("error" in auth) {
    return (
      <OfficeNotice title="Archived students" icon="fa-lock" heading="Not available">
        <p>{auth.error}</p>
      </OfficeNotice>
    );
  }

  const parsedFilters = parseStudentFilters(await searchParams, { status: "former", sort: "left" });
  const statusAllowed =
    parsedFilters.status === "former" ||
    parsedFilters.status === "all" ||
    isFormerStatus(parsedFilters.status);
  const withStatus = statusAllowed ? parsedFilters : { ...parsedFilters, status: "former" };
  const filters =
    !withStatus.campus || auth.campuses.some((campus) => campus === withStatus.campus)
      ? withStatus
      : { ...withStatus, campus: "" };

  const from = (filters.page - 1) * filters.size;
  const campusScope = { campuses: auth.campuses };
  const tileScope = {
    section: filters.section,
    class: filters.class,
    stream: filters.stream,
    house: filters.house,
    campus: filters.campus,
    campuses: auth.campuses,
  };

  const searching = Boolean(filters.q.trim());
  const listColumns = searching ? SEARCH_COLUMNS : COLUMNS;
  const [{ data, count, error }, formerCounts] = await Promise.all([
    studentsQuery(supabase, filters, listColumns, {
      count: searching ? "estimated" : "exact",
      ...campusScope,
    }).range(from, from + filters.size - 1),
    loadFormerStatusCounts(supabase, tileScope),
  ]);

  if (error) {
    if (/photo_path/.test(error.message)) {
      const fallback = await studentsQuery(
        supabase,
        filters,
        listColumns.replace(", photo_path", ""),
        { count: searching ? "estimated" : "exact", ...campusScope },
      ).range(from, from + filters.size - 1);
      if (fallback.error) {
        return (
          <LoadErrorNotice
            title="Archived students"
            message={fallback.error.message}
            fallbackHeading="Archived students could not be loaded"
          />
        );
      }
      return renderArchived({
        filters,
        from,
        rows: (fallback.data || []) as unknown as RegisterRow[],
        total: exactCount(fallback.count),
        formerCounts,
        campuses: auth.campuses,
      });
    }
    return (
      <LoadErrorNotice
        title="Archived students"
        message={error.message}
        fallbackHeading="Archived students could not be loaded"
      />
    );
  }

  return renderArchived({
    filters,
    from,
    rows: (data || []) as unknown as RegisterRow[],
    total: exactCount(count),
    formerCounts,
    campuses: auth.campuses,
  });
}

function renderArchived({
  filters,
  from,
  rows,
  total,
  formerCounts,
  campuses,
}: {
  filters: StudentFilters;
  from: number;
  rows: RegisterRow[];
  total: number;
  formerCounts: Awaited<ReturnType<typeof loadFormerStatusCounts>>;
  campuses: string[];
}) {
  for (const row of rows) {
    row.siblings = Number(row.siblings || 0);
    row.photo_url = studentPhotoUrl(row.id, row.photo_path ?? null);
  }
  const pages = Math.max(1, Math.ceil(total / filters.size));
  const streams = [
    ...new Set([
      ...STREAMS,
      ...rows.map((row) => row.stream).filter((stream): stream is string => Boolean(stream)),
    ]),
  ];
  const exportHref = studentFilterHref(filters, { page: 1 }, `${OFFICE}/students/export`);
  const sheetHref = studentFilterHref(filters, { page: 1 }, `${OFFICE}/students/sheet`);
  const returnHref = studentFilterHref(filters, { page: filters.page }, BASE);

  const outcomeLabel =
    filters.status === "former" || filters.status === "all"
      ? "archived"
      : studentStatusInfo(filters.status).label.toLowerCase();
  const noun = (n: number) => `${outcomeLabel} student${n === 1 ? "" : "s"}`;
  const scope = [
    filters.class
      ? `last in ${className(filters.class)}${filters.stream ? `, stream ${filters.stream}` : ""}`
      : filters.stream
        ? `last in stream ${filters.stream}`
        : "",
    filters.campus ? `at ${filters.campus}` : "",
    !filters.class && filters.section ? `in the ${filters.section} section` : "",
    filters.house ? (filters.house === "none" ? "without a house" : `in ${filters.house} house`) : "",
    filters.sex === "M" ? "boys only" : filters.sex === "F" ? "girls only" : "",
    filters.q ? `matching “${filters.q}”` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const tiles: Tile[] = [
    {
      key: "all",
      label: "All archived",
      icon: "fa-box-archive",
      tone: "navy",
      count: formerCounts.total,
      note: "Every former pupil on file",
      on: filters.status === "former",
      href: studentFilterHref(filters, { status: "former" }, BASE),
    },
    {
      key: "graduated",
      label: "Graduated",
      icon: "fa-graduation-cap",
      tone: "gold",
      count: formerCounts.graduated,
      note: formerCounts.graduated ? "Completed Primary Seven" : "None on file",
      on: filters.status === "graduated",
      href: studentFilterHref(filters, { status: "graduated" }, BASE),
    },
    {
      key: "transferred",
      label: "Transferred",
      icon: "fa-right-left",
      tone: "boy",
      count: formerCounts.transferred,
      note: formerCounts.transferred ? "Moved to another school" : "None on file",
      on: filters.status === "transferred",
      href: studentFilterHref(filters, { status: "transferred" }, BASE),
    },
    {
      key: "withdrawn",
      label: "Withdrawn",
      icon: "fa-door-open",
      tone: "warn",
      count: formerCounts.withdrawn,
      note: formerCounts.withdrawn ? "Withdrawn from KJA" : "None on file",
      on: filters.status === "withdrawn",
      href: studentFilterHref(filters, { status: "withdrawn" }, BASE),
    },
    {
      key: "left",
      label: "Left",
      icon: "fa-person-walking-arrow-right",
      tone: "med",
      count: formerCounts.left,
      note: formerCounts.left ? "Archived from the register" : "None on file",
      on: filters.status === "left",
      href: studentFilterHref(filters, { status: "left" }, BASE),
    },
  ];

  return (
    <div className="app-page ofc-page">
      <PageHeader
        kicker="Register"
        icon="fa-box-archive"
        title="Archived students"
        description="Former pupils kept on file after they left, transferred, withdrew or graduated. Open a record to review history or restore them to the active register."
        actions={
          <Link className="admin-hero-btn is-primary" href={`${OFFICE}/students`}>
            <i className="fa-solid fa-children" aria-hidden="true" /> Active register
          </Link>
        }
      />

      <nav className="ofc-reg-summary" aria-label="Archived students by outcome">
        {tiles.map((tile) => (
          <Link
            key={tile.key}
            href={tile.href}
            className={`ofc-reg-tile is-${tile.tone}${tile.on ? " is-on" : ""}`}
            aria-current={tile.on ? "true" : undefined}
            scroll={false}
          >
            <span className="ofc-reg-tile-icon" aria-hidden="true">
              <i className={`fa-solid ${tile.icon}`} />
            </span>
            <span className="ofc-reg-tile-body">
              <span className="ofc-reg-tile-label">{tile.label}</span>
              <strong>{tile.count.toLocaleString("en-GB")}</strong>
              <small>{tile.note}</small>
            </span>
          </Link>
        ))}
      </nav>

      <section className="admin-card ofc-register" aria-labelledby="archived-results">
        <StudentFinder
          filters={filters}
          streams={streams}
          campuses={campuses}
          basePath={BASE}
          variant="archived"
        />

        <header className="ofc-reg-results">
          <div>
            <h2 id="archived-results">
              {total.toLocaleString("en-GB")} {noun(total)}
            </h2>
            <p>{scope ? scope.charAt(0).toUpperCase() + scope.slice(1) : "Showing every former pupil"}</p>
          </div>
          {rows.length ? (
            <p className="ofc-reg-hint">
              <i className="fa-regular fa-square-check" aria-hidden="true" /> Tick students to update status or export several at once
            </p>
          ) : null}
        </header>

        {rows.length ? (
          <StudentTable
            rows={rows}
            exportHref={exportHref}
            sheetHref={sheetHref}
            returnHref={returnHref}
            variant="archived"
          />
        ) : (
          <Empty icon="fa-box-archive" title="No archived students found">
            {filters.q
              ? "Try a shorter search, or clear a filter above."
              : "No former pupils match these filters. Widen the status or remove a filter to see more."}
          </Empty>
        )}
        <Pager
          page={filters.page}
          pages={pages}
          total={total}
          from={from}
          size={filters.size}
          href={(page) => studentFilterHref(filters, { page }, BASE)}
        />
      </section>
    </div>
  );
}
