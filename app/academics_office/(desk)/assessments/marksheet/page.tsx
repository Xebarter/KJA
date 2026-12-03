import Link from "next/link";
import { PageHeader } from "@/components/admin/PageHeader";
import { CampusFilter } from "@/components/academics/CampusFilter";
import { CocurricularTermSheet } from "@/components/academics/CocurricularTermSheet";
import { DisciplineClubsSheet } from "@/components/academics/DisciplineClubsSheet";
import { DevelopmentalMarksheetDesk } from "@/components/academics/DevelopmentalMarksheetDesk";
import { MarksheetDesk, type MarksheetPupil, type MarksheetStatus, type MarksheetSubject } from "@/components/academics/MarksheetDesk";
import { AcademicsGate, Empty } from "@/components/academics/ui";
import {
  MarksheetClassPicker,
  MarksheetSittingPicker,
  NurseryDsbaSittingPicker,
} from "@/components/teacher/MarksheetHome";
import {
  ACADEMICS_BASE,
  bandMidpoint,
  behaviorRatingForConduct,
  classLabel,
  classSection,
  groupPupils,
  kindLabel,
  loadCurrentTerm,
  mapSubject,
  markbookClosed,
  num,
  streamFromQuery,
  streamOf,
  streamQuery,
  subjectFits,
  type BandRow,
} from "@/lib/academics";
import { openAcademics } from "@/lib/academics-access";
import { ensureOtherMarkbooks } from "@/lib/academics-other-papers";
import { loadRoll } from "@/lib/academics-roll";
import { CAMPUS_OPTIONS, operationalCampus } from "@/lib/campuses";
import { skillsFromJson } from "@/lib/comment-engine/skills";
import { marksheetHref, readCombinedMarksheetQuery, readMarksheetQuery, sittingColumns, sittingKey, type SittingPaper } from "@/lib/marksheet";
import { primaryActivityCommentMapForTerm } from "@/lib/primary-report-comments";
import { disciplineSchemaMissing, loadTermDisciplineMap } from "@/lib/term-discipline";
import {
  groupSkillsByDomain,
  loadDivisionCatalogue,
  mapDevelopmentalAssessment,
  nurseryDivision,
} from "@/lib/nursery-dsba";
import { fetchAll, isUuid } from "@/lib/students";
import { isCocurricularSubject, normalizeSubjectKind } from "@/lib/subject-kind";
import "../../../../teacher/(desk)/marksheet/marksheet.css";

export const metadata = { title: "Marksheet" };

const LANDING = {
  kicker: "Assessment",
  kickerIcon: "fa-table-cells",
} as const;

const PATH = `${ACADEMICS_BASE}/assessments/marksheet`;

type PaperRow = {
  id: string;
  subject_id: string;
  stream: string | null;
  campus?: string | null;
  name: string;
  kind: string;
  max_score: number | string;
  weight: number | string;
  held_on: string | null;
  status: string | null;
  subjects: { name?: string; sort_order?: number | string; kind?: string | null } | { name?: string; sort_order?: number | string; kind?: string | null }[] | null;
};

type ScoreRow = { assessment_id: string; student_id: string; score: number | string | null; missed: boolean; skills?: unknown };

function acquiredSkills(raw: unknown) {
  return skillsFromJson(raw).filter((skill) => skill.acquired).map((skill) => skill.label);
}

function savedMark(mark: { score: number | null; missed: boolean; skills: string[] } | undefined) {
  const skills = mark?.skills || [];
  if (!mark || (!mark.missed && mark.score === null)) return { score: null, missed: false, bandId: "", skills };
  if (mark.missed) return { score: null, missed: true, bandId: "", skills };
  return { score: mark.score ?? 0, missed: false, bandId: "", skills };
}

function shortDay(iso: string | null) {
  if (!iso) return "Date not set";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "Date not set";
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function subjectOf(value: PaperRow["subjects"]) {
  const row = Array.isArray(value) ? value[0] : value;
  return {
    name: row?.name || "Subject",
    sort: num(row?.sort_order) ?? 0,
    kind: normalizeSubjectKind(row?.kind),
  };
}

function sittingPaper(paper: PaperRow): SittingPaper {
  const subject = subjectOf(paper.subjects);
  return {
    id: paper.id,
    subjectId: paper.subject_id,
    stream: streamOf(paper.stream),
    name: subject.name,
    sort: subject.sort,
    maxScore: num(paper.max_score) ?? 100,
    weight: num(paper.weight) ?? 0,
    status: paper.status,
    heldOn: paper.held_on,
    kind: subject.kind,
  };
}

function sheetStatus(status: string | null): MarksheetStatus {
  if (status === "approved" || status === "submitted") return status;
  return "open";
}

function bandFor(bands: BandRow[], score: number) {
  return bands.find((band) => Math.abs(bandMidpoint(band) - score) < 0.2)
    || bands.find((band) => score >= band.min_score && score <= band.max_score)
    || null;
}

function BackLink({ href }: { href: string }) {
  return <Link href={href}>All papers</Link>;
}

export default async function MarksheetPage({
  searchParams,
}: {
  searchParams: Promise<{ name?: string; kind?: string; held?: string; class?: string; stream?: string; combine?: string; dsba?: string; campus?: string; list?: string; mode?: string; s?: string | string[]; sheet?: string }>;
}) {
  const query = await searchParams;
  const opened = await openAcademics();
  if ("notice" in opened) return <AcademicsGate title="Marksheet" state={opened} />;
  const { supabase, office, user, staffId, campuses } = opened.auth;
  const campusOptions = campuses.length ? campuses : CAMPUS_OPTIONS;
  const selectedCampus =
    query.campus && campusOptions.includes(query.campus as (typeof CAMPUS_OPTIONS)[number])
      ? query.campus
      : null;
  const allPapersHref = selectedCampus
    ? `${ACADEMICS_BASE}/assessments?campus=${encodeURIComponent(selectedCampus)}`
    : `${ACADEMICS_BASE}/assessments`;
  const campusFilter = (
    <CampusFilter
      options={campusOptions}
      selected={selectedCampus}
      basePath={PATH}
    />
  );
  const parsed = readMarksheetQuery({ name: query.name, kind: query.kind, held: query.held, classCode: query.class, stream: query.stream, combine: query.combine });
  const name = parsed?.name || "";
  const kind = parsed?.kind || "";
  const held = parsed?.held || "";
  const classCode = parsed?.classCode || (query.class || "").trim();
  const stream = parsed?.stream ?? streamFromQuery(query.stream);
  const dsbaParam = isUuid(query.dsba || "") ? String(query.dsba) : "";
  const termPack = await loadCurrentTerm(supabase);
  if (termPack.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: termPack.error }} />;
  const term = termPack.term;
  if (!term) {
    return (
      <div className="app-page ofc-page asm-page msh-page">
        <PageHeader kicker="Assessment" icon="fa-table-cells" title="Marksheet" description="Set a current term before opening a marksheet." />
        <Empty title="No current term" />
      </div>
    );
  }

  if (!classCode || stream === null) {
    const roll = await loadRoll(supabase, user.id, undefined, office ? campuses : undefined);
    const groups = groupPupils(roll).filter((group) => !selectedCampus || group.campus === selectedCampus);
    const classChoices = groups.map((group) => ({
      key: `${group.campus}|${group.code}|${group.stream}`,
      label: classLabel(group.code, group.stream, group.campus),
      campus: group.campus || "Kitante",
      section: group.section,
      pupils: group.pupils.length,
      href: `${PATH}?${new URLSearchParams({
        class: group.code,
        stream: streamQuery(group.stream),
        campus: group.campus || "Kitante",
      }).toString()}`,
    }));
    return (
      <>
        {campusFilter}
        <MarksheetClassPicker
          termLabel={term.label}
          classes={classChoices}
          kicker={LANDING.kicker}
          kickerIcon={LANDING.kickerIcon}
          lede="Choose a class stream, then open the assessment marksheet — primary sittings or nursery developmental codes."
          panelTitle="Classes on the roll"
          panelHint="Primary streams open subject sittings. Nursery streams open developmental assessments."
          emptyTitle="No pupils on the roll"
          emptyHint="Add pupils to a class register before opening a marksheet."
        />
      </>
    );
  }

  const nursery = classSection(classCode) === "nursery";
  const classesHref = selectedCampus
    ? `${PATH}?campus=${encodeURIComponent(selectedCampus)}`
    : PATH;
  if (nursery) {
    const classListParams = new URLSearchParams({ class: classCode, stream: streamQuery(stream) });
    if (selectedCampus) classListParams.set("campus", selectedCampus);
    const classListHref = `${PATH}?${classListParams.toString()}`;
    const dsbaQuery = await supabase
      .from("developmental_assessments")
      .select("*")
      .eq("term_id", term.id)
      .eq("class_code", classCode)
      .eq("stream", stream)
      .order("held_on", { ascending: false });
    if (dsbaQuery.error) {
      return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: dsbaQuery.error.message }} />;
    }
    const wantedCampus = selectedCampus || "";
    const dsbaRows = ((dsbaQuery.data || []) as Record<string, unknown>[])
      .map((row) => mapDevelopmentalAssessment(row))
      .filter((row) => {
        if (!row.campus) return true;
        const campus = operationalCampus(row.campus);
        if (wantedCampus) return campus === wantedCampus;
        if (office && campuses?.length) return campuses.includes(campus);
        return true;
      });

    const streamKey = stream;
    function sittingHref(id: string) {
      const params = new URLSearchParams({
        class: classCode,
        stream: streamQuery(streamKey),
        dsba: id,
      });
      if (wantedCampus) params.set("campus", wantedCampus);
      return `${PATH}?${params.toString()}`;
    }

    const sittings = dsbaRows.map((row) => ({
      id: row.id,
      name: row.name,
      kindLabel: kindLabel(row.kind),
      heldLabel: shortDay(row.held_on),
      status: (row.status === "approved" ? "approved" : row.status === "submitted" ? "submitted" : "open") as
        | "open"
        | "submitted"
        | "approved",
      href: sittingHref(row.id),
    }));

    let selectedId = dsbaParam;
    if (!selectedId && name && kind) {
      const match = dsbaRows.find(
        (row) => row.name === name && row.kind === kind && (row.held_on || "") === (held || ""),
      );
      if (match) selectedId = match.id;
    }
    if (!selectedId && query.list !== "1" && sittings.length === 1) selectedId = sittings[0].id;

    if (selectedId) {
      const paper = dsbaRows.find((row) => row.id === selectedId);
      if (!paper) {
        return (
          <>
            {campusFilter}
          <div className="app-page ofc-page asm-page msh-page">
            <PageHeader
              kicker="Assessment"
              icon="fa-table-cells"
              title={classLabel(classCode, stream)}
              description={<>{term.label} · Developmental Skills-Based Assessment</>}
              actions={<Link className="admin-hero-btn" href={classListHref}>Sittings</Link>}
            />
            <Empty title="Sitting not found">That developmental sitting is not on this class list.</Empty>
          </div>
          </>
        );
      }
      const divisionId = nurseryDivision(paper.class_code);
      if (!divisionId) {
        return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: "This class is not a nursery division." }} />;
      }
      const pupilCampus = wantedCampus || (paper.campus ? operationalCampus(paper.campus) : undefined);
      const [pupils, ratingRows, catalogue] = await Promise.all([
        loadRoll(supabase, user.id, [paper.class_code], pupilCampus ? [pupilCampus] : office ? campuses : undefined).then((rows) =>
          rows.filter((pupil) => pupil.class_code === paper.class_code && streamOf(pupil.stream) === streamOf(paper.stream)),
        ),
        fetchAll<{ student_id: string; skill_id: string; progress_code_id: string | null; numeric_value: number | null }>((from, to) =>
          supabase
            .from("skill_ratings")
            .select("student_id, skill_id, progress_code_id, numeric_value")
            .eq("assessment_id", paper.id)
            .order("student_id")
            .range(from, to),
        ),
        loadDivisionCatalogue(supabase, divisionId),
      ]);
      if ("error" in catalogue) {
        return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: catalogue.error }} />;
      }
      if (!pupils.length) {
        return (
          <>
            {campusFilter}
          <div className="app-page ofc-page asm-page msh-page">
            <PageHeader
              kicker="Assessment"
              icon="fa-table-cells"
              title={classLabel(paper.class_code, paper.stream)}
              description={<>{term.label} · {paper.name}</>}
              actions={<Link className="admin-hero-btn" href={classListHref}>Sittings</Link>}
            />
            <Empty title="No pupils on this roll">Add pupils to this class before entering skill codes.</Empty>
          </div>
          </>
        );
      }
      const grouped = groupSkillsByDomain(catalogue.domains, catalogue.skills);
      const ratings: Record<string, string> = {};
      for (const row of ratingRows) {
        if (row.progress_code_id) ratings[`${row.student_id}|${row.skill_id}`] = String(row.progress_code_id);
        else if (row.numeric_value !== null && row.numeric_value !== undefined) {
          ratings[`${row.student_id}|${row.skill_id}`] = String(row.numeric_value);
        }
      }
      const phase = paper.status === "approved" ? "approved" : paper.status === "submitted" ? "submitted" : "open";
      const exportParams = new URLSearchParams({ dsba: paper.id });
      if (pupilCampus) exportParams.set("campus", pupilCampus);
      return (
        <>
          {campusFilter}
        <DevelopmentalMarksheetDesk
          assessmentId={paper.id}
          domains={grouped.map((row) => ({
            id: row.domain.id,
            name: row.domain.name,
            sort: row.domain.sort_order,
            skills: row.skills.map((skill) => ({
              id: skill.id,
              description: skill.description,
              sort: skill.sort_order,
              value_kind: skill.value_kind,
            })),
          }))}
          progressCodes={catalogue.progressCodes}
          pupils={pupils.map((pupil, index) => ({
            id: pupil.id,
            name: pupil.full_name,
            number: pupil.student_number || "",
            photoPath: pupil.photo_path,
            roll: index + 1,
          }))}
          ratings={ratings}
          phase={phase}
          office={office}
          heading={{
            classLabel: classLabel(paper.class_code, paper.stream),
            sittingName: paper.name,
            kindLabel: kindLabel(paper.kind),
            heldLabel: shortDay(paper.held_on),
            termLabel: term.label,
          }}
          closeHref={`${classListHref}&list=1`}
          exportHref={`${PATH}/export?${exportParams.toString()}`}
          allowExport
        />
        </>
      );
    }

    return (
      <>
      {campusFilter}
      <NurseryDsbaSittingPicker
        classLabel={classLabel(classCode, stream)}
        termLabel={term.label}
        campus={wantedCampus || undefined}
        sittings={sittings}
        classesHref={classesHref}
        assessmentsHref={allPapersHref}
        kicker={LANDING.kicker}
        kickerIcon={LANDING.kickerIcon}
        emptyHint="Create a developmental assessment for this nursery class, then return here to enter codes."
      />
      </>
    );
  }

  const wantedCampus = selectedCampus || "";
  const classListParams = new URLSearchParams({ class: classCode, stream: streamQuery(stream) });
  if (selectedCampus) classListParams.set("campus", selectedCampus);
  const classListHref = `${PATH}?${classListParams.toString()}`;
  const disciplineHref = `${classListHref}&sheet=discipline`;
  const cocurricularHref = `${classListHref}&sheet=cocurricular`;
  const multi = readCombinedMarksheetQuery({
    mode: query.mode,
    classCode,
    stream: streamQuery(stream),
    sittings: query.s,
  });
  if (!parsed && !multi && query.sheet === "cocurricular") {
    if (office) {
      try {
        await ensureOtherMarkbooks(supabase, term.id, user.id);
      } catch {
        /* Continue with available papers. */
      }
    }
    const [roll, subjectsQuery, papersQuery] = await Promise.all([
      loadRoll(supabase, user.id, [classCode], selectedCampus ? [selectedCampus] : office ? campuses : undefined),
      supabase
        .from("subjects")
        .select("id, code, name, section, kind, sort_order, applies_from, applies_to, active, default_skills")
        .eq("active", true),
      supabase
        .from("assessments")
        .select("id, subject_id, stream, campus, name, kind, max_score, weight, held_on, status, subjects(name, sort_order, kind)")
        .eq("term_id", term.id)
        .eq("class_code", classCode)
        .eq("stream", stream),
    ]);
    if (subjectsQuery.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: subjectsQuery.error.message }} />;
    if (papersQuery.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: papersQuery.error.message }} />;

    const roster = roll.filter(
      (pupil) =>
        pupil.class_code === classCode &&
        streamOf(pupil.stream) === stream &&
        (!selectedCampus || operationalCampus(pupil.campus) === selectedCampus),
    );
    const activeCampus = selectedCampus || roster[0]?.campus || "Kitante";
    const catalogue = ((subjectsQuery.data || []) as Record<string, unknown>[]).map(mapSubject);
    const otherSubjects = catalogue
      .filter((subject) => subject.active && subjectFits(subject, classCode) && isCocurricularSubject(subject))
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
    const slotBySubject = new Map(otherSubjects.map((subject, index) => [subject.id, index + 1]));
    const otherIds = new Set(otherSubjects.map((subject) => subject.id));

    const classPapers = ((papersQuery.data || []) as PaperRow[])
      .filter(
        (paper) =>
          streamOf(paper.stream) === stream &&
          operationalCampus(paper.campus) === operationalCampus(activeCampus) &&
          otherIds.has(String(paper.subject_id)),
      )
      .sort((a, b) => (b.held_on || "").localeCompare(a.held_on || "") || b.name.localeCompare(a.name));

    const paperIds = classPapers.map((paper) => paper.id);
    const [scoreRows, activityComments] = await Promise.all([
      paperIds.length
        ? fetchAll<ScoreRow>((from, to) =>
            supabase
              .from("assessment_scores")
              .select("assessment_id, student_id, score, missed, skills")
              .in("assessment_id", paperIds)
              .order("assessment_id")
              .range(from, to),
          ).catch(() => [] as ScoreRow[])
        : Promise.resolve([] as ScoreRow[]),
      roster.length
        ? primaryActivityCommentMapForTerm(supabase, term.id, roster.map((pupil) => pupil.id)).catch(
            () => new Map<string, string>(),
          )
        : Promise.resolve(new Map<string, string>()),
    ]);

    const scoreMap = new Map(
      scoreRows.map((row) => [
        `${row.assessment_id}|${row.student_id}`,
        { score: num(row.score), missed: Boolean(row.missed), skills: acquiredSkills(row.skills) },
      ]),
    );
    const papersBySubject = new Map<string, PaperRow[]>();
    for (const paper of classPapers) {
      const list = papersBySubject.get(String(paper.subject_id)) || [];
      list.push(paper);
      papersBySubject.set(String(paper.subject_id), list);
    }

    const cocoSubjects = otherSubjects.map((subject) => {
      const mine = papersBySubject.get(subject.id) || [];
      const openPapers = mine.filter((paper) => !markbookClosed(paper.status));
      return {
        subjectId: subject.id,
        name: subject.name,
        maxScore: num(mine[0]?.max_score) ?? 100,
        slot: slotBySubject.get(subject.id) ?? null,
        skills: subject.default_skills || [],
        openPaperIds: openPapers.map((paper) => paper.id),
        locked: mine.length > 0 && openPapers.length === 0,
      };
    });

    const cocoPupils = roster.map((pupil) => {
      const entries: Record<string, { score: string; missed: boolean; skills: string[]; freeSkills: string; comment: string }> = {};
      for (const subject of otherSubjects) {
        const mine = papersBySubject.get(subject.id) || [];
        // Prefer the newest sitting that already has a mark or skill entry.
        let pickedScore: { score: number | null; missed: boolean; skills: string[] } | undefined;
        for (const paper of mine) {
          const hit = scoreMap.get(`${paper.id}|${pupil.id}`);
          if (hit && (hit.score !== null || hit.missed || hit.skills.length)) {
            pickedScore = hit;
            break;
          }
        }
        const slot = slotBySubject.get(subject.id);
        const comment = slot ? activityComments.get(`${pupil.id}|${slot}`) || "" : "";
        const taught = subject.default_skills || [];
        const savedSkills = pickedScore?.skills || [];
        entries[subject.id] = {
          score: pickedScore?.score !== null && pickedScore?.score !== undefined ? String(pickedScore.score) : "",
          missed: Boolean(pickedScore?.missed),
          skills: taught.length ? savedSkills : [],
          freeSkills: taught.length ? "" : savedSkills.join(", "),
          comment,
        };
      }
      return {
        id: pupil.id,
        name: pupil.full_name,
        number: pupil.student_number || "",
        photoPath: pupil.photo_path,
        entries,
      };
    });

    return (
      <>
        {campusFilter}
        <CocurricularTermSheet
          subjects={cocoSubjects}
          pupils={cocoPupils}
          office={office}
          closeHref={classListHref}
          classLabel={classLabel(classCode, stream, selectedCampus)}
          termLabel={term.label}
          termId={term.id}
          classCode={classCode}
          stream={stream}
          campus={activeCampus}
        />
      </>
    );
  }
  if (!parsed && !multi && query.sheet === "discipline") {
    const roster = (await loadRoll(supabase, user.id, [classCode], selectedCampus ? [selectedCampus] : office ? campuses : undefined)).filter(
      (pupil) => pupil.class_code === classCode && streamOf(pupil.stream) === stream && (!selectedCampus || operationalCampus(pupil.campus) === selectedCampus),
    );
    let stored = new Map<string, { conduct: string | null; clubs: string | null }>();
    let storeMissing = false;
    try {
      stored = await loadTermDisciplineMap(supabase, term.id, roster.map((pupil) => pupil.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!disciplineSchemaMissing(message)) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message }} />;
      storeMissing = true;
    }
    const cards = new Map<string, { conduct: string | null; clubs: string | null }>();
    if (roster.length) {
      const withClubs = await supabase.from("report_cards").select("student_id, conduct, clubs").eq("term_id", term.id).in("student_id", roster.map((pupil) => pupil.id));
      const cardQuery = withClubs.error && /clubs/i.test(withClubs.error.message)
        ? await supabase.from("report_cards").select("student_id, conduct").eq("term_id", term.id).in("student_id", roster.map((pupil) => pupil.id))
        : withClubs;
      if (cardQuery.error && !/report_cards/i.test(cardQuery.error.message)) {
        return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: cardQuery.error.message }} />;
      }
      for (const row of cardQuery.data || []) {
        const record = row as { student_id?: string; conduct?: string | null; clubs?: string | null };
        if (!record.student_id) continue;
        cards.set(String(record.student_id), {
          conduct: typeof record.conduct === "string" && record.conduct.trim() ? record.conduct.trim() : null,
          clubs: typeof record.clubs === "string" && record.clubs.trim() ? record.clubs.trim() : null,
        });
      }
    }
    return (
      <>
        {campusFilter}
        <DisciplineClubsSheet
          office={office}
          storeMissing={storeMissing}
          closeHref={classListHref}
          classLabel={classLabel(classCode, stream, selectedCampus)}
          termLabel={term.label}
          termId={term.id}
          classCode={classCode}
          stream={stream}
          campus={selectedCampus || roster[0]?.campus || "Kitante"}
          pupils={roster.map((pupil) => {
            const saved = stored.get(pupil.id);
            const card = cards.get(pupil.id);
            const conduct = saved?.conduct || (!saved && card?.conduct) || null;
            const clubs = saved?.clubs || (!saved && card?.clubs) || "";
            return {
              id: pupil.id,
              name: pupil.full_name,
              number: pupil.student_number || "",
              photoPath: pupil.photo_path,
              code: behaviorRatingForConduct(conduct) || "",
              clubs: clubs || "",
            };
          })}
        />
      </>
    );
  }
  if (!parsed && !multi) {
    const papersQuery = await supabase
      .from("assessments")
      .select("id, subject_id, stream, campus, name, kind, max_score, weight, held_on, status, subjects(name, sort_order, kind)")
      .eq("term_id", term.id)
      .eq("class_code", classCode)
      .eq("stream", stream);
    if (papersQuery.error) {
      return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: papersQuery.error.message }} />;
    }
    const allPapers = ((papersQuery.data || []) as PaperRow[]).filter((paper) => {
      if (streamOf(paper.stream) !== stream) return false;
      if (!wantedCampus) return true;
      return operationalCampus(paper.campus) === wantedCampus;
    });
    const cocurricularSubjectIds = new Set<string>();
    const sittingsMap = new Map<
      string,
      { key: string; name: string; kind: string; heldOn: string; kindLabel: string; heldLabel: string; subjects: number; open: number; href: string }
    >();
    for (const paper of allPapers) {
      if (sittingPaper(paper).kind === "cocurricular") {
        cocurricularSubjectIds.add(String(paper.subject_id));
        continue;
      }
      const heldOn = paper.held_on || "";
      const key = `${paper.name}\u001f${paper.kind}\u001f${heldOn}`;
      const existing = sittingsMap.get(key);
      const open = paper.status !== "submitted" && paper.status !== "approved";
      if (!existing) {
        sittingsMap.set(key, {
          key,
          name: paper.name,
          kind: paper.kind,
          heldOn,
          kindLabel: kindLabel(paper.kind),
          heldLabel: shortDay(paper.held_on),
          subjects: 1,
          open: open ? 1 : 0,
          href: marksheetHref({
            name: paper.name,
            kind: paper.kind,
            classCode,
            stream,
            heldOn,
            campus: wantedCampus || undefined,
            basePath: PATH,
          }),
        });
      } else {
        existing.subjects += 1;
        if (open) existing.open += 1;
      }
    }
    const sittings = [...sittingsMap.values()].sort((a, b) => {
      const heldCmp = (b.heldOn || "").localeCompare(a.heldOn || "") || a.heldLabel.localeCompare(b.heldLabel);
      if (heldCmp) return heldCmp;
      return a.kindLabel.localeCompare(b.kindLabel) || a.name.localeCompare(b.name);
    });
    return (
      <>
      {campusFilter}
      <MarksheetSittingPicker
        classLabel={classLabel(classCode, stream)}
        termLabel={term.label}
        campus={wantedCampus || "—"}
        classCode={classCode}
        stream={stream}
        basePath={PATH}
        sittings={sittings}
        office={office}
        termId={term.id}
        classesHref={classesHref}
        cocurricularHref={cocurricularHref}
        cocurricularCount={cocurricularSubjectIds.size}
        disciplineHref={disciplineHref}
        kicker={LANDING.kicker}
        kickerIcon={LANDING.kickerIcon}
      />
      </>
    );
  }
  if (multi) {
    const papersQuery = await supabase
      .from("assessments")
      .select("id, subject_id, stream, campus, name, kind, max_score, weight, held_on, status, subjects(name, sort_order, kind)")
      .eq("term_id", term.id)
      .eq("class_code", classCode)
      .eq("stream", stream);
    if (papersQuery.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: papersQuery.error.message }} />;
    const sittingOrder = new Map(multi.sittings.map((sitting, index) => [sittingKey(sitting), index]));
    const sittingMeta = new Map(multi.sittings.map((sitting) => [sittingKey(sitting), sitting]));
    const loaded = ((papersQuery.data || []) as PaperRow[])
      .filter((paper) => streamOf(paper.stream) === stream && (!wantedCampus || operationalCampus(paper.campus) === wantedCampus))
      .map((paper) => ({ paper: sittingPaper(paper), key: `${paper.name}\u001f${paper.kind}\u001f${paper.held_on || ""}` }))
      .filter((entry) => entry.paper.kind !== "cocurricular" && sittingOrder.has(entry.key))
      .sort((a, b) => (sittingOrder.get(a.key) ?? 0) - (sittingOrder.get(b.key) ?? 0) || a.paper.sort - b.paper.sort || a.paper.name.localeCompare(b.paper.name));
    const sheetLabel = classLabel(classCode, stream, selectedCampus);
    if (!loaded.length) {
      return (
        <>
          {campusFilter}
          <div className="app-page ofc-page asm-page msh-page">
            <PageHeader kicker="Assessment" icon="fa-table-cells" title={sheetLabel} description={<>{term.label}. These assessments are not on the list for this class.</>} actions={<Link className="admin-hero-btn" href={classListHref}>Marksheets</Link>} />
            <Empty title="This marksheet is not on the list"><BackLink href={classListHref} /></Empty>
          </div>
        </>
      );
    }
    const roll = await loadRoll(supabase, user.id, [classCode], selectedCampus ? [selectedCampus] : office ? campuses : undefined);
    const roster = roll.filter((pupil) => pupil.class_code === classCode && streamOf(pupil.stream) === stream && (!selectedCampus || operationalCampus(pupil.campus) === selectedCampus));
    const taughtQuery = !office && staffId
      ? await supabase.from("subject_teachers").select("subject_id, stream").eq("term_id", term.id).eq("class_code", classCode).eq("staff_id", staffId)
      : { data: [] as { subject_id: string; stream: string | null }[], error: null };
    if (taughtQuery.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: taughtQuery.error.message }} />;
    const taught = new Set((taughtQuery.data || []).flatMap((row) => streamOf(row.stream) === stream ? [String(row.subject_id)] : []));
    const canEdit = (paper: SittingPaper) => !markbookClosed(paper.status) && (office || taught.has(paper.subjectId));
    const scores = await fetchAll<ScoreRow>((from, to) =>
      supabase.from("assessment_scores").select("assessment_id, student_id, score, missed, skills").in("assessment_id", loaded.map((entry) => entry.paper.id)).order("assessment_id").range(from, to),
    );
    const saved = new Map(scores.map((score) => [`${score.assessment_id}|${score.student_id}`, { score: num(score.score), missed: Boolean(score.missed), skills: acquiredSkills(score.skills) }]));
    const subjects: MarksheetSubject[] = loaded.map(({ paper, key }) => {
      const sitting = sittingMeta.get(key);
      const groupLabel = sitting ? `${sitting.name} · ${shortDay(sitting.held || null)}` : paper.name;
      return {
        id: paper.id,
        subjectId: paper.subjectId,
        name: paper.name,
        href: `${ACADEMICS_BASE}/assessments/${paper.id}`,
        status: sheetStatus(paper.status),
        maxScore: paper.maxScore,
        weight: paper.weight,
        locked: markbookClosed(paper.status),
        editable: canEdit(paper),
        kind: paper.kind || "core",
        groupKey: key,
        groupLabel,
      };
    });
    const pupils: MarksheetPupil[] = roster.map((pupil, rollIndex) => ({
      id: pupil.id,
      name: pupil.full_name,
      number: pupil.student_number || "",
      photoPath: pupil.photo_path,
      href: `${ACADEMICS_BASE}/students/${pupil.id}`,
      roll: rollIndex,
      stream: streamOf(pupil.stream),
      papers: loaded.map(({ paper }) => ({
        id: paper.id,
        status: sheetStatus(paper.status),
        locked: markbookClosed(paper.status),
        editable: canEdit(paper),
        maxScore: paper.maxScore,
        weight: paper.weight,
      })),
      marks: loaded.map(({ paper }) => savedMark(saved.get(`${paper.id}|${pupil.id}`))),
    }));
    if (!roster.length) {
      return (
        <>
          {campusFilter}
          <div className="app-page ofc-page asm-page msh-page">
            <PageHeader kicker="Assessment" icon="fa-table-cells" title={sheetLabel} description={<>{multi.sittings.length} assessments · {term.label}</>} actions={<Link className="admin-hero-btn" href={classListHref}>Marksheets</Link>} />
            <Empty title="No pupils in this class" />
          </div>
        </>
      );
    }
    return (
      <>
        {campusFilter}
        <MarksheetDesk
          subjects={subjects}
          pupils={pupils}
          office={office}
          nursery={false}
          streamCount={1}
          bands={[]}
          closeHref={classListHref}
          heading={{
            classLabel: sheetLabel,
            kindLabel: "Combined",
            heldLabel: `${multi.sittings.length} assessments`,
            termLabel: term.label,
          }}
          identity={{
            termId: term.id,
            name: multi.sittings.map((sitting) => sitting.name).join(" · "),
            kind: multi.sittings[0]?.kind || "endterm",
            heldOn: "",
            classCode,
            stream,
            combine: false,
            campus: selectedCampus || undefined,
            combined: true,
            sittings: multi.sittings.map((sitting) => ({ name: sitting.name, kind: sitting.kind, heldOn: sitting.held })),
          }}
        />
      </>
    );
  }
  const combineRequested = Boolean(parsed?.combine);
  let papersRequest = supabase
    .from("assessments")
    .select("id, subject_id, stream, campus, name, kind, max_score, weight, held_on, status, subjects(name, sort_order, kind)")
    .eq("term_id", term.id)
    .eq("name", name)
    .eq("kind", kind)
    .eq("class_code", classCode);
  if (!combineRequested) papersRequest = papersRequest.eq("stream", stream);
  if (selectedCampus) papersRequest = papersRequest.eq("campus", selectedCampus);
  papersRequest = held ? papersRequest.eq("held_on", held) : papersRequest.is("held_on", null);
  const [papersQuery, roll, taughtQuery] = await Promise.all([
    papersRequest,
    loadRoll(supabase, user.id, undefined, selectedCampus ? [selectedCampus] : office ? campuses : undefined),
    !office && staffId
      ? (() => {
          let query = supabase.from("subject_teachers").select("subject_id, stream").eq("term_id", term.id).eq("class_code", classCode).eq("staff_id", staffId);
          if (selectedCampus) query = query.eq("campus", selectedCampus);
          return query;
        })()
      : Promise.resolve({ data: [] as { subject_id: string; stream: string | null }[], error: null }),
  ]);
  if (papersQuery.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: papersQuery.error.message }} />;
  if (taughtQuery.error) return <AcademicsGate title="Marksheet" state={{ notice: "schema", message: taughtQuery.error.message }} />;
  const classRoll = roll.filter(
    (pupil) => pupil.class_code === classCode && (!selectedCampus || operationalCampus(pupil.campus) === selectedCampus),
  );
  const streamCount = new Set(classRoll.map((pupil) => streamOf(pupil.stream))).size;
  const combined = combineRequested && streamCount > 1;
  const loaded = ((papersQuery.data || []) as PaperRow[])
    .map(sittingPaper)
    .filter((paper) => paper.kind !== "cocurricular")
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name) || a.stream.localeCompare(b.stream) || a.id.localeCompare(b.id));
  const papers = combined ? loaded : loaded.filter((paper) => paper.stream === stream);
  const label = combined ? classLabel(classCode, undefined, selectedCampus) : classLabel(classCode, stream, selectedCampus);
  if (!papers.length) {
    return (
      <>
      {campusFilter}
      <div className="app-page ofc-page asm-page msh-page">
        <PageHeader kicker="Assessment" icon="fa-table-cells" title={label} description={<>{term.label}. This assessment is not on the list for this class.</>} actions={<Link className="admin-hero-btn" href={allPapersHref}>All papers</Link>} />
        <Empty title="This marksheet is not on the list"><BackLink href={allPapersHref} /></Empty>
      </div>
      </>
    );
  }

  const columns = combined
    ? sittingColumns(papers)
    : papers.map((paper) => ({
        subjectId: paper.subjectId,
        name: paper.name,
        sort: paper.sort,
        maxScore: paper.maxScore,
        weight: paper.weight,
        kind: paper.kind || "core" as const,
        papers: [paper],
      }));
  const roster = combined ? classRoll : classRoll.filter((pupil) => streamOf(pupil.stream) === stream);
  const taught = new Set((taughtQuery.data || []).flatMap((row) => {
    const subjectId = String(row.subject_id);
    const rowStream = streamOf(row.stream);
    if (!combined && rowStream !== stream) return [];
    return [combined ? `${rowStream}|${subjectId}` : subjectId];
  }));
  const canEdit = (paper: SittingPaper) => !markbookClosed(paper.status) && (office || taught.has(combined ? `${paper.stream}|${paper.subjectId}` : paper.subjectId));
  const scores = await fetchAll<ScoreRow>((from, to) =>
    supabase.from("assessment_scores").select("assessment_id, student_id, score, missed, skills").in("assessment_id", papers.map((paper) => paper.id)).order("assessment_id").range(from, to),
  );
  const saved = new Map(scores.map((score) => [`${score.assessment_id}|${score.student_id}`, { score: num(score.score), missed: Boolean(score.missed), skills: acquiredSkills(score.skills) }]));
  const bands: BandRow[] = [];
  const subjects: MarksheetSubject[] = columns.map((column) => {
    const statuses = column.papers.map((paper) => sheetStatus(paper.status));
    const status = statuses.every((item) => item === "approved") ? "approved" : statuses.some((item) => item !== "open") ? "submitted" : "open";
    const samplePaper = column.papers[0];
    return {
      id: combined ? column.subjectId : samplePaper.id,
      subjectId: column.subjectId,
      name: column.name,
      href: combined ? "" : `${ACADEMICS_BASE}/assessments/${samplePaper.id}`,
      status,
      maxScore: column.maxScore,
      weight: column.weight,
      locked: column.papers.every((paper) => markbookClosed(paper.status)),
      editable: column.papers.some((paper) => canEdit(paper)),
      kind: column.kind || samplePaper.kind || "core",
    };
  });
  const pupils: MarksheetPupil[] = roster.map((pupil, rollIndex) => {
    const pupilStream = streamOf(pupil.stream);
    const cells = columns.map((column) => column.papers.find((paper) => paper.stream === pupilStream) || null);
    return {
      id: pupil.id,
      name: pupil.full_name,
      number: pupil.student_number || "",
      photoPath: pupil.photo_path,
      href: `${ACADEMICS_BASE}/students/${pupil.id}`,
      roll: rollIndex,
      stream: pupilStream,
      papers: cells.map((paper) => paper ? {
        id: paper.id,
        status: sheetStatus(paper.status),
        locked: markbookClosed(paper.status),
        editable: canEdit(paper),
        maxScore: paper.maxScore,
        weight: paper.weight,
      } : { id: "", status: "open" as const, locked: false, editable: false, maxScore: 0, weight: 0 }),
      marks: cells.map((paper) => {
        if (!paper) return { score: null, missed: false, bandId: "", skills: [] as string[] };
        const mark = saved.get(`${paper.id}|${pupil.id}`);
        const next = savedMark(mark);
        if (nursery && next.score !== null && !next.missed) next.bandId = bandFor(bands, next.score)?.id || "";
        return next;
      }),
    };
  });
  const sample = papers[0];

  if (!roster.length) {
    return (
      <>
      {campusFilter}
      <div className="app-page ofc-page asm-page msh-page">
        <PageHeader kicker="Assessment" icon="fa-table-cells" title={label} description={<>{sample?.name} · {kindLabel(kind)} · {shortDay(sample?.heldOn || null)} · {term.label}</>} actions={<Link className="admin-hero-btn" href={allPapersHref}>All papers</Link>} />
        <Empty title="No pupils in this class" />
      </div>
      </>
    );
  }

  return (
    <>
    {campusFilter}
    <MarksheetDesk
      subjects={subjects}
      pupils={pupils}
      office={office}
      nursery={nursery}
      streamCount={streamCount}
      bands={bands.map((band) => ({ id: band.id, label: band.label, midpoint: bandMidpoint(band) }))}
      heading={{
        classLabel: label,
        kindLabel: kindLabel(kind),
        heldLabel: shortDay(sample?.heldOn || null),
        termLabel: term.label,
      }}
      identity={{ termId: term.id, name, kind, heldOn: held, classCode, stream, combine: combined, campus: selectedCampus || undefined }}
      closeHref={classListHref}
    />
    </>
  );
}
