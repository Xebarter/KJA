"use server";

import { ACADEMICS_BASE, bandMidpoint, classLabel, classSection, conductForBehaviorRating, kindLabel, logAcademics, mapBand, mapSubject, markbookClosed, num, streamOf, subjectFits } from "@/lib/academics";
import { requireAcademics } from "@/lib/academics-access";
import { refreshAcademics } from "@/lib/academics-refresh";
import { loadRoll } from "@/lib/academics-roll";
import { operationalCampus } from "@/lib/campuses";
import { mergeActivitySkills } from "@/lib/comment-engine/skills";
import { MarksBookError, interpretMark, parseMarksWorkbook } from "@/lib/marks-workbook";
import {
  mirrorPrimaryActivityCommentsOntoSlots,
  upsertPrimaryActivityComments,
} from "@/lib/primary-report-comments";
import { isCocurricularSubject } from "@/lib/subject-kind";
import {
  loadDivisionCatalogue,
  nurseryDivision,
  parseSkillNumericValue,
  type ProgressCodeRow,
  type SkillValueKind,
} from "@/lib/nursery-dsba";
import {
  detectNurseryDsbaWorkbook,
  NurseryDsbaBookError,
  parseNurseryDsbaWorkbook,
  resolveNurseryProgressCode,
} from "@/lib/nursery-dsba-workbook";
import { isUuid } from "@/lib/students";
import { normalizeClubsList } from "@/lib/report-clubs";

export type MarksPreview = {
  name: string;
  detail: string;
  sheets: { label: string; subjects: string[]; scores: number; missed: number; cleared: number; behavior?: number; clubs?: number; comments?: number }[];
  warnings: string[];
  issues: { where: string; message: string }[];
  issueCount: number;
  ready: number;
  behavior?: number;
  clubs?: number;
  comments?: number;
  /** When true, preview copy talks about progress codes instead of marks. */
  nursery?: boolean;
};

export type MarksImportResult = { error?: string; ok?: string; preview?: MarksPreview };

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

function shortDay(iso: string | null) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "";
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function nf(value: number) {
  return value.toLocaleString("en-GB");
}

async function importNurseryDsba(
  auth: Exclude<Awaited<ReturnType<typeof requireAcademics>>, { error: string }>,
  formData: FormData,
  bytes: Buffer,
): Promise<MarksImportResult> {
  let parsed: Awaited<ReturnType<typeof parseNurseryDsbaWorkbook>>;
  try {
    parsed = await parseNurseryDsbaWorkbook(bytes);
  } catch (error) {
    return {
      error: error instanceof NurseryDsbaBookError
        ? error.message
        : "That file could not be read. Download a fresh workbook from this page.",
    };
  }

  const ids = parsed.assessmentIds.filter(isUuid);
  const papers: DsbaPaperRow[] = [];
  for (let index = 0; index < ids.length; index += 80) {
    const slice = ids.slice(index, index + 80);
    const result = await auth.supabase
      .from("developmental_assessments")
      .select("id, term_id, campus, class_code, stream, name, kind, held_on, status")
      .in("id", slice);
    if (result.error) return { error: "The nursery assessments in this workbook could not be checked." };
    papers.push(...((result.data || []) as DsbaPaperRow[]));
  }
  if (!papers.length) return { error: "This workbook does not match any nursery assessments still on the list." };
  const signature = new Set(papers.map((paper) => `${paper.term_id}|${paper.name}|${paper.kind}|${paper.held_on || ""}`));
  if (signature.size !== 1) return { error: "This workbook mixes more than one assessment. Download a fresh sheet." };

  if (!auth.office) {
    if (!auth.staffId) return { error: "This account is not a teacher sign-in." };
    const termId = papers[0].term_id;
    const posts = await auth.supabase
      .from("class_teachers")
      .select("class_code, stream, campus")
      .eq("term_id", termId)
      .eq("staff_id", auth.staffId);
    if (posts.error) return { error: posts.error.message };
    const allowed = new Set(
      (posts.data || []).map((row) => `${row.class_code}|${streamOf(row.stream as string | null)}`),
    );
    const mine = papers.filter((paper) => allowed.has(`${paper.class_code}|${streamOf(paper.stream)}`));
    if (!mine.length) return { error: "None of the nursery classes in this workbook are assigned to you." };
    if (mine.length !== papers.length) {
      return { error: "This workbook includes nursery classes you do not lead. Download a sheet for your class instead." };
    }
  }

  const roll = await loadRoll(auth.supabase, auth.user.id, undefined, auth.office ? auth.campuses : undefined);
  const byPaper = new Map(papers.map((paper) => [paper.id, paper]));
  const byPupil = new Map(roll.map((pupil) => [pupil.id, pupil]));
  const sample = papers[0];

  const progressCodes: ProgressCodeRow[] = [];
  const skillKindById = new Map<string, SkillValueKind>();
  const seenScales = new Set<string>();
  for (const paper of papers) {
    const divisionId = nurseryDivision(paper.class_code);
    if (!divisionId || seenScales.has(divisionId)) continue;
    seenScales.add(divisionId);
    const catalogue = await loadDivisionCatalogue(auth.supabase, divisionId);
    if ("error" in catalogue && catalogue.error) return { error: catalogue.error };
    const codes = "progressCodes" in catalogue ? catalogue.progressCodes ?? [] : [];
    for (const code of codes) {
      if (!progressCodes.some((row) => row.id === code.id)) progressCodes.push(code);
    }
    const skills = "skills" in catalogue ? catalogue.skills ?? [] : [];
    for (const skill of skills) {
      skillKindById.set(skill.id, skill.value_kind === "number" ? "number" : "progress_code");
    }
  }

  const warnings: string[] = [];
  const warned = new Set<string>();
  const issues = parsed.issues.map((issue) => ({
    where: [issue.sheet, issue.cell, issue.pupil].filter(Boolean).join(" · "),
    message: issue.message,
  }));
  let issueCount = parsed.issueCount;
  const problem = (where: string, message: string) => {
    issueCount += 1;
    if (issues.length < 40) issues.push({ where, message });
  };
  for (const gap of parsed.missing) {
    warnings.push(
      gap.count === 1
        ? `${gap.label} is missing 1 pupil from the downloaded roll. Their saved codes stay as they are.`
        : `${gap.label} is missing ${nf(gap.count)} pupils from the downloaded roll. Their saved codes stay as they are.`,
    );
  }

  const tally = new Map(
    parsed.sheets.map((sheet) => [
      sheet.name,
      {
        label: sheet.label,
        subjects: [`${sheet.skillCount} ${sheet.skillCount === 1 ? "skill" : "skills"}`],
        scores: 0,
        missed: 0,
        cleared: 0,
      },
    ]),
  );

  const rows: {
    assessment_id: string;
    student_id: string;
    skill_id: string;
    progress_code_id: string | null;
    numeric_value: number | null;
    note: string | null;
  }[] = [];
  const seen = new Set<string>();

  for (const entry of parsed.entries) {
    const where = [entry.label, entry.cell, entry.pupil].filter(Boolean).join(" · ");
    const paper = byPaper.get(entry.assessmentId);
    if (!paper) {
      problem(where, "This nursery assessment is no longer on the list.");
      continue;
    }
    const label = classLabel(paper.class_code, paper.stream);
    if (markbookClosed(paper.status)) {
      const warning = `${label} is locked, so those skill values were left unchanged.`;
      if (!warned.has(warning)) {
        warned.add(warning);
        warnings.push(warning);
      }
      continue;
    }
    const key = `${paper.id}|${entry.studentId}|${entry.skillId}`;
    if (seen.has(key)) {
      problem(where, `${entry.pupil || "This pupil"} has two values for the same skill.`);
      continue;
    }
    const pupil = byPupil.get(entry.studentId);
    if (!pupil) {
      problem(where, `${entry.pupil || "This pupil"} is not on the active roll.`);
      continue;
    }
    if ((pupil.class_code || "") !== paper.class_code || streamOf(pupil.stream) !== streamOf(paper.stream)) {
      problem(where, `${pupil.full_name} is now in ${classLabel(pupil.class_code, pupil.stream)}, so this value was not taken.`);
      continue;
    }
    const valueKind = skillKindById.get(entry.skillId) || "progress_code";
    const upper = entry.raw.trim().toUpperCase();
    const clearing = upper === "CLEAR" || upper === "REMOVE";
    seen.add(key);
    const bucket = tally.get(entry.sheet);
    if (clearing) {
      rows.push({
        assessment_id: paper.id,
        student_id: entry.studentId,
        skill_id: entry.skillId,
        progress_code_id: null,
        numeric_value: null,
        note: null,
      });
      if (bucket) bucket.cleared += 1;
      continue;
    }
    if (valueKind === "number") {
      const numeric = parseSkillNumericValue(entry.raw);
      if (numeric === null) {
        problem(where, "Enter a whole number (for example 50), CLEAR, or leave blank.");
        continue;
      }
      rows.push({
        assessment_id: paper.id,
        student_id: entry.studentId,
        skill_id: entry.skillId,
        progress_code_id: null,
        numeric_value: numeric,
        note: null,
      });
      if (bucket) bucket.scores += 1;
      continue;
    }
    const decision = resolveNurseryProgressCode(entry.raw, progressCodes);
    if (decision.kind === "bad") {
      problem(where, decision.message);
      continue;
    }
    if (decision.kind === "clear") {
      rows.push({
        assessment_id: paper.id,
        student_id: entry.studentId,
        skill_id: entry.skillId,
        progress_code_id: null,
        numeric_value: null,
        note: null,
      });
      if (bucket) bucket.cleared += 1;
    } else {
      rows.push({
        assessment_id: paper.id,
        student_id: entry.studentId,
        skill_id: entry.skillId,
        progress_code_id: decision.codeId,
        numeric_value: null,
        note: null,
      });
      if (bucket) bucket.scores += 1;
    }
  }

  const preview: MarksPreview = {
    name: sample.name,
    detail: [kindLabel(sample.kind), shortDay(sample.held_on)].filter(Boolean).join(" · "),
    sheets: [...tally.values()],
    warnings,
    issues,
    issueCount,
    ready: rows.length,
    nursery: true,
  };
  if (formData.get("intent") !== "commit") return { preview };
  if (issueCount) return { preview };
  if (!rows.length) {
    return {
      preview,
      error: warnings[0] || "The workbook has no skill values to save. Enter a progress code or number, or CLEAR, then upload it again.",
    };
  }

  let saved = 0;
  for (let index = 0; index < rows.length; index += 200) {
    const slice = rows.slice(index, index + 200);
    const { error } = await auth.supabase.from("skill_ratings").upsert(slice, {
      onConflict: "assessment_id,student_id,skill_id",
    });
    if (error) {
      return {
        error: saved
          ? "Some skill values were saved, then the upload stopped. Check the assessments and upload the file again."
          : error.message,
      };
    }
    saved += slice.length;
  }

  const filled = (row: { progress_code_id: string | null; numeric_value: number | null }) =>
    Boolean(row.progress_code_id || (row.numeric_value !== null && row.numeric_value !== undefined));
  const submitIds = [...new Set(rows.filter(filled).map((row) => row.assessment_id))];
  for (let index = 0; index < submitIds.length; index += 80) {
    const slice = submitIds.slice(index, index + 80);
    const { error } = await auth.supabase
      .from("developmental_assessments")
      .update({ status: "submitted" })
      .in("id", slice)
      .eq("status", "open");
    if (error) {
      return {
        error: "The skill values were saved, but they could not be submitted. Open the developmental markbook and approve when ready.",
      };
    }
  }

  const coded = rows.filter(filled).length;
  const cleared = rows.filter((row) => !filled(row)).length;
  const lead = coded
    ? `Submitted ${nf(coded)} ${coded === 1 ? "skill value" : "skill values"} for ${sample.name}.`
    : `Updated ${sample.name}.`;
  const extra = [
    cleared ? `${nf(cleared)} ${cleared === 1 ? "saved value was" : "saved values were"} cleared.` : "",
    submitIds.length
      ? auth.office
        ? "They are submitted on the class marksheet."
        : "They are submitted for the office to approve."
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  await logAcademics(auth.supabase, auth.user.id, {
    kind: "marks",
    body: submitIds.length
      ? `Submitted nursery skill values for ${sample.name} from a workbook (${nf(rows.length)} ${rows.length === 1 ? "cell" : "cells"}).`
      : `Uploaded nursery skill values for ${sample.name} (${nf(rows.length)} ${rows.length === 1 ? "cell" : "cells"}).`,
  });
  refreshAcademics(
    `${ACADEMICS_BASE}/assessments`,
    `${ACADEMICS_BASE}/assessments/marksheet`,
    `/teacher/marksheet`,
    `/teacher/assessments`,
  );
  return { ok: extra ? `${lead} ${extra}` : lead };
}

export async function importMarks(formData: FormData): Promise<MarksImportResult> {
  const auth = await requireAcademics("assessments");
  if ("error" in auth) return { error: auth.error };
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the completed marks workbook." };
  if (file.size > 8 * 1024 * 1024) return { error: "That workbook is too large." };
  if (!file.name.toLowerCase().endsWith(".xlsx")) return { error: "Upload the Excel workbook (.xlsx) downloaded from this page." };

  const bytes = Buffer.from(await file.arrayBuffer());
  if (await detectNurseryDsbaWorkbook(bytes)) {
    return importNurseryDsba(auth, formData, bytes);
  }

  let parsed: Awaited<ReturnType<typeof parseMarksWorkbook>>;
  try {
    parsed = await parseMarksWorkbook(bytes);
  } catch (error) {
    return { error: error instanceof MarksBookError ? error.message : "That file could not be read. Download a fresh workbook from this page." };
  }

  const ids = parsed.paperIds.filter(isUuid);
  const papers: PaperRow[] = [];
  for (let index = 0; index < ids.length; index += 80) {
    const slice = ids.slice(index, index + 80);
    const result = await auth.supabase.from("assessments").select("id, term_id, class_code, stream, campus, subject_id, name, kind, max_score, held_on, status").in("id", slice);
    if (result.error) return { error: "The markbooks in this workbook could not be checked." };
    papers.push(...((result.data || []) as PaperRow[]));
  }
  if (!papers.length) return { error: "This workbook does not match any markbooks still on the list." };
  // Several assessments are fine when they are for one term (the multi-assessment class workbook).
  if (new Set(papers.map((paper) => String(paper.term_id))).size !== 1) {
    return { error: "This workbook mixes more than one term. Download a fresh sheet." };
  }
  const sittings = new Map<string, string>();
  for (const paper of papers) sittings.set(`${paper.term_id}|${paper.name}|${paper.kind}|${paper.held_on || ""}`, paper.name);
  const combined = sittings.size > 1;

  let classTeacherKeys: Set<string> | null = null;
  if (!auth.office) {
    if (!auth.staffId) return { error: "This account is not a teacher sign-in." };
    const termId = papers[0].term_id;
    const [subjectPosts, classPosts] = await Promise.all([
      auth.supabase
        .from("subject_teachers")
        .select("class_code, stream, campus, subject_id")
        .eq("term_id", termId)
        .eq("staff_id", auth.staffId),
      auth.supabase
        .from("class_teachers")
        .select("class_code, stream, campus")
        .eq("term_id", termId)
        .eq("staff_id", auth.staffId),
    ]);
    if (subjectPosts.error) return { error: subjectPosts.error.message };
    if (classPosts.error) return { error: classPosts.error.message };
    const allowedSubjects = new Set(
      (subjectPosts.data || []).map((row) => `${row.class_code}|${streamOf(row.stream as string | null)}|${operationalCampus(row.campus as string | null)}|${row.subject_id}`),
    );
    const allowedClasses = new Set(
      (classPosts.data || []).map((row) => `${row.class_code}|${streamOf(row.stream as string | null)}|${operationalCampus(row.campus as string | null)}`),
    );
    classTeacherKeys = allowedClasses;
    const mine = papers.filter((paper) => {
      const classKey = `${paper.class_code}|${streamOf(paper.stream)}|${operationalCampus(paper.campus)}`;
      return allowedClasses.has(classKey) || allowedSubjects.has(`${classKey}|${paper.subject_id}`);
    });
    if (!mine.length) return { error: "None of the markbooks in this workbook are assigned to your desk." };
    if (mine.length !== papers.length) {
      return { error: "This workbook includes subjects you do not teach. Download a sheet from your teacher desk instead." };
    }
  }

  const nursery = papers.some((paper) => classSection(paper.class_code) === "nursery");
  const [roll, bandsQuery] = await Promise.all([
    loadRoll(auth.supabase, auth.user.id, undefined, auth.office ? auth.campuses : undefined),
    nursery
      ? auth.supabase.from("grade_bands").select("*").eq("section", "nursery").order("sort_order")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (bandsQuery.error) return { error: "The progress bands could not be loaded." };
  const bands = ((bandsQuery.data || []) as Record<string, unknown>[]).map(mapBand).map((band) => ({ label: band.label, midpoint: bandMidpoint(band) }));
  const byPaper = new Map(papers.map((paper) => [paper.id, paper]));
  const byPupil = new Map(roll.map((pupil) => [pupil.id, pupil]));
  const sample = papers[0];
  const assessmentName = combined ? `${sittings.size} assessments` : sample.name;
  const warnings: string[] = [];
  const warned = new Set<string>();
  const issues = parsed.issues.map((issue) => ({
    where: [issue.sheet, issue.cell, issue.pupil].filter(Boolean).join(" · "),
    message: issue.message,
  }));
  let issueCount = parsed.issueCount;
  const problem = (where: string, message: string) => {
    issueCount += 1;
    if (issues.length < 40) issues.push({ where, message });
  };
  for (const gap of parsed.missing) {
    warnings.push(gap.count === 1
      ? `${gap.label} is missing 1 pupil from the downloaded roll. That saved mark stays as it is.`
      : `${gap.label} is missing ${nf(gap.count)} pupils from the downloaded roll. Their saved marks stay as they are.`);
  }

  const tally = new Map(parsed.sheets.map((sheet) => [sheet.name, { label: sheet.label, subjects: sheet.subjects, scores: 0, missed: 0, cleared: 0, behavior: 0, clubs: 0, comments: 0 }]));
  const rows: { assessment_id: string; student_id: string; score: number | null; missed: boolean; skills?: { label: string; acquired: boolean }[] }[] = [];
  const behaviorRows: { studentId: string; conduct: string | null; sheet: string; pupil: string }[] = [];
  const clubRows: { studentId: string; clubs: string | null; sheet: string; pupil: string }[] = [];
  const seenBehaviors = new Set<string>();
  const seenClubs = new Set<string>();
  const seen = new Set<string>();
  const acquiredBy = new Map<string, string[]>();
  const taughtBySubject = new Map<string, string[]>();
  {
    const subjectIds = [...new Set(papers.map((paper) => paper.subject_id))];
    for (let index = 0; index < subjectIds.length; index += 80) {
      const slice = subjectIds.slice(index, index + 80);
      const result = await auth.supabase.from("subjects").select("id, default_skills").in("id", slice);
      for (const subject of result.data || []) {
        const skills = Array.isArray(subject.default_skills)
          ? subject.default_skills.map((item) => typeof item === "string" ? item.trim() : "").filter(Boolean).slice(0, 8)
          : [];
        taughtBySubject.set(String(subject.id), skills);
      }
    }
  }

  for (const entry of parsed.entries) {
    if (!entry.skillLabel) continue;
    const key = `${entry.paperId}|${entry.studentId}`;
    const list = acquiredBy.get(key) || [];
    list.push(entry.skillLabel);
    acquiredBy.set(key, list);
  }

  for (const entry of parsed.entries) {
    if (entry.skillLabel) continue;
    const where = [entry.label, entry.cell, entry.pupil].filter(Boolean).join(" · ");
    const paper = byPaper.get(entry.paperId);
    if (!paper) {
      problem(where, "This markbook is no longer on the list.");
      continue;
    }
    const label = classLabel(paper.class_code, paper.stream);
    if (markbookClosed(paper.status)) {
      const warning = `${entry.subject} for ${label} is locked, so those cells were left unchanged.`;
      if (!warned.has(warning)) {
        warned.add(warning);
        warnings.push(warning);
      }
      continue;
    }
    if (seen.has(`${paper.id}|${entry.studentId}`)) {
      problem(where, `${entry.pupil || "This pupil"} has two marks for ${entry.subject}.`);
      continue;
    }
    const pupil = byPupil.get(entry.studentId);
    if (!pupil) {
      problem(where, `${entry.pupil || "This pupil"} is not on the active roll.`);
      continue;
    }
    if (
      (pupil.class_code || "") !== paper.class_code ||
      streamOf(pupil.stream) !== streamOf(paper.stream) ||
      operationalCampus(pupil.campus) !== operationalCampus(paper.campus)
    ) {
      problem(where, `${pupil.full_name} is now in ${classLabel(pupil.class_code, pupil.stream)} at ${operationalCampus(pupil.campus)}, so this mark was not taken.`);
      continue;
    }
    const nurseryPaper = classSection(paper.class_code) === "nursery";
    const decision = interpretMark(entry.raw, nurseryPaper, num(paper.max_score) ?? 100, bands);
    if (decision.kind === "bad") {
      problem(where, decision.message);
      continue;
    }
    seen.add(`${paper.id}|${entry.studentId}`);
    const bucket = tally.get(entry.sheet);
    const taught = taughtBySubject.get(paper.subject_id) || [];
    const acquired = acquiredBy.get(`${paper.id}|${entry.studentId}`) || [];
    const skills = taught.length || acquired.length ? mergeActivitySkills(taught.length ? taught : acquired, acquired) : undefined;
    if (decision.kind === "missed") {
      rows.push({ assessment_id: paper.id, student_id: entry.studentId, score: null, missed: true, skills });
      if (bucket) bucket.missed += 1;
    } else if (decision.kind === "clear") {
      rows.push({ assessment_id: paper.id, student_id: entry.studentId, score: null, missed: false, skills });
      if (bucket) bucket.cleared += 1;
    } else {
      rows.push({ assessment_id: paper.id, student_id: entry.studentId, score: decision.score, missed: false, skills });
      if (bucket) bucket.scores += 1;
    }
  }

  for (const [key, acquired] of acquiredBy) {
    if (seen.has(key)) continue;
    const [paperId, studentId] = key.split("|");
    const paper = byPaper.get(paperId);
    if (!paper || markbookClosed(paper.status)) continue;
    const pupil = byPupil.get(studentId);
    if (!pupil) continue;
    const taught = taughtBySubject.get(paper.subject_id) || [];
    const skills = mergeActivitySkills(taught.length ? taught : acquired, acquired);
    const existing = await auth.supabase
      .from("assessment_scores")
      .select("score, missed")
      .eq("assessment_id", paperId)
      .eq("student_id", studentId)
      .maybeSingle();
    rows.push({
      assessment_id: paperId,
      student_id: studentId,
      score: existing.data ? num(existing.data.score) : null,
      missed: Boolean(existing.data?.missed),
      skills,
    });
    seen.add(key);
  }

  for (const entry of parsed.behaviors) {
    const where = [entry.label, entry.cell, entry.pupil].filter(Boolean).join(" · ");
    const pupil = byPupil.get(entry.studentId);
    if (!pupil) {
      problem(where, `${entry.pupil || "This pupil"} is not on the active roll.`);
      continue;
    }
    if (seenBehaviors.has(entry.studentId)) {
      problem(where, `${entry.pupil || "This pupil"} has two behavior ratings in this workbook.`);
      continue;
    }
    if (!auth.office) {
      const classKey = `${pupil.class_code || ""}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`;
      if (!classTeacherKeys?.has(classKey)) {
        problem(where, "Only the pupil’s class teacher or Academics office can save a term behavior rating.");
        continue;
      }
    }
    const token = entry.raw.trim().toUpperCase();
    const conduct = token === "CLEAR" || token === "REMOVE" ? null : conductForBehaviorRating(token);
    if (conduct === null && token !== "CLEAR" && token !== "REMOVE") {
      problem(where, "Choose A (Excellent), B (Good), C (Fair), D (Needs Help), or CLEAR.");
      continue;
    }
    seenBehaviors.add(entry.studentId);
    behaviorRows.push({ studentId: entry.studentId, conduct, sheet: entry.sheet, pupil: entry.pupil });
    const bucket = tally.get(entry.sheet);
    if (bucket) bucket.behavior += 1;
  }

  for (const entry of parsed.clubs || []) {
    const where = [entry.label, entry.cell, entry.pupil].filter(Boolean).join(" · ");
    const pupil = byPupil.get(entry.studentId);
    if (!pupil) {
      problem(where, `${entry.pupil || "This pupil"} is not on the active roll.`);
      continue;
    }
    if (seenClubs.has(entry.studentId)) {
      problem(where, `${entry.pupil || "This pupil"} has two clubs entries in this workbook.`);
      continue;
    }
    if (!auth.office) {
      const classKey = `${pupil.class_code || ""}|${streamOf(pupil.stream)}|${operationalCampus(pupil.campus)}`;
      if (!classTeacherKeys?.has(classKey)) {
        problem(where, "Only the pupil’s class teacher or Academics office can save term clubs.");
        continue;
      }
    }
    const token = entry.raw.trim().toUpperCase();
    const clearing = token === "CLEAR" || token === "REMOVE";
    const clubs = clearing ? null : normalizeClubsList(entry.raw);
    if (!clearing && !clubs) continue;
    seenClubs.add(entry.studentId);
    clubRows.push({ studentId: entry.studentId, clubs, sheet: entry.sheet, pupil: entry.pupil });
    const bucket = tally.get(entry.sheet);
    if (bucket) bucket.clubs += 1;
  }

  if (behaviorRows.length || clubRows.length) {
    const studentIds = [...new Set([...behaviorRows.map((entry) => entry.studentId), ...clubRows.map((entry) => entry.studentId)])];
    const cards = await auth.supabase
      .from("report_cards")
      .select("student_id, status")
      .eq("term_id", sample.term_id)
      .in("student_id", studentIds);
    if (cards.error) return { error: "The term report-card behavior records could not be checked." };
    const cardsByStudent = new Map((cards.data || []).map((card) => [String(card.student_id), String(card.status || "")]));
    const checked = new Set<string>();
    for (const entry of [...behaviorRows, ...clubRows]) {
      if (checked.has(entry.studentId)) continue;
      checked.add(entry.studentId);
      const status = cardsByStudent.get(entry.studentId);
      const where = [entry.sheet, entry.pupil].filter(Boolean).join(" · ");
      if (!status) {
        problem(where, "A report card has not been created for this pupil and term. Ask the Academics office to prepare the term reports first.");
      } else if (!auth.office && status !== "draft" && status !== "approved") {
        problem(where, "This pupil’s published report card cannot be changed from a workbook.");
      }
    }
  }

  const commentSaves: {
    student_id: string;
    term_id: string;
    campus: string | null;
    class_code: string | null;
    stream: string | null;
    slot: number;
    subject_id: string;
    activity_name: string;
    comment: string | null;
    updated_by: string;
    sheet: string;
  }[] = [];
  if (parsed.comments.length) {
    const catalogueResult = await auth.supabase
      .from("subjects")
      .select("id, code, name, section, kind, sort_order, applies_from, applies_to, active, default_skills")
      .eq("active", true);
    if (catalogueResult.error) return { error: "The Other subjects could not be checked." };
    const catalogue = ((catalogueResult.data || []) as Record<string, unknown>[]).map(mapSubject);
    const slotsByClass = new Map<string, Map<string, number>>();
    const slotFor = (classCode: string, subjectId: string) => {
      let slots = slotsByClass.get(classCode);
      if (!slots) {
        const ranked = catalogue
          .filter((subject) => subject.active && subjectFits(subject, classCode) && isCocurricularSubject(subject))
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
        slots = new Map(ranked.map((subject, index) => [subject.id, index + 1]));
        slotsByClass.set(classCode, slots);
      }
      return slots.get(subjectId) || 0;
    };
    const commentStudentIds = [...new Set(parsed.comments.map((entry) => entry.studentId))];
    const commentCards = await auth.supabase
      .from("report_cards")
      .select("student_id, status")
      .eq("term_id", sample.term_id)
      .in("student_id", commentStudentIds);
    if (commentCards.error) return { error: "The term report cards could not be checked." };
    const statusByStudent = new Map((commentCards.data || []).map((card) => [String(card.student_id), String(card.status || "")]));
    const seenComments = new Set<string>();
    for (const entry of parsed.comments) {
      const where = [entry.label, entry.cell, entry.pupil].filter(Boolean).join(" · ");
      const paper = byPaper.get(entry.paperId);
      if (!paper) {
        problem(where, "This markbook is no longer on the list.");
        continue;
      }
      const label = classLabel(paper.class_code, paper.stream);
      if (markbookClosed(paper.status)) {
        const warning = `${entry.subject} for ${label} is locked, so that comment was left unchanged.`;
        if (!warned.has(warning)) {
          warned.add(warning);
          warnings.push(warning);
        }
        continue;
      }
      const pupil = byPupil.get(entry.studentId);
      if (!pupil) {
        problem(where, `${entry.pupil || "This pupil"} is not on the active roll.`);
        continue;
      }
      if (
        (pupil.class_code || "") !== paper.class_code ||
        streamOf(pupil.stream) !== streamOf(paper.stream) ||
        operationalCampus(pupil.campus) !== operationalCampus(paper.campus)
      ) {
        problem(where, `${pupil.full_name} is now in ${classLabel(pupil.class_code, pupil.stream)} at ${operationalCampus(pupil.campus)}, so this comment was not taken.`);
        continue;
      }
      if (statusByStudent.get(entry.studentId) === "published") {
        problem(where, "This pupil’s published report card cannot be changed from a workbook.");
        continue;
      }
      const slot = slotFor(paper.class_code, paper.subject_id);
      if (!slot) {
        problem(where, `${entry.subject} is no longer one of the four Other subjects on the report card. Download a fresh workbook.`);
        continue;
      }
      const key = `${entry.studentId}|${slot}`;
      if (seenComments.has(key)) {
        problem(where, `${entry.pupil || "This pupil"} has two comments for ${entry.subject}.`);
        continue;
      }
      seenComments.add(key);
      const clearing = /^(clear|remove)$/i.test(entry.raw.trim());
      commentSaves.push({
        student_id: entry.studentId,
        term_id: sample.term_id,
        campus: pupil.campus,
        class_code: pupil.class_code,
        stream: pupil.stream,
        slot,
        subject_id: paper.subject_id,
        activity_name: entry.subject,
        comment: clearing ? null : entry.raw.trim().slice(0, 500),
        updated_by: auth.user.id,
        sheet: entry.sheet,
      });
      const bucket = tally.get(entry.sheet);
      if (bucket) bucket.comments += 1;
    }
  }

  const preview: MarksPreview = {
    name: assessmentName,
    detail: combined
      ? [...new Set(sittings.values())].join(", ")
      : [kindLabel(sample.kind), shortDay(sample.held_on)].filter(Boolean).join(" · "),
    sheets: [...tally.values()],
    warnings,
    issues,
    issueCount,
    ready: rows.length + behaviorRows.length + clubRows.length + commentSaves.length,
    behavior: behaviorRows.length,
    clubs: clubRows.length,
    comments: commentSaves.length,
  };
  if (formData.get("intent") !== "commit") return { preview };
  if (issueCount) return { preview };
  if (!rows.length && !behaviorRows.length && !clubRows.length && !commentSaves.length) {
    return { preview, error: warnings[0] || "The workbook has no marks, clubs, or comments to save. Enter a mark, behavior code, clubs, comment, ABS, or CLEAR, then upload it again." };
  }

  let saved = 0;
  for (let index = 0; index < rows.length; index += 200) {
    const slice = rows.slice(index, index + 200);
    let { error } = await auth.supabase.from("assessment_scores").upsert(slice, { onConflict: "assessment_id,student_id" });
    if (error && /skills|42703/i.test(error.message)) {
      const plain = slice.map(({ assessment_id, student_id, score, missed }) => ({ assessment_id, student_id, score, missed }));
      ({ error } = await auth.supabase.from("assessment_scores").upsert(plain, { onConflict: "assessment_id,student_id" }));
      if (!error) {
        warnings.push("Marks saved. Run supabase/0027_cocurricular_subjects.sql to store acquired skills from the workbook.");
      }
    }
    if (error) {
      return { error: saved ? "Some marks were saved, then the upload stopped. Check the markbooks and upload the file again." : error.message };
    }
    saved += slice.length;
  }
  const behaviorByConduct = new Map<string, string[]>();
  for (const entry of behaviorRows) {
    const key = entry.conduct ?? "__clear__";
    const ids = behaviorByConduct.get(key) || [];
    ids.push(entry.studentId);
    behaviorByConduct.set(key, ids);
  }
  let savedBehavior = 0;
  for (const [conduct, studentIds] of behaviorByConduct) {
    const { data, error } = await auth.supabase
      .from("report_cards")
      .update({ conduct: conduct === "__clear__" ? null : conduct })
      .eq("term_id", sample.term_id)
      .in("student_id", studentIds)
      .select("student_id");
    if (error || (data || []).length !== studentIds.length) {
      return {
        error: saved || savedBehavior
          ? "Some workbook values were saved, but not all term behavior ratings could be updated. Check the report cards and upload the file again."
          : error?.message || "The term behavior ratings could not be saved. Check that the report cards are still editable.",
      };
    }
    savedBehavior += studentIds.length;
  }
  const clubsByValue = new Map<string, string[]>();
  for (const entry of clubRows) {
    const key = entry.clubs ?? "__clear__";
    const ids = clubsByValue.get(key) || [];
    ids.push(entry.studentId);
    clubsByValue.set(key, ids);
  }
  let savedClubs = 0;
  for (const [clubsValue, studentIds] of clubsByValue) {
    const { data, error } = await auth.supabase
      .from("report_cards")
      .update({ clubs: clubsValue === "__clear__" ? null : clubsValue })
      .eq("term_id", sample.term_id)
      .in("student_id", studentIds)
      .select("student_id");
    if (error && /clubs|42703|schema cache/i.test(error.message)) {
      warnings.push("Run supabase/0098_report_clubs_and_ai_comments.sql to store clubs from the workbook.");
      break;
    }
    if (error || (data || []).length !== studentIds.length) {
      return {
        error: saved || savedBehavior || savedClubs
          ? "Some workbook values were saved, but not all term clubs lists could be updated. Check the report cards and upload the file again."
          : error?.message || "The term clubs lists could not be saved. Check that the report cards are still editable.",
      };
    }
    savedClubs += studentIds.length;
  }
  if (commentSaves.length) {
    try {
      await upsertPrimaryActivityComments(
        auth.supabase,
        commentSaves.map(({ sheet: _sheet, ...row }) => row),
      );
      await mirrorPrimaryActivityCommentsOntoSlots(auth.supabase, {
        termId: sample.term_id,
        studentIds: [...new Set(commentSaves.map((row) => row.student_id))],
        commentsByKey: new Map(commentSaves.map((row) => [
          `${row.student_id}|${row.slot}`,
          { comment: row.comment, activity_name: row.activity_name, subject_id: row.subject_id },
        ])),
        clearBlank: true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The Other subject comments could not be saved.";
      return {
        error: saved || savedBehavior
          ? `Some workbook values were saved, but the Other subject comments were not. ${message}`
          : message,
      };
    }
  }
  const submitIds = [...new Set(rows.filter((row) => row.missed || row.score !== null).map((row) => row.assessment_id))];
  for (let index = 0; index < submitIds.length; index += 80) {
    const slice = submitIds.slice(index, index + 80);
    const { error } = await auth.supabase.from("assessments").update({ status: "submitted" }).in("id", slice).eq("status", "open");
    if (error) {
      return {
        error: savedBehavior
          ? "Workbook values and term behavior ratings were saved, but the marks could not be submitted. Open the class marksheet and approve the subjects that are complete."
          : "The marks were saved, but they could not be submitted. Open the class marksheet and approve the subjects that are complete.",
      };
    }
  }
  const scores = rows.filter((row) => !row.missed && row.score !== null).length;
  const missed = rows.filter((row) => row.missed).length;
  const cleared = rows.filter((row) => !row.missed && row.score === null).length;
  const behaviorCleared = behaviorRows.filter((row) => row.conduct === null).length;
  const behaviorSaved = savedBehavior - behaviorCleared;
  const clubsCleared = clubRows.filter((row) => row.clubs === null).length;
  const clubsSaved = savedClubs - clubsCleared;
  const commentCount = commentSaves.length;
  const lead = scores
    ? `Submitted ${nf(scores)} ${scores === 1 ? "mark" : "marks"} for ${assessmentName}.`
    : missed
      ? `Submitted ${nf(missed)} ${missed === 1 ? "absence" : "absences"} for ${assessmentName}.`
      : commentCount && !savedBehavior && !savedClubs
        ? `Saved ${nf(commentCount)} Other subject ${commentCount === 1 ? "comment" : "comments"} for ${assessmentName}.`
        : savedBehavior
          ? `Updated ${nf(savedBehavior)} term behavior ${savedBehavior === 1 ? "entry" : "entries"} for ${assessmentName}.`
          : savedClubs
            ? `Updated ${nf(savedClubs)} term clubs ${savedClubs === 1 ? "list" : "lists"} for ${assessmentName}.`
            : `Updated ${assessmentName}.`;
  const extra = [
    missed && scores ? `${nf(missed)} ${missed === 1 ? "pupil was" : "pupils were"} marked absent.` : "",
    cleared ? `${nf(cleared)} ${cleared === 1 ? "saved mark was" : "saved marks were"} removed.` : "",
    commentCount && (scores || missed || savedBehavior || savedClubs) ? `${nf(commentCount)} Other subject ${commentCount === 1 ? "comment was" : "comments were"} saved.` : "",
    behaviorSaved ? `${nf(behaviorSaved)} term behavior ${behaviorSaved === 1 ? "rating was" : "ratings were"} saved.` : "",
    behaviorCleared ? `${nf(behaviorCleared)} saved behavior ${behaviorCleared === 1 ? "rating was" : "ratings were"} cleared.` : "",
    clubsSaved ? `${nf(clubsSaved)} term clubs ${clubsSaved === 1 ? "list was" : "lists were"} saved.` : "",
    clubsCleared ? `${nf(clubsCleared)} saved clubs ${clubsCleared === 1 ? "list was" : "lists were"} cleared.` : "",
    submitIds.length
      ? auth.office
        ? "They are submitted on the class marksheet."
        : "They are submitted for the office to approve."
      : "",
  ].filter(Boolean).join(" ");
  await logAcademics(auth.supabase, auth.user.id, {
    kind: "marks",
    body: `Uploaded ${assessmentName} workbook values (${nf(rows.length)} ${rows.length === 1 ? "mark cell" : "mark cells"}, ${nf(commentCount)} Other subject ${commentCount === 1 ? "comment" : "comments"}, ${nf(savedBehavior)} behavior ${savedBehavior === 1 ? "rating" : "ratings"}, ${nf(savedClubs)} clubs ${savedClubs === 1 ? "list" : "lists"}).`,
  });
  refreshAcademics(`${ACADEMICS_BASE}/assessments`, `${ACADEMICS_BASE}/reports`, `${ACADEMICS_BASE}/comments`, `/teacher/marksheet`, `/teacher/assessments`, `/teacher/reports`, `/teacher/comments`);
  return { ok: extra ? `${lead} ${extra}` : lead };
}
