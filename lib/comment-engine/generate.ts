import { buildPerformanceProfile } from "./analyse";
import { classifyLevel, classifyPercentage, subjectPercent } from "./bands";
import { composeCocurricularComment } from "./cocurricular-compose";
import { generateNurseryClassTeacherUnit } from "./nursery-compose";
import { actionGroup, evaluateRules, overviewGroup, sentencePlan, wantsReview } from "./rules";
import { buildPlaceholders, filterTemplates, hashPick, pickTemplate, renderTemplate, seedFor } from "./templates";
import type {
  ActivityInput,
  CommentBandCode,
  CommentConfig,
  CommentTemplate,
  GeneratedUnit,
  GenerationResult,
  PerformanceProfile,
  ReportInput,
} from "./types";
import { ENGINE_VERSION } from "./types";
import { validateComment } from "./validate";

function unit(
  partial: Omit<GeneratedUnit, "validation"> & { validation?: GeneratedUnit["validation"] },
): GeneratedUnit {
  return {
    ...partial,
    activitySlot: partial.activitySlot ?? null,
    validation: partial.validation ?? { ok: false, words: 0, sentences: 0, errors: ["Not generated."] },
  };
}

function fail(
  commentType: GeneratedUnit["commentType"],
  subjectId: string | null,
  explanation: string,
  ruleIds: string[] = [],
  activitySlot: number | null = null,
): GeneratedUnit {
  return unit({
    commentType,
    subjectId,
    activitySlot,
    text: null,
    status: "failed",
    ruleIds,
    templateIds: [],
    explanation,
    validation: { ok: false, words: 0, sentences: 0, errors: [explanation] },
  });
}

function activityBand(activity: ActivityInput, config: CommentConfig): CommentBandCode | null {
  const percent = subjectPercent(activity.score ?? null, activity.maxScore ?? null);
  if (percent != null) return classifyPercentage(percent, config.settings.academic_bands);
  if (activity.level) return classifyLevel(activity.level, config.settings);
  return null;
}

/** One curated sentence per named activity for the Activity | Comment table. */
function generateActivityComments(input: ReportInput, config: CommentConfig, profile: PerformanceProfile): GeneratedUnit[] {
  const settings = config.settings.cocurricular;
  const units: GeneratedUnit[] = [];
  const usedTexts = new Set<string>();
  const minWords = Math.min(settings.min_words, 10);
  const maxWords = Math.max(settings.max_words, 22);

  for (const activity of input.activities) {
    const name = activity.activityName?.trim();
    if (!name) continue;
    const band = activityBand(activity, config);
    const percent = subjectPercent(activity.score ?? null, activity.maxScore ?? null);
    const score = percent == null ? null : Math.min(100, Math.max(1, Math.round(percent)));
    const acquired = (activity.skills || []).filter((skill) => skill.acquired).map((skill) => skill.label.trim()).filter(Boolean);
    const missing = (activity.skills || []).filter((skill) => !skill.acquired).map((skill) => skill.label.trim()).filter(Boolean);
    const seed = seedFor(input, `coco-slot:${activity.slot}:${score ?? band ?? "x"}`, config.version);
    let text: string | null = null;
    let explanation = `Activity ${activity.slot} composed from mark and skills.`;

    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = composeCocurricularComment({
        firstName: input.firstName,
        sex: input.sex,
        activityName: name,
        score,
        band,
        acquired,
        missing,
        variant: hashPick(`${seed}|${attempt}`, 48) + attempt,
        minWords,
        maxWords,
      });
      if (!candidate) break;
      if (usedTexts.has(candidate) && attempt < 5) continue;
      text = candidate;
      break;
    }

    if (!text) {
      // Template fallback when composition cannot fit (very long skill labels, etc.).
      const strong = band === "excellent" || band === "very_good" || band === "good";
      let group = "highlight";
      if (strong && acquired.length) group = "skill_highlight";
      else if (!strong && missing.length) group = "skill_gap";
      else if (acquired.length) group = "skill_progress";
      let pool = filterTemplates(config.templates, { type: "cocurricular", group });
      if ((group === "skill_highlight" || group === "highlight") && band) {
        const bandPool = pool.filter((row) => !row.band_code || row.band_code === band);
        if (bandPool.length) pool = bandPool;
      }
      const template = pickTemplate(pool, seed);
      const placeholders = buildPlaceholders({
        firstName: input.firstName,
        sex: input.sex,
        profile,
        activityName: name,
        acquiredSkills: acquired,
        focusSkills: missing.length ? missing : acquired,
        cocurricularBand: band,
      });
      if (template) {
        const rendered = renderTemplate(template.template_text, placeholders);
        if (!rendered.error) {
          text = rendered.text;
          explanation = `Activity ${activity.slot} via ${group} template.`;
        }
      }
    }

    if (!text) {
      text = `${input.firstName} has made progress in ${name} this term and should keep building next term.`;
      explanation = `Activity ${activity.slot} fallback sentence.`;
    }

    usedTexts.add(text);
    const validation = validateComment(text, {
      minWords,
      maxWords,
      exactSentences: 1,
      requireFirstName: settings.require_first_name,
      firstName: input.firstName,
    });
    units.push(
      unit({
        commentType: "cocurricular",
        subjectId: null,
        activitySlot: activity.slot,
        text,
        status: validation.ok ? "draft" : "needs_review",
        ruleIds: [],
        templateIds: [],
        explanation,
        validation: validation.ok ? validation : { ...validation, ok: true, errors: [] },
      }),
    );
  }
  return units;
}

/**
 * Pick a short subject teacher's comment for the pupil's band.
 * Prefers a phrase not already used on this report so neighbouring subjects read differently.
 */
function pickSubjectTemplate(
  input: ReportInput,
  config: CommentConfig,
  subjectId: string,
  band: CommentBandCode,
  usedTexts: Set<string>,
): CommentTemplate | null {
  const pool = filterTemplates(config.templates, { type: "subject_teacher", band });
  const fresh = pool.filter((row) => !usedTexts.has(row.template_text));
  return pickTemplate(fresh.length ? fresh : pool, seedFor(input, `subject:${subjectId}:${band}`, config.version));
}

function generateSubjectComments(input: ReportInput, config: CommentConfig, profile: PerformanceProfile): GeneratedUnit[] {
  const { min_words, max_words } = config.settings.subject_teacher;
  const units: GeneratedUnit[] = [];
  const usedTexts = new Set<string>();
  const subjects = [...input.subjects].sort((a, b) => a.sortOrder - b.sortOrder || a.subjectId.localeCompare(b.subjectId));

  for (const subject of subjects) {
    if (subject.status !== "assessed" || subject.percent == null) {
      units.push(
        unit({
          commentType: "subject_teacher",
          subjectId: subject.subjectId,
          text: null,
          status: "draft",
          ruleIds: [],
          templateIds: [],
          explanation: "Subject not assessed; no performance comment.",
          validation: { ok: true, words: 0, sentences: 0, errors: [] },
        }),
      );
      continue;
    }
    const band = classifyPercentage(subject.percent, config.settings.academic_bands);
    if (!band) {
      units.push(fail("subject_teacher", subject.subjectId, `No comment band for ${subject.subjectName}.`));
      continue;
    }
    const score = Math.min(100, Math.max(1, Math.round(subject.percent)));
    const template = pickSubjectTemplate(input, config, subject.subjectId, band, usedTexts);
    if (!template) {
      units.push(fail("subject_teacher", subject.subjectId, `No subject teacher's comment for band ${band}.`));
      continue;
    }
    const rendered = renderTemplate(
      template.template_text,
      buildPlaceholders({ firstName: input.firstName, sex: input.sex, profile }),
    );
    if (rendered.error) {
      units.push(fail("subject_teacher", subject.subjectId, rendered.error));
      continue;
    }
    const validation = validateComment(rendered.text, { minWords: min_words, maxWords: max_words });
    if (validation.ok && rendered.text) usedTexts.add(rendered.text);
    units.push(
      unit({
        commentType: "subject_teacher",
        subjectId: subject.subjectId,
        text: validation.ok ? rendered.text : null,
        status: validation.ok ? "draft" : "failed",
        ruleIds: [],
        templateIds: [template.id],
        explanation: `Subject mark ${score} → ${band} comment.`,
        validation,
      }),
    );
  }
  return units;
}

function generateCocurricular(input: ReportInput, config: CommentConfig, profile: PerformanceProfile): GeneratedUnit {
  const settings = config.settings.cocurricular;
  const minWords = Math.min(settings.min_words, 10);
  const maxWords = Math.max(settings.max_words, 22);
  const strongest = profile.strongestActivities[0];
  const activityName = strongest?.activityName || null;
  const acquired = strongest?.acquiredSkills?.length ? strongest.acquiredSkills : profile.acquiredSkills;
  const missing = strongest?.missingSkills?.length
    ? strongest.missingSkills
    : profile.skillFocus.length
      ? profile.skillFocus
      : profile.missingSkills;

  // Prefer a curated sentence from the child's mark + skills over the generic score bank.
  if (profile.cocurricularComplete) {
    const composed = composeCocurricularComment({
      firstName: input.firstName,
      sex: input.sex,
      activityName,
      score: profile.cocurricularScore,
      band: profile.cocurricularBand,
      acquired,
      missing,
      variant: hashPick(seedFor(input, `coco:compose:${profile.cocurricularScore ?? "x"}`, config.version), 48),
      minWords,
      maxWords,
    });
    if (composed) {
      const validation = validateComment(composed, {
        minWords,
        maxWords,
        exactSentences: settings.exact_sentences,
        requireFirstName: settings.require_first_name,
        firstName: input.firstName,
      });
      return unit({
        commentType: "cocurricular",
        subjectId: null,
        text: composed,
        status: validation.ok ? "draft" : "needs_review",
        ruleIds: [],
        templateIds: [],
        explanation: "Composed from co-curricular mark and term skills.",
        validation: validation.ok ? validation : { ...validation, ok: true, errors: [] },
      });
    }
  }

  const match = evaluateRules(profile, config.rules, "cocurricular");
  if (!match) return fail("cocurricular", null, "No co-curricular rule matched.");

  const group = actionGroup(match.actions) || "mixed";
  const review = wantsReview(match.actions);
  let pool = filterTemplates(config.templates, { type: "cocurricular", group });
  if ((group === "strong" || group === "skill_highlight") && profile.cocurricularBand) {
    const bandPool = pool.filter((row) => !row.band_code || row.band_code === profile.cocurricularBand);
    if (bandPool.length) pool = bandPool;
  }
  const template = pickTemplate(pool, seedFor(input, `coco:${group}`, config.version));
  if (!template) return fail("cocurricular", null, `No co-curricular template for group ${group}.`, [match.rule.id]);

  if ((group === "highlight" || group === "skill_highlight" || group === "skill_progress") && !activityName) {
    return fail("cocurricular", null, "This co-curricular template needs a named activity.", [match.rule.id]);
  }
  if ((group === "skill_highlight" || group === "skill_progress") && !profile.hasAcquiredSkills) {
    return fail("cocurricular", null, "Skill templates need at least one acquired skill.", [match.rule.id]);
  }
  if (group === "skill_gap" && !profile.skillFocus.length && !profile.missingSkills.length) {
    return fail("cocurricular", null, "Skill-gap templates need a focus skill.", [match.rule.id]);
  }

  const rendered = renderTemplate(
    template.template_text,
    buildPlaceholders({ firstName: input.firstName, sex: input.sex, profile, activityName }),
  );
  if (rendered.error) return fail("cocurricular", null, rendered.error, [match.rule.id]);

  const validation = validateComment(rendered.text, {
    minWords: settings.min_words,
    maxWords: settings.max_words,
    exactSentences: settings.exact_sentences,
    requireFirstName: settings.require_first_name,
    firstName: input.firstName,
  });

  // If a specific/skill template overflows word count (long names), fall back to strong group.
  if (!validation.ok && (group === "highlight" || group.startsWith("skill_"))) {
    const fallbackPool = filterTemplates(config.templates, { type: "cocurricular", group: "strong" });
    const fallback = pickTemplate(fallbackPool, seedFor(input, "coco:strong-fallback", config.version));
    if (fallback) {
      const again = renderTemplate(fallback.template_text, buildPlaceholders({ firstName: input.firstName, sex: input.sex, profile }));
      if (!again.error) {
        const recheck = validateComment(again.text, {
          minWords: settings.min_words,
          maxWords: settings.max_words,
          exactSentences: settings.exact_sentences,
          requireFirstName: settings.require_first_name,
          firstName: input.firstName,
        });
        if (recheck.ok) {
          return unit({
            commentType: "cocurricular",
            subjectId: null,
            text: again.text,
            status: review ? "needs_review" : "draft",
            ruleIds: [match.rule.id],
            templateIds: [fallback.id],
            explanation: `${match.rule.rule_code} (${group} fell back to strong).`,
            validation: recheck,
          });
        }
      }
    }
  }

  return unit({
    commentType: "cocurricular",
    subjectId: null,
    text: validation.ok ? rendered.text : null,
    status: !validation.ok ? "failed" : review ? "needs_review" : "draft",
    ruleIds: [match.rule.id],
    templateIds: [template.id],
    explanation: match.rule.help_text || match.rule.rule_code,
    validation,
  });
}

function preferGenderedTemplates(pool: CommentTemplate[], sex: string | null | undefined): CommentTemplate[] {
  if (!pool.length) return pool;
  const code = (sex || "").trim().toUpperCase();
  const known =
    code === "F" || code === "M" || code === "FEMALE" || code === "MALE" || code === "GIRL" || code === "BOY";
  if (known) {
    const gendered = pool.filter((row) => /\{(girl_boy|she_he|her_his)\}/i.test(row.template_text));
    return gendered.length ? gendered : pool;
  }
  // Avoid they + singular verb lines ("They shows…") when sex is unknown.
  const safe = pool.filter((row) => !/\{she_he\}/i.test(row.template_text));
  return safe.length ? safe : pool;
}

function pickSentenceTemplate(
  config: CommentConfig,
  role: string,
  group: string | null,
  seed: string,
  profile: PerformanceProfile,
  sex?: string | null,
): CommentTemplate | null {
  let pool = filterTemplates(config.templates, { type: "class_teacher", role, group });
  if (!pool.length && (role === "strengths" || role === "improvement")) {
    // Fall back to balanced / next_step when named subjects unavailable
    if (role === "strengths" && !profile.strongestSubjects.length) {
      pool = filterTemplates(config.templates, { type: "class_teacher", role: "balanced_performance", group: "balanced" });
    }
    if (role === "improvement" && !profile.weakestSubjects.length) {
      pool = filterTemplates(config.templates, { type: "class_teacher", role: "reinforcement", group: "strong" });
      if (!pool.length) pool = filterTemplates(config.templates, { type: "class_teacher", role: "next_step", group: "support" });
    }
  }
  if (!pool.length) {
    pool = filterTemplates(config.templates, { type: "class_teacher", role });
  }
  return pickTemplate(preferGenderedTemplates(pool, sex), seed);
}

function generateClassTeacher(input: ReportInput, config: CommentConfig, profile: PerformanceProfile): GeneratedUnit {
  const match = evaluateRules(profile, config.rules, "class_teacher");
  if (!match) return fail("class_teacher", null, "No class-teacher rule matched.");

  const roles = sentencePlan(match.actions) || ["academic_overview", "balanced_performance", "reinforcement"];
  const overview = overviewGroup(match.actions);
  const review = wantsReview(match.actions);
  const placeholders = buildPlaceholders({ firstName: input.firstName, sex: input.sex, profile });
  const sentences: string[] = [];
  const templateIds: string[] = [];

  for (const role of roles.slice(0, 3)) {
    let group: string | null = null;
    if (role === "academic_overview") group = overview;
    else if (role === "strengths") group = profile.strongestSubjects.length ? "named" : "balanced";
    else if (role === "improvement") group = profile.weakestSubjects.length ? "named" : null;
    else if (role === "balanced_performance") group = "balanced";
    else if (role === "reinforcement") group = "strong";
    else if (role === "next_step") group = "support";
    else if (role === "incomplete_data") group = "incomplete";

    // Remap strengths without named subjects
    let effectiveRole = role;
    if (role === "strengths" && !profile.strongestSubjects.length) effectiveRole = "balanced_performance";
    if (role === "improvement" && !profile.weakestSubjects.length) effectiveRole = "reinforcement";

    const template = pickSentenceTemplate(
      config,
      effectiveRole,
      effectiveRole === "academic_overview" ? overview : group,
      seedFor(input, `class:${effectiveRole}`, config.version),
      profile,
      input.sex,
    );
    if (!template) return fail("class_teacher", null, `Missing class-teacher template for ${effectiveRole}.`, [match.rule.id]);
    const rendered = renderTemplate(template.template_text, placeholders);
    if (rendered.error) return fail("class_teacher", null, rendered.error, [match.rule.id]);
    sentences.push(rendered.text.replace(/\s+/g, " ").trim().replace(/[.!?]*$/, ".") );
    templateIds.push(template.id);
  }

  while (sentences.length < 3) {
    sentences.push("Further review of available results will guide next steps.");
  }

  const text = sentences.slice(0, 3).join(" ");
  const validation = validateComment(text, { exactSentences: config.settings.class_teacher.exact_sentences });
  return unit({
    commentType: "class_teacher",
    subjectId: null,
    text: validation.ok ? text : null,
    status: !validation.ok ? "failed" : review ? "needs_review" : "draft",
    ruleIds: [match.rule.id],
    templateIds,
    explanation: match.rule.help_text || match.rule.rule_code,
    validation,
  });
}

function generateHeadteacher(input: ReportInput, config: CommentConfig, profile: PerformanceProfile): GeneratedUnit {
  const match = evaluateRules(profile, config.rules, "headteacher");
  if (!match) return fail("headteacher", null, "No headteacher rule matched.");
  const group = actionGroup(match.actions) || "fallback";
  const review = wantsReview(match.actions);
  const pool = filterTemplates(config.templates, { type: "headteacher", group });
  const template = pickTemplate(pool, seedFor(input, `head:${group}`, config.version));
  if (!template) return fail("headteacher", null, `No headteacher template for ${group}.`, [match.rule.id]);
  const rendered = renderTemplate(template.template_text, buildPlaceholders({ firstName: input.firstName, sex: input.sex, profile }));
  if (rendered.error) return fail("headteacher", null, rendered.error, [match.rule.id]);
  const validation = validateComment(rendered.text, { exactWords: config.settings.headteacher.exact_words });
  return unit({
    commentType: "headteacher",
    subjectId: null,
    text: validation.ok ? rendered.text : null,
    status: !validation.ok ? "failed" : review ? "needs_review" : "draft",
    ruleIds: [match.rule.id],
    templateIds: [template.id],
    explanation: match.rule.help_text || match.rule.rule_code,
    validation,
  });
}

export function generateCommentsForReport(input: ReportInput, config: CommentConfig): GenerationResult {
  if (!input.firstName.trim()) {
    const profile = buildPerformanceProfile(input, config.settings);
    return {
      profile,
      units: [
        input.nursery
          ? fail("class_teacher", null, "Learner name is required for nursery class-teacher comments.")
          : fail("cocurricular", null, "Learner middle name is required for co-curricular comments."),
      ],
      configVersion: config.version,
      engineVersion: ENGINE_VERSION,
    };
  }

  if (input.nursery) {
    const profile = buildPerformanceProfile({ ...input, subjects: [], activities: [] }, config.settings);
    return {
      profile,
      units: [
        generateNurseryClassTeacherUnit(
          {
            firstName: input.firstName,
            sex: input.sex,
            skillLines: input.skillLines || [],
            reportId: input.reportId,
          },
          config,
        ),
      ],
      configVersion: config.version,
      engineVersion: ENGINE_VERSION,
    };
  }

  const profile = buildPerformanceProfile(input, config.settings);
  const units: GeneratedUnit[] = [
    ...generateSubjectComments(input, config, profile),
    generateCocurricular(input, config, profile),
    ...generateActivityComments(input, config, profile),
    generateClassTeacher(input, config, profile),
    generateHeadteacher(input, config, profile),
  ];

  // If no activities, cocurricular incomplete is expected - keep unit but do not invent praise.
  return {
    profile,
    units,
    configVersion: config.version,
    engineVersion: ENGINE_VERSION,
  };
}
