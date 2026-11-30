import { AssessmentsDesk, type PaperCard } from "@/components/academics/AssessmentsDesk";
import { SetAssessment } from "@/components/academics/SetAssessment";
import { UploadMarks } from "@/components/academics/UploadMarks";
import { PageHeader } from "@/components/admin/PageHeader";
import { CampusFilter } from "@/components/academics/CampusFilter";
import { AcademicsGate, Empty } from "@/components/academics/ui";
import { ACADEMICS_BASE, ASSESSMENT_KINDS, classGroupKey, classLabel, classOrder, classSection, groupPupils, kindLabel, mapSubject, loadCurrentTerm, streamOf, subjectFits } from "@/lib/academics";
import { openAcademics } from "@/lib/academics-access";
import { groupOf } from "@/lib/accounts-agg";
import { ensureOtherMarkbooks } from "@/lib/academics-other-papers";
import { loadRoll } from "@/lib/academics-roll";
import { nurseryDivision, type NurseryDivisionId } from "@/lib/nursery-dsba";
import { isCocurricularSubject } from "@/lib/subject-kind";
import { fetchAll } from "@/lib/students";
import { CAMPUS_OPTIONS, operationalCampus } from "@/lib/campuses";

export const metadata = { title: "Assessments" };

type PaperRow = {
  id: string;
  class_code: string;
  stream: string;
  subject_id: string;
  name: string;
  report_header?: string | null;
  kind: string;
  max_score: number | string;
  weight: number | string;
  held_on: string | null;
  status: string | null;
  campus: string | null;
};

const nf = (value: number) => value.toLocaleString("en-GB");

function shortDay(iso: string | null) {
  if (!iso) return "Date not set";
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, (month || 1) - 1, day || 1));
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export default async function AssessmentsPage({ searchParams }: { searchParams: Promise<{ campus?: string }> }) {
  const query = await searchParams;
  const opened = await openAcademics();
  if ("notice" in opened) return <AcademicsGate title="Assessments" state={opened} />;
  const { supabase, office, user, campuses } = opened.auth;
  const campusOptions = campuses.length ? campuses : CAMPUS_OPTIONS;
  const selectedCampus = campusOptions.includes(query.campus as (typeof CAMPUS_OPTIONS)[number])
    ? query.campus || null
    : null;
  const termPack = await loadCurrentTerm(supabase);
  if (termPack.error) return <AcademicsGate title="Assessments" state={{ notice: "schema", message: termPack.error }} />;
  const term = termPack.term;
  const loadPapers = async (termId: string) => {
    try {
      return await fetchAll<PaperRow>((from, to) =>
        supabase
          .from("assessments")
          .select("id, class_code, stream, subject_id, name, report_header, kind, max_score, weight, held_on, status, campus")
          .eq("term_id", termId)
          .order("held_on", { ascending: false })
          .order("id")
          .range(from, to),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      if (!/report_header|42703|schema cache/i.test(msg)) throw error;
      return fetchAll<PaperRow>((from, to) =>
        supabase
          .from("assessments")
          .select("id, class_code, stream, subject_id, name, kind, max_score, weight, held_on, status, campus")
          .eq("term_id", termId)
          .order("held_on", { ascending: false })
          .order("id")
          .range(from, to),
      );
    }
  };
  let papersLoadError: string | null = null;
  let rows: PaperRow[] = [];
  try {
    rows = term ? await loadPapers(term.id) : [];
  } catch (error) {
    papersLoadError = error instanceof Error ? error.message : "Assessments could not be loaded.";
  }
  const [subjectsQuery, pupils, enteredById, dsbaQuery, dsbaRatings, skillLinksQuery] = await Promise.all([
    supabase.from("subjects").select("*").eq("active", true).order("sort_order"),
    loadRoll(supabase, user.id, undefined, office ? campuses : undefined),
    term
      ? groupOf(supabase.from("assessment_scores").select("assessment_id, id.count(), assessments!inner(term_id)").eq("assessments.term_id", term.id), "assessment_id", "count")
      : Promise.resolve(new Map<string, number>()),
    term
      ? supabase
          .from("developmental_assessments")
          .select("id, class_code, stream, name, kind, held_on, status, campus")
          .eq("term_id", term.id)
          .order("held_on", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    term
      ? groupOf(
          supabase
            .from("skill_ratings")
            .select("assessment_id, id.count(), developmental_assessments!inner(term_id)")
            .eq("developmental_assessments.term_id", term.id)
            .or("progress_code_id.not.is.null,numeric_value.not.is.null"),
          "assessment_id",
          "count",
        ).then((map) => map ?? new Map<string, number>())
      : Promise.resolve(new Map<string, number>()),
    supabase
      .from("skill_division_links")
      .select("division_id, skill_id, developmental_skills!inner(active)"),
  ]);
  if (papersLoadError) return <AcademicsGate title="Assessments" state={{ notice: "schema", message: papersLoadError }} />;
  const subjects = ((subjectsQuery.data || []) as Record<string, unknown>[]).map(mapSubject);
  const otherCatalogue = subjects.filter((subject) => isCocurricularSubject(subject));

  let otherFillNote = "";
  if (office && term && rows.length && otherCatalogue.length) {
    try {
      const filled = await ensureOtherMarkbooks(supabase, term.id, user.id);
      if (filled.added > 0) {
        rows = await loadPapers(term.id);
        otherFillNote = `Added ${filled.added.toLocaleString("en-GB")} Other ${filled.added === 1 ? "markbook" : "markbooks"} so they appear in the workbook picker.`;
      }
    } catch {
      otherFillNote = "Other subjects could not be added to existing assessments automatically. Re-run Set assessment with the same name.";
    }
  }

  let counts = enteredById;
  // Prefer the aggregate above. If it fails, count by term - never `.in(all paper ids)`,
  // which blows the request URL once a sitting has many markbooks.
  if (!counts && term && rows.length) {
    try {
      const scoreRows = await fetchAll<{ assessment_id: string }>((from, to) =>
        supabase
          .from("assessment_scores")
          .select("assessment_id, assessments!inner(term_id)")
          .eq("assessments.term_id", term.id)
          .order("assessment_id")
          .range(from, to),
      );
      counts = new Map<string, number>();
      for (const score of scoreRows) counts.set(score.assessment_id, (counts.get(score.assessment_id) || 0) + 1);
    } catch {
      counts = new Map<string, number>();
    }
  }
  counts = counts ?? new Map<string, number>();
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  const groups = groupPupils(pupils).filter((group) => !selectedCampus || group.campus === selectedCampus);
  const rolls = new Map(groups.map((group) => [classGroupKey(group.campus, group.code, group.stream), group.pupils.length]));
  const primaryPapers: PaperCard[] = rows
    .filter((paper) => !selectedCampus || operationalCampus(paper.campus) === selectedCampus)
    .filter((paper) => classSection(paper.class_code) !== "nursery")
    .map((paper) => {
      const subject = subjectById.get(paper.subject_id);
      const subjectKind = subject?.kind === "cocurricular" ? ("cocurricular" as const) : ("core" as const);
      const campus = operationalCampus(paper.campus);
      return {
        id: paper.id,
        href: `${ACADEMICS_BASE}/assessments/${paper.id}`,
        name: paper.name,
        reportHeader: typeof paper.report_header === "string" && paper.report_header.trim() ? paper.report_header.trim() : null,
        subject: subject?.name || "Subject",
        classLabel: classLabel(paper.class_code, paper.stream, campus),
        campus,
        classOrder: classOrder(paper.class_code) ?? 99,
        stream: streamOf(paper.stream),
        kind: paper.kind,
        kindLabel: kindLabel(paper.kind),
        classCode: paper.class_code,
        status: paper.status === "approved" ? "approved" : paper.status === "submitted" ? "submitted" : "open",
        weight: Number(paper.weight) || 0,
        maxScore: Number(paper.max_score) || 100,
        heldOn: shortDay(paper.held_on),
        heldOnIso: paper.held_on || "",
        entered: counts.get(paper.id) || 0,
        roll: rolls.get(classGroupKey(campus, paper.class_code, paper.stream)) ?? 0,
        nursery: false,
        subjectOrder: subject?.sort_order ?? 0,
        subjectKind,
        skillCount: subjectKind === "cocurricular" ? (subject?.default_skills.length ?? 0) : 0,
      };
    });

  const skillsByDivision = new Map<NurseryDivisionId, number>();
  if (!skillLinksQuery.error) {
    for (const row of (skillLinksQuery.data || []) as {
      division_id: string;
      developmental_skills?: { active?: boolean } | { active?: boolean }[];
    }[]) {
      const division = row.division_id as NurseryDivisionId;
      if (!["rc_c2", "c3", "c4"].includes(division)) continue;
      const skill = Array.isArray(row.developmental_skills) ? row.developmental_skills[0] : row.developmental_skills;
      if (skill && skill.active === false) continue;
      skillsByDivision.set(division, (skillsByDivision.get(division) || 0) + 1);
    }
  }

  const dsbaEntered = dsbaRatings instanceof Map ? dsbaRatings : new Map<string, number>();
  const dsbaPapers: PaperCard[] = !dsbaQuery.error
    ? ((dsbaQuery.data || []) as {
        id: string;
        class_code: string;
        stream: string;
        name: string;
        kind: string;
        held_on: string | null;
        status: string | null;
        campus: string | null;
      }[])
      .filter((paper) => !selectedCampus || operationalCampus(paper.campus) === selectedCampus)
      .map((paper) => {
        const division = nurseryDivision(paper.class_code);
        const skillCount = division ? skillsByDivision.get(division) || 0 : 0;
        const campus = operationalCampus(paper.campus);
        return {
          id: paper.id,
          href: `${ACADEMICS_BASE}/assessments/dsba/${paper.id}`,
          name: paper.name,
          subject: "Developmental skills",
          classLabel: classLabel(paper.class_code, paper.stream, campus),
          campus,
          classOrder: classOrder(paper.class_code) ?? 99,
          stream: streamOf(paper.stream),
          kind: paper.kind,
          kindLabel: kindLabel(paper.kind),
          classCode: paper.class_code,
          status: paper.status === "approved" ? "approved" : paper.status === "submitted" ? "submitted" : "open",
          weight: 0,
          maxScore: 0,
          heldOn: shortDay(paper.held_on),
          heldOnIso: paper.held_on || "",
          entered: dsbaEntered.get(paper.id) || 0,
          roll: rolls.get(classGroupKey(campus, paper.class_code, paper.stream)) ?? 0,
          nursery: true,
          subjectOrder: 0,
          subjectKind: "core" as const,
          skillCount,
        };
      })
    : [];

  const papers: PaperCard[] = [...dsbaPapers, ...primaryPapers];
  const otherPaperCount = papers.filter((paper) => paper.subjectKind === "cocurricular").length;
  const openCount = papers.filter((paper) => paper.status === "open").length;
  const waitingCount = papers.filter((paper) => paper.status === "submitted").length;
  const approvedCount = papers.filter((paper) => paper.status === "approved").length;
  const entered = papers.reduce((sum, paper) => sum + paper.entered, 0);
  const roll = papers.reduce((sum, paper) => sum + paper.roll, 0);

  return (
    <div className="app-page ofc-page asm-page">
      <PageHeader
        kicker="Assessment"
        icon="fa-pen-to-square"
        title="Assessments"
        description={term ? <>{term.label} · <strong>{nf(papers.length)}</strong> {papers.length === 1 ? "paper" : "papers"}.</> : "Set a current term in Accounts before adding papers."}
      />
      <CampusFilter
        options={campusOptions}
        selected={selectedCampus}
        basePath={`${ACADEMICS_BASE}/assessments`}
      />
      {term ? (
        <>
          <section className="asm-strip" aria-label="This term">
            <div>
              <span className="asm-stat-icon" aria-hidden="true"><i className="fa-solid fa-file-lines" /></span>
              <span className="asm-stat-copy"><span>Papers</span><strong>{nf(papers.length)}</strong><small>{term.label}</small></span>
            </div>
            <div className={openCount ? "is-warn" : "is-ok"}>
              <span className="asm-stat-icon" aria-hidden="true"><i className="fa-solid fa-pen" /></span>
              <span className="asm-stat-copy"><span>Open</span><strong>{nf(openCount)}</strong><small>Still taking marks</small></span>
            </div>
            <div className={papers.length && approvedCount === papers.length ? "is-ok" : waitingCount ? "is-warn" : ""}>
              <span className="asm-stat-icon" aria-hidden="true"><i className="fa-solid fa-lock" /></span>
              <span className="asm-stat-copy"><span>Locked</span><strong>{nf(approvedCount)}</strong><small>{waitingCount ? `${nf(waitingCount)} to approve` : "Approved markbooks"}</small></span>
            </div>
            <div>
              <span className="asm-stat-icon" aria-hidden="true"><i className="fa-solid fa-list-check" /></span>
              <span className="asm-stat-copy"><span>Marks in</span><strong>{nf(entered)}</strong><small>{roll ? `Of ${nf(roll)} places` : "No classes on roll"}</small></span>
            </div>
          </section>
          <AssessmentsDesk
            papers={papers}
            termId={term.id}
            office={office}
            composer={office ? (
              <SetAssessment
                key="set-assessment"
                termId={term.id}
                campuses={campuses}
                kinds={ASSESSMENT_KINDS.map((kind) => ({
                  value: kind.value,
                  label: kind.label,
                  weight: kind.weight,
                  name: kind.value === "endterm" ? "End of term examinations" : kind.value === "midterm" ? "Midterm examinations" : kind.value === "bot" ? "Beginning of term" : "Class test",
                }))}
                classes={groups.reduce<{ value: string; label: string; section: "nursery" | "primary"; subjects: number; streams: number; campus: string }[]>((options, group) => {
                  const existing = options.find((option) => option.campus === group.campus && option.value === group.code);
                  if (existing) existing.streams += 1;
                  else options.push({
                    value: group.code,
                    label: group.name,
                    section: group.section,
                    campus: group.campus,
                    // Nursery: one developmental sitting per stream; primary: subject markbooks.
                    subjects: group.section === "nursery"
                      ? 1
                      : subjects.filter((subject) => subjectFits(subject, group.code)).length,
                    streams: 1,
                  });
                  return options;
                }, [])}
              />
            ) : null}
          />
          {papers.length || groups.some((group) => group.section === "primary" && group.pupils.length > 0) ? (
            <UploadMarks
              papers={papers}
              office={office}
              termId={term.id}
              termClasses={groups
                .filter((group) => group.section === "primary" && group.pupils.length > 0)
                .map((group) => ({
                  classCode: group.code,
                  stream: group.stream,
                  campus: group.campus,
                  label: classLabel(group.code, group.stream, group.campus),
                  order: group.order,
                  roll: group.pupils.length,
                  otherCount: otherCatalogue.filter((subject) => subjectFits(subject, group.code)).length,
                }))}
              otherCatalogue={otherCatalogue.map((subject) => ({
                id: subject.id,
                name: subject.name,
                skillCount: subject.default_skills.length,
              }))}
              otherPaperCount={otherPaperCount}
              otherFillNote={otherFillNote}
            />
          ) : null}
        </>
      ) : <Empty title="No current term" />}
    </div>
  );
}
