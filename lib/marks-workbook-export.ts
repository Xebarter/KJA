import type { SupabaseClient } from "@supabase/supabase-js";
import {
  bandMidpoint,
  behaviorRatingForConduct,
  classLabel,
  classOrder,
  classSection,
  kampalaToday,
  kindLabel,
  mapBand,
  mapSubject,
  markbookClosed,
  num,
  streamOf,
  subjectFits,
} from "@/lib/academics";
import { ensureOtherMarkbooks } from "@/lib/academics-other-papers";
import { loadRoll } from "@/lib/academics-roll";
import { operationalCampus } from "@/lib/campuses";
import { contentDisposition } from "@/lib/download-headers";
import { normalizeClubsList } from "@/lib/report-clubs";
import { disciplineSchemaMissing, loadTermDisciplineMap } from "@/lib/term-discipline";
import {
  buildMarksWorkbook,
  marksWorkbookFilename,
  MarksBookError,
  type MarksBookBand,
  type MarksBookPaper,
  type MarksBookScore,
  type MarksBookTermClass,
} from "@/lib/marks-workbook";
import {
  groupSkillsByDomain,
  loadDivisionCatalogue,
  nurseryDivision,
  type ProgressCodeRow,
} from "@/lib/nursery-dsba";
import {
  buildNurseryDsbaWorkbook,
  NurseryDsbaBookError,
  nurseryDsbaWorkbookFilename,
  type NurseryDsbaBookPaper,
  type NurseryDsbaBookRating,
} from "@/lib/nursery-dsba-workbook";
import { isCocurricularSubject } from "@/lib/subject-kind";
import { className, fetchAll, isUuid } from "@/lib/students";
import { primaryActivityCommentMapForTerm } from "@/lib/primary-report-comments";

type PaperRow = {
  id: string;
  term_id: string;
  class_code: string;
  stream: string | null;
  campus?: string | null;
  subject_id: string;
  name: string;
  kind: string;
  max_score: number | string;
  held_on: string | null;
  status: string | null;
};

type DsbaPaperRow = {
  id: string;
  term_id: string;
  campus: string;
  class_code: string;
  stream: string | null;
  name: string;
  kind: string;
  held_on: string | null;
  status: string | null;
};

function longDay(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function shortDay(iso: string | null) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "";
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export type MarksWorkbookAuth = {
  supabase: SupabaseClient;
  userId: string;
  /** Office backfills Other markbooks; teachers skip that write. */
  office: boolean;
  /**
   * When set (teacher desk), only these assessment ids may be exported.
   * Keys are assessment UUIDs the teacher is allowed to mark.
   */
  allowedPaperIds?: Set<string>;
};

export function shouldExpandOtherMarkbooks(subjectIds: readonly string[], includeTermSheets = true) {
  return includeTermSheets && new Set(subjectIds).size > 1;
}

function workbookResponse(bytes: Buffer | Uint8Array, filename: string) {
  const bodyBytes = Uint8Array.from(Buffer.from(bytes));
  try {
    return new Response(bodyBytes, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": contentDisposition(filename),
        "cache-control": "no-store",
      },
    });
  } catch (headerError) {
    console.error("[marks-workbook-export] response headers", headerError);
    return new Response(bodyBytes, {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": contentDisposition("KJA marks.xlsx"),
        "cache-control": "no-store",
      },
    });
  }
}

async function prepareNurseryDsbaWorkbookResponse(
  auth: MarksWorkbookAuth,
  ids: string[],
): Promise<Response> {
  const papers: DsbaPaperRow[] = [];
  for (let index = 0; index < ids.length; index += 80) {
    const slice = ids.slice(index, index + 80);
    const result = await auth.supabase
      .from("developmental_assessments")
      .select("id, term_id, campus, class_code, stream, name, kind, held_on, status")
      .in("id", slice);
    if (result.error) {
      return new Response(
        "The nursery developmental assessments could not be loaded. Run supabase/0077_nursery_dsba.sql if needed.",
        { status: 500 },
      );
    }
    papers.push(...((result.data || []) as DsbaPaperRow[]));
  }
  if (papers.length !== ids.length) {
    return new Response("Some of those nursery assessments are no longer on the list.", { status: 400 });
  }
  const signature = new Set(papers.map((paper) => `${paper.term_id}|${paper.name}|${paper.kind}|${paper.held_on || ""}`));
  if (signature.size !== 1) return new Response("Choose classes from one assessment.", { status: 400 });

  const open = papers.filter((paper) => !markbookClosed(paper.status));
  if (!open.length) {
    return new Response(
      "Those developmental assessments are locked. Unlock them before downloading a skills workbook.",
      { status: 400 },
    );
  }

  const termId = String(open[0].term_id);
  const classCodes = [...new Set(open.map((paper) => paper.class_code))];
  const [termQuery, roll] = await Promise.all([
    auth.supabase.from("fee_terms").select("label").eq("id", termId).maybeSingle(),
    loadRoll(auth.supabase, auth.userId, classCodes),
  ]);

  const onRoll = new Set(roll.map((pupil) => `${pupil.class_code}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`));
  const usable = open.filter((paper) =>
    onRoll.has(`${paper.class_code}|${streamOf(paper.stream)}|${operationalCampus(paper.campus)}`),
  );
  if (!usable.length) return new Response("None of the chosen nursery classes have pupils on roll.", { status: 400 });
  const usableKeys = new Set(
    usable.map((paper) => `${paper.class_code}|${streamOf(paper.stream)}|${operationalCampus(paper.campus)}`),
  );
  const selectedRoll = roll.filter((pupil) =>
    usableKeys.has(`${pupil.class_code}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`),
  );

  const bookPapers: NurseryDsbaBookPaper[] = [];
  let progressCodes: ProgressCodeRow[] = [];
  type CatalogueOk = Exclude<Awaited<ReturnType<typeof loadDivisionCatalogue>>, { error: string }>;
  const catalogueCache = new Map<string, CatalogueOk>();

  for (const paper of usable) {
    const divisionId = nurseryDivision(paper.class_code);
    if (!divisionId) {
      return new Response(`${classLabel(paper.class_code, paper.stream)} is not a nursery division.`, { status: 400 });
    }
    let catalogue = catalogueCache.get(divisionId);
    if (!catalogue) {
      const loaded = await loadDivisionCatalogue(auth.supabase, divisionId);
      if ("error" in loaded && loaded.error) {
        return new Response(loaded.error, { status: 500 });
      }
      catalogue = loaded as CatalogueOk;
      catalogueCache.set(divisionId, catalogue);
    }
    if (!progressCodes.length) progressCodes = catalogue.progressCodes;
    const grouped = groupSkillsByDomain(catalogue.domains, catalogue.skills);
    const skills = grouped.flatMap((group) =>
      group.skills.map((skill) => ({
        id: skill.id,
        domainId: group.domain.id,
        domainName: group.domain.name,
        domainSort: group.domain.sort_order,
        description: skill.description,
        sort: skill.sort_order,
        value_kind: skill.value_kind,
      })),
    );
    if (!skills.length) {
      return new Response(
        `No developmental skills are linked to ${classLabel(paper.class_code, paper.stream, operationalCampus(paper.campus))} yet.`,
        { status: 400 },
      );
    }
    bookPapers.push({
      id: paper.id,
      campus: operationalCampus(paper.campus),
      classCode: paper.class_code,
      className: className(paper.class_code),
      stream: streamOf(paper.stream),
      label: classLabel(paper.class_code, paper.stream, operationalCampus(paper.campus)),
      order: classOrder(paper.class_code) ?? 99,
      skills,
    });
  }

  if (!progressCodes.length) {
    return new Response("Set the nursery progress codes before downloading a skills workbook.", { status: 400 });
  }

  const ratings: NurseryDsbaBookRating[] = [];
  const codeById = new Map(progressCodes.map((row) => [row.id, row.code]));
  for (let index = 0; index < usable.length; index += 40) {
    const slice = usable.slice(index, index + 40).map((paper) => paper.id);
    const ratingRows = await fetchAll<{
      assessment_id: string;
      student_id: string;
      skill_id: string;
      progress_code_id: string | null;
      numeric_value: number | null;
    }>((from, to) =>
      auth.supabase
        .from("skill_ratings")
        .select("assessment_id, student_id, skill_id, progress_code_id, numeric_value")
        .in("assessment_id", slice)
        .or("progress_code_id.not.is.null,numeric_value.not.is.null")
        .order("assessment_id")
        .range(from, to),
    ).catch(
      () =>
        [] as {
          assessment_id: string;
          student_id: string;
          skill_id: string;
          progress_code_id: string | null;
          numeric_value: number | null;
        }[],
    );
    for (const row of ratingRows) {
      const code = row.progress_code_id
        ? codeById.get(row.progress_code_id) || null
        : row.numeric_value !== null && row.numeric_value !== undefined
          ? String(row.numeric_value)
          : null;
      if (!code) continue;
      ratings.push({
        assessmentId: row.assessment_id,
        studentId: row.student_id,
        skillId: row.skill_id,
        code,
      });
    }
  }

  const bytes = await buildNurseryDsbaWorkbook({
    termId,
    term: termQuery.data?.label || "Current term",
    name: usable[0].name,
    kind: usable[0].kind,
    kindLabel: kindLabel(usable[0].kind),
    heldOn: shortDay(usable[0].held_on),
    heldOnIso: usable[0].held_on || "",
    preparedOn: longDay(kampalaToday()),
    papers: bookPapers,
    pupils: selectedRoll.map((pupil) => ({
      id: pupil.id,
      number: pupil.student_number || "",
      name: pupil.full_name,
      classCode: pupil.class_code || "",
      stream: streamOf(pupil.stream),
      campus: operationalCampus(pupil.campus),
    })),
    ratings,
    progressCodes,
  });
  const labels = [...new Set(bookPapers.map((paper) => paper.label))];
  return workbookResponse(bytes, nurseryDsbaWorkbookFilename(usable[0].name, labels));
}

type TermClassInput = { classCode: string; stream: string; campus: string };

async function prepareTermWorkbookResponse(
  auth: MarksWorkbookAuth,
  body: { termId?: unknown; classes?: unknown; sections?: unknown },
): Promise<Response> {
  const rawSections = body.sections && typeof body.sections === "object"
    ? (body.sections as { cocurricular?: unknown; discipline?: unknown; clubs?: unknown })
    : null;
  const wantCocurricular = rawSections ? rawSections.cocurricular !== false : true;
  const wantDiscipline = rawSections ? rawSections.discipline !== false : true;
  const wantClubs = rawSections ? rawSections.clubs !== false : true;
  if (!wantCocurricular && !wantDiscipline && !wantClubs) {
    return new Response("Choose at least one sheet to include: Co-curricular, Discipline, or Clubs.", { status: 400 });
  }
  const rawClasses = Array.isArray(body.classes) ? body.classes : [];
  const requested: TermClassInput[] = [];
  const seenKeys = new Set<string>();
  for (const entry of rawClasses) {
    if (!entry || typeof entry !== "object") continue;
    const classCode = typeof (entry as { classCode?: unknown }).classCode === "string" ? (entry as { classCode: string }).classCode.trim() : "";
    const stream = streamOf(typeof (entry as { stream?: unknown }).stream === "string" ? (entry as { stream: string }).stream : "");
    const campus = operationalCampus(typeof (entry as { campus?: unknown }).campus === "string" ? (entry as { campus: string }).campus : "");
    if (!classCode || classSection(classCode) !== "primary") continue;
    const key = `${classCode}|${stream}|${campus}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    requested.push({ classCode, stream, campus });
  }
  if (!requested.length) {
    return new Response("Choose at least one primary class.", { status: 400 });
  }
  if (requested.length > 40) {
    return new Response("Choose 40 classes or fewer for one workbook.", { status: 400 });
  }

  let termId = typeof body.termId === "string" && isUuid(body.termId) ? body.termId : "";
  if (!termId) {
    const current = await auth.supabase.from("fee_terms").select("id").eq("is_current", true).maybeSingle();
    termId = current.data?.id ? String(current.data.id) : "";
  }
  if (!termId) {
    return new Response("Ask Accounts to mark a term as current before downloading a sheet.", { status: 400 });
  }

  if (auth.office) {
    try {
      await ensureOtherMarkbooks(auth.supabase, termId, auth.userId);
    } catch {
      /* Continue with available papers. */
    }
  }

  const classCodes = [...new Set(requested.map((entry) => entry.classCode))];
  const [termQuery, catalogueQuery, roll] = await Promise.all([
    auth.supabase.from("fee_terms").select("label").eq("id", termId).maybeSingle(),
    auth.supabase
      .from("subjects")
      .select("id, code, name, section, kind, sort_order, applies_from, applies_to, active, default_skills")
      .eq("active", true),
    loadRoll(auth.supabase, auth.userId, classCodes),
  ]);
  if (catalogueQuery.error) return new Response("The subjects could not be loaded.", { status: 500 });

  const catalogue = ((catalogueQuery.data || []) as Record<string, unknown>[]).map(mapSubject);
  const otherSubjects = catalogue.filter((subject) => subject.active && isCocurricularSubject(subject));
  const otherSubjectIds = otherSubjects.map((subject) => subject.id);

  const otherPapersRaw = otherSubjectIds.length
    ? await fetchAll<PaperRow>((from, to) =>
        auth.supabase
          .from("assessments")
          .select("id, term_id, class_code, stream, campus, subject_id, name, kind, max_score, held_on, status")
          .eq("term_id", termId)
          .in("class_code", classCodes)
          .in("subject_id", otherSubjectIds)
          .order("id")
          .range(from, to),
      )
    : [];

  const classKeyOf = (paper: PaperRow) => `${paper.class_code}|${streamOf(paper.stream)}|${operationalCampus(paper.campus)}`;
  const otherSubjectById = new Map(otherSubjects.map((subject) => [subject.id, subject]));
  const openPapers = otherPapersRaw.filter((paper) => {
    if (!seenKeys.has(classKeyOf(paper))) return false;
    // Only subjects marked Other on the Subjects page that still apply to this class.
    const subject = otherSubjectById.get(paper.subject_id);
    if (!subject || !subjectFits(subject, paper.class_code)) return false;
    if (markbookClosed(paper.status)) return false;
    if (auth.allowedPaperIds && !auth.allowedPaperIds.has(paper.id)) return false;
    return true;
  });

  const selectedRoll = roll.filter((pupil) =>
    seenKeys.has(`${pupil.class_code}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`),
  );
  if (!selectedRoll.length) {
    return new Response("None of the chosen classes have pupils on roll.", { status: 400 });
  }
  const onRollKeys = new Set(
    selectedRoll.map((pupil) => `${pupil.class_code}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`),
  );
  const usable = openPapers.filter((paper) => onRollKeys.has(classKeyOf(paper)));
  if (wantCocurricular && !wantDiscipline && !wantClubs && !usable.length) {
    const anyFits = classCodes.some((code) => otherSubjects.some((subject) => subjectFits(subject, code)));
    return new Response(
      anyFits
        ? "The subjects marked Other for these classes have no open markbooks this term. Unlock them on the class marksheet or set an assessment first."
        : "No subjects are marked Other for the chosen classes. Mark them as Other on the Subjects page first.",
      { status: 400 },
    );
  }
  const pupilIds = [...new Set(selectedRoll.map((pupil) => pupil.id))];

  const conductByStudent = new Map<string, string | null>();
  const clubsByStudent = new Map<string, string | null>();
  const cardPupils = new Set<string>();
  for (let index = 0; index < pupilIds.length; index += 200) {
    const slice = pupilIds.slice(index, index + 200);
    let { data, error } = await auth.supabase
      .from("report_cards")
      .select("student_id, conduct, clubs")
      .eq("term_id", termId)
      .in("student_id", slice);
    if (error && /clubs|42703|schema cache/i.test(error.message)) {
      const fallback = await auth.supabase
        .from("report_cards")
        .select("student_id, conduct")
        .eq("term_id", termId)
        .in("student_id", slice);
      data = (fallback.data || []).map((row) => ({ ...row, clubs: null }));
      error = fallback.error;
    }
    if (error) return new Response("The term behavior ratings could not be loaded.", { status: 500 });
    for (const card of data || []) {
      const sid = String(card.student_id);
      cardPupils.add(sid);
      conductByStudent.set(sid, card.conduct as string | null);
      clubsByStudent.set(sid, normalizeClubsList(card.clubs as string | null));
    }
  }
  try {
    const stored = await loadTermDisciplineMap(auth.supabase, termId, pupilIds);
    for (const [sid, row] of stored) {
      if (cardPupils.has(sid)) continue;
      if (row.conduct) conductByStudent.set(sid, row.conduct);
      if (row.clubs) clubsByStudent.set(sid, row.clubs);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!disciplineSchemaMissing(message)) return new Response("The term behavior ratings could not be loaded.", { status: 500 });
  }

  let activityCommentMap = new Map<string, string>();
  try {
    activityCommentMap = await primaryActivityCommentMapForTerm(auth.supabase, termId, pupilIds);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!/primary_activity_comments|schema cache|does not exist/i.test(message)) {
      return new Response("The Other subject comments could not be loaded.", { status: 500 });
    }
  }
  const activityComments = [...activityCommentMap.entries()].flatMap(([key, comment]) => {
    const split = key.lastIndexOf("|");
    const slot = Number(key.slice(split + 1));
    if (split < 0 || !Number.isInteger(slot) || slot < 1 || !comment.trim()) return [];
    return [{ studentId: key.slice(0, split), slot, comment: comment.trim() }];
  });

  const scores: { assessment_id: string; student_id: string; score: number | null; missed: boolean; skills?: unknown }[] = [];
  for (let index = 0; index < usable.length; index += 80) {
    const slice = usable.slice(index, index + 80).map((paper) => paper.id);
    try {
      scores.push(
        ...(await fetchAll<{ assessment_id: string; student_id: string; score: number | null; missed: boolean; skills?: unknown }>((from, to) =>
          auth.supabase
            .from("assessment_scores")
            .select("assessment_id, student_id, score, missed, skills")
            .in("assessment_id", slice)
            .order("assessment_id")
            .range(from, to),
        )),
      );
    } catch {
      scores.push(
        ...(await fetchAll<{ assessment_id: string; student_id: string; score: number | null; missed: boolean }>((from, to) =>
          auth.supabase
            .from("assessment_scores")
            .select("assessment_id, student_id, score, missed")
            .in("assessment_id", slice)
            .order("assessment_id")
            .range(from, to),
        )),
      );
    }
  }

  const marks: MarksBookScore[] = scores.map((score) => ({
    assessmentId: score.assessment_id,
    studentId: score.student_id,
    score: num(score.score),
    missed: Boolean(score.missed),
    skills: Array.isArray(score.skills)
      ? score.skills
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const label = typeof (item as { label?: unknown }).label === "string" ? (item as { label: string }).label.trim() : "";
            if (!label) return null;
            return { label, acquired: Boolean((item as { acquired?: unknown }).acquired) };
          })
          .filter((item): item is { label: string; acquired: boolean } => Boolean(item))
      : [],
  }));

  const scoreSkillsByPaper = new Map<string, string[]>();
  for (const mark of marks) {
    for (const skill of mark.skills || []) {
      const list = scoreSkillsByPaper.get(mark.assessmentId) || [];
      if (!list.some((label) => label.toLowerCase() === skill.label.toLowerCase())) {
        list.push(skill.label);
        scoreSkillsByPaper.set(mark.assessmentId, list);
      }
    }
  }

  const subjectById = new Map(otherSubjects.map((subject) => [subject.id, subject]));
  const commentSlotsByClass = new Map<string, Map<string, number>>();
  const commentSlotFor = (classCode: string, subjectId: string) => {
    let slots = commentSlotsByClass.get(classCode);
    if (!slots) {
      const ranked = otherSubjects
        .filter((subject) => subjectFits(subject, classCode))
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      slots = new Map(ranked.map((subject, index) => [subject.id, index + 1]));
      commentSlotsByClass.set(classCode, slots);
    }
    return slots.get(subjectId) ?? null;
  };

  const bookPapers: MarksBookPaper[] = usable.map((paper) => {
    const subject = subjectById.get(paper.subject_id);
    const fromCatalogue = subject?.default_skills || [];
    const fromScores = scoreSkillsByPaper.get(paper.id) || [];
    const skills: string[] = [];
    for (const label of [...fromCatalogue, ...fromScores]) {
      if (!skills.some((row) => row.toLowerCase() === label.toLowerCase())) skills.push(label);
      if (skills.length >= 8) break;
    }
    return {
      id: paper.id,
      campus: operationalCampus(paper.campus),
      classCode: paper.class_code,
      className: className(paper.class_code),
      stream: streamOf(paper.stream),
      label: `${classLabel(paper.class_code, paper.stream)} · ${operationalCampus(paper.campus)}`,
      order: classOrder(paper.class_code) ?? 99,
      section: "primary",
      subject: subject?.name || "Subject",
      maxScore: num(paper.max_score) ?? 100,
      sort: subject?.sort_order ?? 0,
      skills,
      skillsFreeText: skills.length === 0,
      subjectId: paper.subject_id,
      commentSlot: commentSlotFor(paper.class_code, paper.subject_id),
      sitting: {
        name: paper.name,
        kind: paper.kind,
        kindLabel: kindLabel(paper.kind),
        heldOn: shortDay(paper.held_on),
        heldOnIso: paper.held_on || "",
      },
    };
  });

  const termClasses: MarksBookTermClass[] = requested
    .filter((entry) => onRollKeys.has(`${entry.classCode}|${entry.stream}|${entry.campus}`))
    .map((entry) => ({
      classCode: entry.classCode,
      className: className(entry.classCode),
      stream: entry.stream,
      campus: entry.campus,
      label: `${classLabel(entry.classCode, entry.stream)} · ${entry.campus}`,
      order: classOrder(entry.classCode) ?? 99,
      section: "primary",
    }));

  const titleParts = [
    wantCocurricular ? "Co-curricular" : "",
    wantDiscipline ? "Discipline" : "",
    wantClubs ? "Clubs" : "",
  ].filter(Boolean);
  const workbookTitle = titleParts.join(", ");

  const bytes = await buildMarksWorkbook({
    termId,
    term: termQuery.data?.label || "Current term",
    name: workbookTitle,
    kind: "term",
    kindLabel: "Term return",
    heldOn: "",
    heldOnIso: "",
    preparedOn: longDay(kampalaToday()),
    mode: "term",
    termSections: {
      cocurricular: wantCocurricular,
      discipline: wantDiscipline,
      clubs: wantClubs,
    },
    termClasses,
    papers: wantCocurricular ? bookPapers : [],
    pupils: selectedRoll.map((pupil) => ({
      id: pupil.id,
      number: pupil.student_number || "",
      name: pupil.full_name,
      classCode: pupil.class_code || "",
      stream: streamOf(pupil.stream),
      campus: operationalCampus(pupil.campus),
      behavior: wantDiscipline ? behaviorRatingForConduct(conductByStudent.get(pupil.id)) : null,
      clubs: wantClubs ? clubsByStudent.get(pupil.id) || null : null,
    })),
    scores: wantCocurricular ? marks : [],
    bands: [],
    activityComments: wantCocurricular ? activityComments : [],
  });

  const labels = termClasses.map((entry) => entry.label);
  const filenameStem = titleParts.join(" and ").replace(/ and ([^ ]+) and /, ", $1 and ");
  return workbookResponse(bytes, marksWorkbookFilename(filenameStem, labels));
}

/** Build the marks Excel response shared by academics office and teacher desks. */
export async function prepareMarksWorkbookResponse(
  request: Request,
  auth: MarksWorkbookAuth,
): Promise<Response> {
  let body: { mode?: unknown; termId?: unknown; classes?: unknown; sections?: unknown; papers?: unknown; includeTermSheets?: unknown };
  try {
    body = await request.json();
  } catch {
    return new Response("Choose at least one subject.", { status: 400 });
  }
  if (body.mode === "term") {
    try {
      return await prepareTermWorkbookResponse(auth, body);
    } catch (error) {
      console.error("[marks-workbook-export:term]", error);
      if (error instanceof MarksBookError) return new Response(error.message, { status: 400 });
      return new Response("The workbook could not be prepared.", { status: 500 });
    }
  }
  const includeTermSheets = body.includeTermSheets !== false;
  const ids = [
    ...new Set(
      (Array.isArray(body.papers) ? body.papers : []).filter(
        (id): id is string => typeof id === "string" && isUuid(id),
      ),
    ),
  ];
  if (!ids.length) return new Response("Choose at least one subject.", { status: 400 });
  if (ids.length > 250) return new Response("Choose 250 markbooks or fewer for one workbook.", { status: 400 });
  if (auth.allowedPaperIds) {
    const denied = ids.filter((id) => !auth.allowedPaperIds!.has(id));
    if (denied.length) return new Response("Those markbooks are not assigned to your desk.", { status: 403 });
  }

  try {
    const primaryPapers: PaperRow[] = [];
    const dsbaPapers: DsbaPaperRow[] = [];
    for (let index = 0; index < ids.length; index += 80) {
      const slice = ids.slice(index, index + 80);
      const [primaryResult, dsbaResult] = await Promise.all([
        auth.supabase
          .from("assessments")
          .select("id, term_id, class_code, stream, campus, subject_id, name, kind, max_score, held_on, status")
          .in("id", slice),
        auth.supabase
          .from("developmental_assessments")
          .select("id, term_id, campus, class_code, stream, name, kind, held_on, status")
          .in("id", slice),
      ]);
      if (primaryResult.error) return new Response("The markbooks could not be loaded.", { status: 500 });
      if (dsbaResult.error && !/developmental_assessments|schema cache|does not exist/i.test(dsbaResult.error.message)) {
        return new Response("The nursery assessments could not be loaded.", { status: 500 });
      }
      primaryPapers.push(...((primaryResult.data || []) as PaperRow[]));
      if (!dsbaResult.error) dsbaPapers.push(...((dsbaResult.data || []) as DsbaPaperRow[]));
    }

    const primaryIds = new Set(primaryPapers.map((paper) => paper.id));
    const dsbaIds = new Set(dsbaPapers.map((paper) => paper.id));
    const unresolved = ids.filter((id) => !primaryIds.has(id) && !dsbaIds.has(id));
    if (unresolved.length) return new Response("Some of those markbooks are no longer on the list.", { status: 400 });
    if (primaryIds.size && dsbaIds.size) {
      return new Response("Choose nursery or primary papers, not both.", { status: 400 });
    }
    if (dsbaIds.size) return await prepareNurseryDsbaWorkbookResponse(auth, ids);

    const papers = primaryPapers;
    const sittingKeyOf = (paper: PaperRow) => `${paper.term_id}|${paper.name}|${paper.kind}|${paper.held_on || ""}`;
    const classKeyOf = (paper: PaperRow) => `${paper.class_code}|${streamOf(paper.stream)}|${operationalCampus(paper.campus)}`;
    const sittings = new Map<string, PaperRow>();
    for (const paper of papers) if (!sittings.has(sittingKeyOf(paper))) sittings.set(sittingKeyOf(paper), paper);
    const multi = sittings.size > 1;
    if (multi) {
      if (new Set(papers.map((paper) => String(paper.term_id))).size !== 1) {
        return new Response("Choose assessments from one term.", { status: 400 });
      }
      if (new Set(papers.map(classKeyOf)).size !== 1) {
        return new Response("Several assessments can be combined for one class at a time.", { status: 400 });
      }
      if (papers.some((paper) => classSection(paper.class_code) !== "primary")) {
        return new Response("Several assessments can be combined for primary classes only.", { status: 400 });
      }
    }

    const termId = String(papers[0].term_id);
    if (auth.office && multi && includeTermSheets) {
      try {
        await ensureOtherMarkbooks(auth.supabase, termId, auth.userId);
      } catch {
        /* Still build from available papers. */
      }
    }

    // Only expand Other (co-curricular) markbooks for multi-assessment workbooks when requested.
    // Single-assessment workbooks stay academic-only; co-curricular, discipline & clubs have their own term workbook.
    if (multi && includeTermSheets && (auth.office || !auth.allowedPaperIds) && shouldExpandOtherMarkbooks(papers.map((paper) => paper.subject_id), includeTermSheets)) {
      const chosenKeys = new Set(papers.map(classKeyOf));
      const { data: kindRows } = await auth.supabase
        .from("subjects")
        .select("id, code, name, section, kind, sort_order, applies_from, applies_to, active, default_skills")
        .eq("active", true);
      const otherById = new Map(
        ((kindRows || []) as Record<string, unknown>[])
          .map(mapSubject)
          .filter((subject) => subject.active && isCocurricularSubject(subject))
          .map((subject) => [subject.id, subject] as const),
      );
      const have = new Set(papers.map((paper) => paper.id));
      // One lookup per assessment so every sitting gets its Other subjects too.
      for (const sample of [...sittings.values()]) {
        const sittingRows = await fetchAll<PaperRow>((from, to) => {
          let query = auth.supabase
            .from("assessments")
            .select("id, term_id, class_code, stream, campus, subject_id, name, kind, max_score, held_on, status")
            .eq("term_id", termId)
            .eq("name", sample.name)
            .eq("kind", sample.kind);
          query = sample.held_on ? query.eq("held_on", sample.held_on) : query.is("held_on", null);
          return query.order("id").range(from, to);
        });
        for (const row of sittingRows) {
          if (have.has(row.id)) continue;
          if (!chosenKeys.has(classKeyOf(row))) continue;
          const otherSubject = otherById.get(row.subject_id);
          if (!otherSubject || !subjectFits(otherSubject, row.class_code)) continue;
          if (auth.allowedPaperIds && !auth.allowedPaperIds.has(row.id)) continue;
          papers.push(row);
          have.add(row.id);
        }
      }
    }

    const open = papers.filter((paper) => !markbookClosed(paper.status));
    if (!open.length) {
      return new Response(
        "Those markbooks are locked. Unlock them on the class marksheet before downloading a sheet.",
        { status: 400 },
      );
    }

    const subjectIds = [...new Set(open.map((paper) => paper.subject_id))];
    const classCodes = [...new Set(open.map((paper) => paper.class_code))];
    const [termQuery, subjectQuery, catalogueQuery, roll, bandsQuery] = await Promise.all([
      auth.supabase.from("fee_terms").select("label").eq("id", termId).maybeSingle(),
      auth.supabase.from("subjects").select("id, name, sort_order, kind, default_skills").in("id", subjectIds),
      auth.supabase.from("subjects").select("id, code, name, section, kind, sort_order, applies_from, applies_to, active, default_skills").eq("active", true),
      loadRoll(auth.supabase, auth.userId, classCodes),
      open.some((paper) => classSection(paper.class_code) === "nursery")
        ? auth.supabase.from("grade_bands").select("*").eq("section", "nursery").order("sort_order")
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (subjectQuery.error) return new Response("The subjects could not be loaded.", { status: 500 });
    if (catalogueQuery.error) return new Response("The subjects could not be loaded.", { status: 500 });
    if (bandsQuery.error) return new Response("The progress bands could not be loaded.", { status: 500 });

    const subjectName = new Map((subjectQuery.data || []).map((subject) => [String(subject.id), String(subject.name)]));
    const subjectOrder = new Map((subjectQuery.data || []).map((subject) => [String(subject.id), num(subject.sort_order) ?? 0]));
    const subjectMeta = new Map(
      (subjectQuery.data || []).map((subject) => {
        let raw = subject.default_skills;
        if (typeof raw === "string") {
          try {
            raw = JSON.parse(raw);
          } catch {
            raw = [];
          }
        }
        const skills = Array.isArray(raw)
          ? raw
              .map((item) => (typeof item === "string" ? item.trim() : ""))
              .filter(Boolean)
              .slice(0, 8)
          : [];
        return [String(subject.id), { kind: String(subject.kind || "core"), skills }] as const;
      }),
    );
    const catalogue = ((catalogueQuery.data || []) as Record<string, unknown>[]).map(mapSubject);
    const commentSlotsByClass = new Map<string, Map<string, number>>();
    const commentSlotFor = (classCode: string, subjectId: string) => {
      let slots = commentSlotsByClass.get(classCode);
      if (!slots) {
        const ranked = catalogue
          .filter((subject) => subject.active && subjectFits(subject, classCode) && isCocurricularSubject(subject))
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
        slots = new Map(ranked.map((subject, index) => [subject.id, index + 1]));
        commentSlotsByClass.set(classCode, slots);
      }
      return slots.get(subjectId) ?? null;
    };
    const onRoll = new Set(roll.map((pupil) => `${pupil.class_code}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`));
    const wantTerm = multi && includeTermSheets;
    const usable = open.filter((paper) => {
      if (!onRoll.has(`${paper.class_code}|${streamOf(paper.stream)}|${operationalCampus(paper.campus)}`)) return false;
      if (isCocurricularSubject(subjectMeta.get(paper.subject_id)?.kind)) {
        if (!wantTerm) return false;
        const subject = catalogue.find((row) => row.id === paper.subject_id);
        if (!subject || !subjectFits(subject, paper.class_code)) return false;
      }
      return true;
    });
    if (!usable.length) return new Response("None of the chosen classes have open academic markbooks with pupils on roll.", { status: 400 });
    const pupilIds = [...new Set(roll.map((pupil) => pupil.id))];
    const conductByStudent = new Map<string, string | null>();
    const clubsByStudent = new Map<string, string | null>();
    const cardPupils = new Set<string>();
    if (wantTerm) {
      for (let index = 0; index < pupilIds.length; index += 200) {
        const slice = pupilIds.slice(index, index + 200);
        let { data, error } = await auth.supabase
          .from("report_cards")
          .select("student_id, conduct, clubs")
          .eq("term_id", termId)
          .in("student_id", slice);
        if (error && /clubs|42703|schema cache/i.test(error.message)) {
          const fallback = await auth.supabase
            .from("report_cards")
            .select("student_id, conduct")
            .eq("term_id", termId)
            .in("student_id", slice);
          data = (fallback.data || []).map((row) => ({ ...row, clubs: null }));
          error = fallback.error;
        }
        if (error) return new Response("The term behavior ratings could not be loaded.", { status: 500 });
        for (const card of data || []) {
          const sid = String(card.student_id);
          cardPupils.add(sid);
          conductByStudent.set(sid, card.conduct as string | null);
          clubsByStudent.set(sid, normalizeClubsList(card.clubs as string | null));
        }
      }
      try {
        const stored = await loadTermDisciplineMap(auth.supabase, termId, pupilIds);
        for (const [sid, row] of stored) {
          if (cardPupils.has(sid)) continue;
          if (row.conduct) conductByStudent.set(sid, row.conduct);
          if (row.clubs) clubsByStudent.set(sid, row.clubs);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!disciplineSchemaMissing(message)) return new Response("The term behavior ratings could not be loaded.", { status: 500 });
      }
    }
    let activityCommentMap = new Map<string, string>();
    if (wantTerm) {
      try {
        activityCommentMap = await primaryActivityCommentMapForTerm(auth.supabase, termId, pupilIds);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/primary_activity_comments|schema cache|does not exist/i.test(message)) {
          return new Response("The Other subject comments could not be loaded.", { status: 500 });
        }
      }
    }
    const activityComments = [...activityCommentMap.entries()].flatMap(([key, comment]) => {
      const split = key.lastIndexOf("|");
      const slot = Number(key.slice(split + 1));
      if (split < 0 || !Number.isInteger(slot) || slot < 1 || !comment.trim()) return [];
      return [{ studentId: key.slice(0, split), slot, comment: comment.trim() }];
    });

    const scores: { assessment_id: string; student_id: string; score: number | null; missed: boolean; skills?: unknown }[] = [];
    for (let index = 0; index < usable.length; index += 80) {
      const slice = usable.slice(index, index + 80).map((paper) => paper.id);
      try {
        scores.push(
          ...(await fetchAll<{ assessment_id: string; student_id: string; score: number | null; missed: boolean; skills?: unknown }>((from, to) =>
            auth.supabase
              .from("assessment_scores")
              .select("assessment_id, student_id, score, missed, skills")
              .in("assessment_id", slice)
              .order("assessment_id")
              .range(from, to),
          )),
        );
      } catch {
        scores.push(
          ...(await fetchAll<{ assessment_id: string; student_id: string; score: number | null; missed: boolean }>((from, to) =>
            auth.supabase
              .from("assessment_scores")
              .select("assessment_id, student_id, score, missed")
              .in("assessment_id", slice)
              .order("assessment_id")
              .range(from, to),
          )),
        );
      }
    }

    const marks: MarksBookScore[] = scores.map((score) => ({
      assessmentId: score.assessment_id,
      studentId: score.student_id,
      score: num(score.score),
      missed: Boolean(score.missed),
      skills: Array.isArray(score.skills)
        ? score.skills
            .map((item) => {
              if (!item || typeof item !== "object") return null;
              const label = typeof (item as { label?: unknown }).label === "string" ? (item as { label: string }).label.trim() : "";
              if (!label) return null;
              return { label, acquired: Boolean((item as { acquired?: unknown }).acquired) };
            })
            .filter((item): item is { label: string; acquired: boolean } => Boolean(item))
        : [],
    }));

    const scoreSkillsByPaper = new Map<string, string[]>();
    for (const mark of marks) {
      for (const skill of mark.skills || []) {
        const list = scoreSkillsByPaper.get(mark.assessmentId) || [];
        if (!list.some((label) => label.toLowerCase() === skill.label.toLowerCase())) {
          list.push(skill.label);
          scoreSkillsByPaper.set(mark.assessmentId, list);
        }
      }
    }

    // Locked or roll-less assessments are dropped above; combine only when several remain.
    const usedSittings = new Set(usable.map(sittingKeyOf));
    const combined = usedSittings.size > 1;
    const first = usable[0];
    const bookPapers: MarksBookPaper[] = usable.map((paper) => {
      const meta = subjectMeta.get(paper.subject_id);
      const other = isCocurricularSubject(meta?.kind);
      const fromCatalogue = other ? meta?.skills || [] : [];
      const fromScores = other ? scoreSkillsByPaper.get(paper.id) || [] : [];
      const skills: string[] = [];
      for (const label of [...fromCatalogue, ...fromScores]) {
        if (!skills.some((row) => row.toLowerCase() === label.toLowerCase())) skills.push(label);
        if (skills.length >= 8) break;
      }
      return {
        id: paper.id,
        campus: operationalCampus(paper.campus),
        classCode: paper.class_code,
        className: className(paper.class_code),
        stream: streamOf(paper.stream),
        label: `${classLabel(paper.class_code, paper.stream)} · ${operationalCampus(paper.campus)}`,
        order: classOrder(paper.class_code) ?? 99,
        section: classSection(paper.class_code),
        subject: subjectName.get(paper.subject_id) || "Subject",
        maxScore: num(paper.max_score) ?? 100,
        sort: subjectOrder.get(paper.subject_id) ?? 0,
        skills,
        skillsFreeText: other && skills.length === 0,
        subjectId: paper.subject_id,
        commentSlot: classSection(paper.class_code) === "primary" ? commentSlotFor(paper.class_code, paper.subject_id) : null,
        ...(combined
          ? {
              sitting: {
                name: paper.name,
                kind: paper.kind,
                kindLabel: kindLabel(paper.kind),
                heldOn: shortDay(paper.held_on),
                heldOnIso: paper.held_on || "",
              },
            }
          : {}),
      };
    });
    const bands: MarksBookBand[] = ((bandsQuery.data || []) as Record<string, unknown>[]).map(mapBand).map((band) => ({
      label: band.label,
      min: band.min_score,
      max: band.max_score,
      midpoint: bandMidpoint(band),
    }));
    const sheetCount = `${usedSittings.size} assessments`;
    const classHeading = classLabel(first.class_code, first.stream);
    const workbookName = combined ? `${classHeading} - ${sheetCount}` : first.name;
    const bytes = await buildMarksWorkbook({
      termId,
      term: termQuery.data?.label || "Current term",
      name: workbookName,
      kind: first.kind,
      kindLabel: kindLabel(first.kind),
      heldOn: shortDay(first.held_on),
      heldOnIso: first.held_on || "",
      preparedOn: longDay(kampalaToday()),
      mode: combined ? "multi" : "assessment",
      includeTermSheets: combined ? includeTermSheets : false,
      papers: bookPapers,
      pupils: roll.map((pupil) => ({
        id: pupil.id,
        number: pupil.student_number || "",
        name: pupil.full_name,
        classCode: pupil.class_code || "",
        stream: streamOf(pupil.stream),
        campus: operationalCampus(pupil.campus),
        behavior: behaviorRatingForConduct(conductByStudent.get(pupil.id)),
        clubs: clubsByStudent.get(pupil.id) || null,
      })),
      scores: marks,
      bands,
      activityComments,
    });
    const labels = [...new Set(bookPapers.map((paper) => paper.label))];
    if (combined) return workbookResponse(bytes, marksWorkbookFilename(classHeading, [sheetCount]));
    return workbookResponse(bytes, marksWorkbookFilename(first.name, labels));
  } catch (error) {
    console.error("[marks-workbook-export]", error);
    if (error instanceof MarksBookError || error instanceof NurseryDsbaBookError) {
      return new Response(error.message, { status: 400 });
    }
    // Never rethrow - Next turns uncaught route errors into HTML 500 pages that
    // the Assessments UI can only show as a generic "could not be prepared" message.
    return new Response("The workbook could not be prepared.", { status: 500 });
  }
}
